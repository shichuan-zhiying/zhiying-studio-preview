/* 街道级高斯场景的分级评估与渲染能力探测。
 * 独立 IIFE，无 DOM / WebGL / 网络依赖，可在 Node 中直接 require 测试。
 * 不是 3DGS 训练器，不生成几何：只决定「给定规模的场景该用哪档渲染配置」。
 */
(function (global) {
  'use strict';

  var TIERS = [
    { name: 'small', max: 150000, label: '小型场景', pixelRatio: 2, budget: 150000 },
    { name: 'medium', max: 500000, label: '中型场景', pixelRatio: 1.5, budget: 500000 },
    { name: 'large', max: 2000000, label: '大型场景', pixelRatio: 1, budget: 500000 },
    { name: 'street', max: Infinity, label: '街道级场景', pixelRatio: 1, budget: 500000 }
  ];
  var PARSE_LIMIT = 500000; // 与 modules/高斯场景文件.js 的 limit 上限保持一致

  function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }

  function profile(count) {
    var n = Number(count);
    if (!Number.isFinite(n) || n < 0) n = 0;
    n = Math.floor(n);
    for (var i = 0; i < TIERS.length; i++) {
      if (n <= TIERS[i].max) {
        return {
          name: TIERS[i].name, label: TIERS[i].label, count: n,
          pixelRatio: TIERS[i].pixelRatio, suggestedBudget: TIERS[i].budget,
          needsChunkedLod: TIERS[i].name === 'large' || TIERS[i].name === 'street',
          note: TIERS[i].name === 'street'
            ? '超过单次解析上限，需分块 LoD 与流式加载；当前工作台只能预览抽样'
            : TIERS[i].name === 'large'
              ? '建议降低 pixelRatio 并做视锥剔除'
              : '当前工作台可直接预览'
        };
      }
    }
    return null;
  }

  function defaultEnv() {
    var nav = global.navigator || {};
    return {
      crossOriginIsolated: !!global.crossOriginIsolated,
      hardwareConcurrency: Number(nav.hardwareConcurrency) || 4,
      deviceMemory: Number(nav.deviceMemory) || 4,
      webgl2: true,
      forceConservative: false
    };
  }

  /* 只开启库内确实存在、且当前运行环境支持的能力。
   * sharedMemoryForWorkers 必须跨源隔离（COOP/COEP），本机 server.cjs 未开启，
   * 因此默认关闭；将来服务端补上响应头后会自动生效，无需再改这里。
   */
  function renderOptions(count, env) {
    var e = Object.assign(defaultEnv(), env || {});
    var p = profile(count) || { name: 'street' };
    var capable = !e.forceConservative && e.webgl2 !== false &&
      e.hardwareConcurrency >= 4 && e.deviceMemory >= 2;
    var heavy = p.name === 'large' || p.name === 'street';
    return {
      gpu: capable,                                   // gpuAcceleratedSort
      integer: capable,                               // integerBasedSort
      simd: capable && e.hardwareConcurrency >= 4,    // enableSIMDInSort
      shared: capable && !!e.crossOriginIsolated,     // sharedMemoryForWorkers
      sphericalHarmonicsDegree: 0,                    // 现有资产只有 DC，不虚报
      pixelRatio: heavy ? 1 : p.pixelRatio,           // 建议值，尚未接线到 renderer
      tier: p.name,
      degrade: !capable
    };
  }

  function loadBudget(count, device) {
    var d = device || {};
    var memory = Number(d.deviceMemory) || 4;
    var p = profile(count) || { suggestedBudget: PARSE_LIMIT };
    var ceiling = memory >= 8 ? PARSE_LIMIT : memory >= 4 ? 250000 : 100000;
    var n = Number(count);
    if (!Number.isFinite(n) || n < 1) n = 1;
    // 预算不能大于场景实际点数，否则小场景会拿到无意义的超大上限
    return clamp(Math.min(Math.floor(n), p.suggestedBudget, ceiling), 1, PARSE_LIMIT);
  }

  function shortestArc(a, b) {
    var d = (b - a) % (2 * Math.PI);
    if (d > Math.PI) d -= 2 * Math.PI;
    if (d < -Math.PI) d += 2 * Math.PI;
    return d;
  }

  /* 沿街道关键帧的 C1 连续 Hermite 插值；yaw 走 ±π 最短弧。
   * waypoints: [{time, position:[x,y,z], yaw, pitch}]，按 time 升序。
   */
  function pathCamera(waypoints, t) {
    var w = (waypoints || []).slice().sort(function (a, b) { return a.time - b.time; });
    if (!w.length) return null;
    if (w.length === 1 || t <= w[0].time) return sample(w[0]);
    var n = w.length;
    if (t >= w[n - 1].time) return sample(w[n - 1]);
    var i = 0;
    while (i < n - 2 && w[i + 1].time < t) i++;
    var a = w[i], b = w[i + 1], h = Math.max(1e-6, b.time - a.time);
    var u = clamp((t - a.time) / h, 0, 1), u2 = u * u, u3 = u2 * u;
    var h00 = 2 * u3 - 3 * u2 + 1, h10 = u3 - 2 * u2 + u;
    var h01 = -2 * u3 + 3 * u2, h11 = u3 - u2;
    var p0 = w[Math.max(0, i - 1)], p3 = w[Math.min(n - 1, i + 2)];
    var ta = Math.max(1e-6, a.time - p0.time), tb = Math.max(1e-6, p3.time - b.time);
    var out = { time: t, position: [0, 0, 0], yaw: 0, pitch: 0 };
    for (var k = 0; k < 3; k++) {
      var v0 = a.position[k], v1 = b.position[k];
      var m0 = (v1 - p0.position[k]) / (ta + h) * h;
      var m1 = (p3.position[k] - v0) / (h + tb) * h;
      if (i === 0) m0 = v1 - v0;
      if (i + 2 >= n) m1 = v1 - v0;
      out.position[k] = h00 * v0 + h10 * m0 + h01 * v1 + h11 * m1;
    }
    var y0 = a.yaw || 0, dy = shortestArc(y0, b.yaw || 0);
    var my0 = i === 0 ? dy : shortestArc(p0.yaw || 0, b.yaw || 0) / (ta + h) * h;
    var my1 = i + 2 >= n ? dy : shortestArc(y0, p3.yaw || 0) / (h + tb) * h;
    out.yaw = y0 + (h00 * 0 + h10 * my0 + h01 * dy + h11 * my1);
    var q0 = a.pitch || 0, q1 = b.pitch || 0;
    var mq0 = i === 0 ? q1 - q0 : (q1 - (p0.pitch || 0)) / (ta + h) * h;
    var mq1 = i + 2 >= n ? q1 - q0 : ((p3.pitch || 0) - q0) / (h + tb) * h;
    out.pitch = h00 * q0 + h10 * mq0 + h01 * q1 + h11 * mq1;
    return out;
  }

  function sample(p) {
    return { time: p.time, position: (p.position || [0, 0, 0]).slice(),
             yaw: p.yaw || 0, pitch: p.pitch || 0 };
  }

  /* 把训练包质检报告转成界面可读结论。 */
  function assessQuality(report) {
    var r = report || {};
    var status = r.status || 'BLOCKED';
    return {
      level: status === 'PASS' ? 'pass' : status === 'WARN' ? 'warn' : 'blocked',
      title: status === 'PASS' ? '训练输入包已就绪'
        : status === 'WARN' ? '训练输入包可用，但有质量提示'
          : '训练输入包未通过质检',
      reasons: (r.blockers || []).concat(r.warnings || []),
      usableFrames: r.usableFrames || 0,
      imagesWritten: r.imagesWritten || 0,
      cutsPerMinute: r.cutsPerMinute || 0,
      hint: status === 'BLOCKED'
        ? '需重新提供一镜到底、无剪辑、匀速移动的连续视频'
        : '仍需在 CUDA GPU 上执行 COLMAP + gsplat 训练，本项目不负责该步骤'
    };
  }

  global.ZYGaussianStreet = {
    TIERS: TIERS, PARSE_LIMIT: PARSE_LIMIT,
    profile: profile, renderOptions: renderOptions, loadBudget: loadBudget,
    pathCamera: pathCamera, assessQuality: assessQuality
  };
})(typeof window !== 'undefined' ? window : globalThis);
