/*
 * 预演关节角与骨盆高度平滑：消除 30fps 采样、关键帧切换与步态硬切换造成的速度台阶。
 * 采用临界阻尼二阶平滑（SmoothDamp）：输出位置与速度均连续（C1）、无超调、
 * 相比一阶指数低通相位延迟更小；只在实时播放时启用，定位、录制、逐帧导出
 * 保持原始采样，避免动作漂移。
 */
(function (g) {
  'use strict';

  const DEFAULT_TAU = 0.05;

  function create(options) {
    const tau = Math.max(0.01, Number(options && options.tau) || DEFAULT_TAU);
    const omega = 2 / tau;
    let previous = new Map();
    let velocity = new Map();
    let lastTime = 0;

    return {
      reset() {
        previous = new Map();
        velocity = new Map();
        lastTime = 0;
      },
      apply(joints, now, enabled) {
        const source = joints || {};
        if (!enabled) {
          previous = new Map(Object.entries(source));
          velocity = new Map();
          lastTime = now || 0;
          return source;
        }
        const dt = lastTime ? Math.min(0.12, Math.max(0, (now - lastTime) / 1000)) : 1 / 60;
        const x = omega * dt;
        const decay = 1 / (1 + x + 0.48 * x * x + 0.235 * x * x * x);
        const result = Object.create(null);
        const nextVelocity = new Map();
        for (const [key, target] of Object.entries(source)) {
          if (!Number.isFinite(target)) { result[key] = target; continue; }
          const current = previous.has(key) ? previous.get(key) : target;
          let speed = velocity.get(key) || 0;
          const change = current - target;
          const temp = (speed + omega * change) * dt;
          speed = (speed - omega * temp) * decay;
          const value = target + (change + temp) * decay;
          result[key] = value;
          if (Math.abs(speed) > 1e-6) nextVelocity.set(key, speed);
        }
        previous = new Map(Object.entries(result));
        velocity = nextVelocity;
        lastTime = now;
        return result;
      },
      get size() { return previous.size; },
    };
  }

  g.ZYHumanMotionSmoother = { create, DEFAULT_TAU };
})(typeof window !== 'undefined' ? window : globalThis);
