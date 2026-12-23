/*
 * 导演台解剖参考白模（中性成年人体，单位：米，Y 向上，面朝 +Z）。
 *
 * 设计约束：
 * 1. 骨骼名称、层级与关节偏移是姿势系统 / 关键帧 / 群演的公共契约，禁止改动：
 *    root→spine→neck→head，shoulder/elbow/wrist/hand、hip/knee/ankle/foot，
 *    finger[LR][0-4]_[0-2]（30 节）、toe[LR][0-4]_[0-1]（20 节）。
 * 2. 全身无五官：头部只保留颅骨、下颌角、颏隆突、枕部等骨性轮廓。
 *    minimalFace 参数保留兼容，语义改为「低细节层级」，两种风格都无眼/鼻/耳/嘴。
 * 3. 主体网格参与导演台碰撞体积；所有新增解剖细节标记 userData.noCollision，
 *    并带 userData.anatomy 分类标签，便于回归测试与后续 LOD 裁剪。
 * 4. 比例参考 1.78 m / 约 7.5 头身：肩峰间距 ≈ 0.52，髂嵴宽 ≈ 0.32，
 *    上臂 .28、前臂 .26、大腿 .40、小腿 .40，足底落在 y≈0。
 */
(function (g) {
  'use strict';

  // 指骨 / 趾骨长度表：中指最长、小指最短，拇趾最粗最长。
  // 每个值拆成三段（拇指第 0 段按掌骨处理，以复用既有三节骨架）。
  const FINGER_LENGTHS = [
    [0.033, 0.024, 0.018], // 拇指
    [0.038, 0.029, 0.021], // 食指
    [0.042, 0.032, 0.023], // 中指
    [0.039, 0.030, 0.021], // 无名指
    [0.032, 0.024, 0.017], // 小指
  ];
  const TOE_LENGTHS = [0.068, 0.058, 0.050, 0.043, 0.036];

  // skeletonOnly：只建立骨架契约，不生成任何几何。真实网格风格用它复用
  // 现有 Bone 层级，视觉层由 ZYHumanMesh 的单一 SkinnedMesh 提供。
  function build({ T, g: rootGroup, bone, mesh, white, accent, minimalFace = false, skeletonOnly = false }) {
    const lowDetail = Boolean(minimalFace);
    const counts = Object.create(null);
    const jointMat = accent || white;

    // ---- 几何工具 ----------------------------------------------------------
    const label = (m, kind) => {
      if (m) {
        m.userData.anatomy = kind;
        counts[kind] = (counts[kind] || 0) + 1;
      }
      return m;
    };
    const detail = (m, kind) => {
      if (m) m.userData.noCollision = true;
      return label(m, kind);
    };

    // 主要关节球与足部体积保留参与导演台碰撞检测，行为与原模型一致；
    // 其余解剖细节一律排除，避免细小几何撑大碰撞盒。
    const COLLISION_PARTS = new Set([
      'shoulder-head', 'elbow-joint', 'wrist-joint', 'femoral-head',
      'knee-joint', 'ankle-joint', 'calcaneus', 'metatarsus',
    ]);
    const ball = (parent, x, y, z, sx, sy, sz, kind, asDetail, material = white) => {
      if (skeletonOnly) return null;
      const m = mesh(new T.SphereGeometry(1, 16, 12), material, parent, x, y, z, sx, sy, sz);
      const isDetail = asDetail === undefined ? !COLLISION_PARTS.has(kind) : asDetail;
      return isDetail ? detail(m, kind) : label(m, kind);
    };

    const capsuleY = (parent, radius, length, x, y, z, kind, asDetail = true, material = white) => {
      if (skeletonOnly) return null;
      const m = mesh(
        new T.CapsuleGeometry(radius, Math.max(0.001, length - 2 * radius), 4, 10),
        material, parent, x, y, z,
      );
      return asDetail ? detail(m, kind) : label(m, kind);
    };

    // 任意方向的细长骨性结构（锁骨、掌骨、跖骨、肌束等）。
    const rod = (parent, from, to, radius, kind, material = white) => {
      if (skeletonOnly) return null;
      const a = new T.Vector3(from[0], from[1], from[2]);
      const b = new T.Vector3(to[0], to[1], to[2]);
      const dir = b.clone().sub(a);
      const length = dir.length();
      const m = mesh(
        new T.CapsuleGeometry(radius, Math.max(0.001, length - 2 * radius), 4, 10),
        material, parent,
        (a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2,
      );
      m.quaternion.setFromUnitVectors(new T.Vector3(0, 1, 0), dir.normalize());
      return detail(m, kind);
    };

    // 以椭圆横截面沿 Y 放样，用于躯干、颈、头与四肢的主体体积。
    function surface(parent, rings, kind, segments = 24) {
      if (skeletonOnly) return null;
      const positions = [];
      const indices = [];
      for (const [y, w, d, z = 0] of rings) {
        for (let i = 0; i < segments; i++) {
          const t = (i / segments) * Math.PI * 2;
          positions.push(Math.cos(t) * w, y, z + Math.sin(t) * d);
        }
      }
      for (let k = 0; k < rings.length - 1; k++) {
        for (let i = 0; i < segments; i++) {
          const a = k * segments + i;
          const b = k * segments + ((i + 1) % segments);
          const c = a + segments;
          const d = b + segments;
          indices.push(a, c, b, b, c, d);
        }
      }
      const geometry = new T.BufferGeometry();
      geometry.setAttribute('position', new T.Float32BufferAttribute(positions, 3));
      geometry.setIndex(indices);
      geometry.computeVertexNormals();
      return label(mesh(geometry, white, parent), kind);
    }

    // 肢体从近端 y=0 向远端 -len 放样，近端粗、远端细。
    function limb(parent, len, radii, kind) {
      const [r0, r1, r2] = radii;
      return surface(parent, [
        [-len, r2 * 0.70, r2 * 0.82],
        [-len * 0.88, r2, r2 * 0.94],
        [-len * 0.62, r2 * 1.04, r2 * 0.96],
        [-len * 0.35, r1, r1 * 0.92],
        [-len * 0.10, r0, r0 * 0.93],
        [0, r0 * 0.96, r0 * 0.88],
        [0.035, r0 * 0.68, r0 * 0.66],
      ], kind);
    }

    const jointDot = (parent, x, y, z, r = 0.011) =>
      ball(parent, x, y, z, r, r, r, 'joint-axis', true, jointMat);

    // ---- 骨盆（root，world y = 0.94）---------------------------------------
    const hips = bone(rootGroup, 'root', 0, 0.94, 0);
    surface(hips, [
      [-0.165, 0.001, 0.001, -0.005],
      [-0.150, 0.085, 0.082, -0.008], // 坐骨结节
      [-0.105, 0.135, 0.105, -0.004], // 髋臼水平
      [-0.045, 0.158, 0.112, 0],      // 髂前上棘
      [0.010, 0.160, 0.110, 0.002],  // 髂嵴最宽 ≈ 0.32 m
      [0.060, 0.140, 0.098, 0.004],  // 骨盆上口
      [0.095, 0.001, 0.001, 0.004],
    ], 'pelvis');
    if (!lowDetail) {
      for (const s of [-1, 1]) {
        ball(hips, s * 0.140, -0.030, 0.085, 0.026, 0.022, 0.018, 'pelvis-asis');
        ball(hips, s * 0.135, -0.100, -0.045, 0.030, 0.026, 0.022, 'ischium');
      }
      ball(hips, 0, -0.060, -0.098, 0.058, 0.075, 0.026, 'sacrum');
    }

    // ---- 躯干：腰腹 → 胸廓 → 肩带（spine，world y = 1.06）-------------------
    const torso = bone(hips, 'spine', 0, 0.12, 0);
    surface(torso, [
      [-0.055, 0.140, 0.105, -0.006], // 骨盆上缘
      [0.000, 0.132, 0.095, -0.002],  // 腰最细
      [0.060, 0.140, 0.100, 0.004],   // 脐水平
      [0.120, 0.165, 0.112, 0.006],   // 肋下
      [0.190, 0.198, 0.130, 0.002],   // 第 10 肋，胸廓最宽
      [0.255, 0.205, 0.138, -0.002],  // 乳头水平，胸骨前凸
      [0.320, 0.192, 0.125, -0.006],  // 胸上
      [0.375, 0.170, 0.100, -0.010],  // 肩带
      [0.405, 0.095, 0.070, -0.012],  // 颈根
      [0.412, 0.001, 0.001, -0.012],
    ], 'torso');
    if (!lowDetail) {
      rod(torso, [0, 0.14, 0.108], [0, 0.355, 0.092], 0.012, 'sternum');
      for (const s of [-1, 1]) {
        rod(torso, [s * 0.018, 0.372, 0.098], [s * 0.215, 0.352, 0.012], 0.013, 'clavicle');
        ball(torso, s * 0.135, 0.330, -0.035, 0.082, 0.075, 0.026, 'trapezius');
        ball(torso, s * 0.135, 0.255, -0.115, 0.072, 0.100, 0.022, 'scapula');
        ball(torso, s * 0.048, 0.115, 0.098, 0.034, 0.098, 0.018, 'rectus-abdominis');
        rod(torso, [s * 0.165, 0.155, 0.060], [s * 0.118, 0.220, 0.105], 0.009, 'costal-arch');
      }
    }

    // ---- 颈（neck，world y = 1.47）----------------------------------------
    const neck = bone(torso, 'neck', 0, 0.41, 0);
    surface(neck, [
      [-0.035, 0.072, 0.070, -0.006],
      [0.000, 0.058, 0.058, 0],
      [0.045, 0.050, 0.050, 0.002],
      [0.088, 0.047, 0.046, 0.002],
      [0.092, 0.001, 0.001, 0.002],
    ], 'neck');
    if (!lowDetail) {
      for (const s of [-1, 1]) rod(neck, [s * 0.020, 0.00, 0.052], [s * 0.050, -0.038, 0.052], 0.010, 'scm');
    }

    // ---- 头：无五官，仅颅骨 / 下颌 / 颏 / 枕部骨性轮廓（head，world y = 1.56）----
    const head = bone(neck, 'head', 0, 0.09, 0);
    surface(head, [
      [-0.030, 0.001, 0.001, 0.020],
      [-0.022, 0.046, 0.052, 0.016], // 颏底
      [0.005, 0.068, 0.074, 0.010],  // 下颌体
      [0.055, 0.088, 0.086, 0.004],  // 面中（平滑，无眼鼻嘴）
      [0.110, 0.101, 0.098, -0.002], // 额骨
      [0.165, 0.104, 0.103, -0.008], // 额顶
      [0.210, 0.092, 0.096, -0.014], // 顶骨
      [0.240, 0.050, 0.058, -0.016],
      [0.247, 0.001, 0.001, -0.016], // 颅顶封口（world ≈ 1.807 m）
    ], 'cranium');
    if (!lowDetail) {
      for (const s of [-1, 1]) ball(head, s * 0.066, 0.008, -0.010, 0.016, 0.026, 0.020, 'mandible-angle');
      ball(head, 0, -0.020, 0.052, 0.026, 0.016, 0.016, 'mental-protuberance');
      ball(head, 0, 0.145, -0.106, 0.030, 0.024, 0.016, 'occipital-protuberance');
    }

    // ---- 上肢与手、下肢与足 ------------------------------------------------
    for (const sign of [-1, 1]) {
      const side = sign < 0 ? 'L' : 'R';

      // 肩：肱骨头、关节盂、三角肌、肩峰
      const upper = bone(torso, 'shoulder' + side, sign * 0.26, 0.31, 0);
      ball(upper, 0, -0.012, 0, 0.072, 0.080, 0.070, 'shoulder-head');
      if (!lowDetail) {
        jointDot(upper, 0, -0.012, 0, 0.012);
        ball(upper, 0, -0.062, 0.004, 0.081, 0.098, 0.078, 'deltoid');
        ball(upper, sign * 0.048, 0.022, 0.006, 0.026, 0.018, 0.028, 'acromion');
      }
      limb(upper, 0.28, [0.068, 0.061, 0.043], 'upper-arm');
      if (!lowDetail) {
        ball(upper, 0, -0.105, 0.046, 0.038, 0.100, 0.026, 'biceps');
        ball(upper, 0, -0.120, -0.046, 0.040, 0.100, 0.026, 'triceps');
      }

      // 肘：肱骨内/外上髁、尺骨鹰嘴、肘关节
      const fore = bone(upper, 'elbow' + side, 0, -0.28, 0);
      ball(fore, 0, 0, 0, 0.046, 0.046, 0.044, 'elbow-joint');
      if (!lowDetail) {
        jointDot(fore, 0, 0, 0);
        for (const s of [-1, 1]) ball(fore, s * 0.042, 0.002, 0, 0.021, 0.024, 0.022, 'humeral-epicondyle');
        ball(fore, 0, 0.008, -0.044, 0.026, 0.026, 0.022, 'olecranon');
      }
      limb(fore, 0.26, [0.052, 0.046, 0.028], 'forearm');
      if (!lowDetail) {
        rod(fore, [0.016, -0.02, 0.010], [0.012, -0.245, 0.012], 0.013, 'radius');
        rod(fore, [-0.018, -0.02, -0.006], [-0.014, -0.245, -0.008], 0.010, 'ulna');
      }

      // 腕：桡/尺骨茎突、腕骨排
      const wrist = bone(fore, 'wrist' + side, 0, -0.26, 0);
      ball(wrist, 0, -0.008, 0, 0.030, 0.027, 0.025, 'wrist-joint');
      if (!lowDetail) {
        jointDot(wrist, 0, -0.008, 0, 0.009);
        for (const s of [-1, 1]) ball(wrist, s * 0.029, -0.012, 0, 0.012, 0.018, 0.013, 'styloid-process');
        ball(wrist, 0, -0.026, 0.004, 0.033, 0.014, 0.020, 'carpus');
      }

      // 手掌：掌骨梯形块、掌横弓、大/小鱼际
      const hand = bone(wrist, 'hand' + side, 0, -0.035, 0);
      surface(hand, [
        [-0.078, 0.001, 0.001, 0.004],
        [-0.070, 0.038, 0.013, 0.002],
        [-0.035, 0.043, 0.016, 0.002],
        [0.000, 0.036, 0.015, 0],
        [0.012, 0.001, 0.001, 0],
      ], 'palm');
      if (!lowDetail) {
        ball(hand, -sign * 0.036, -0.030, 0.014, 0.024, 0.036, 0.018, 'thenar');
        ball(hand, sign * 0.036, -0.036, 0.008, 0.021, 0.030, 0.016, 'hypothenar');
      }

      // 五指：3 节 / 指，指节锥形、指间关节球、指尖半球；拇指对掌位
      for (let f = 0; f < 5; f++) {
        const thumb = f === 0;
        const segments = FINGER_LENGTHS[f];
        const baseX = thumb ? -sign * 0.047 : (f - 2.5) * 0.019;
        let parent = hand;
        for (let j = 0; j < 3; j++) {
          const len = segments[j];
          const name = 'finger' + side + f + '_' + j;
          const x = j ? 0 : baseX;
          const y = j ? -segments[j - 1] : (thumb ? -0.018 : -0.070);
          const z = j ? 0 : (thumb ? 0.014 : 0.006 - 0.004 * Math.abs(f - 2.5));
          const b = bone(parent, name, x, y, z);
          if (thumb && j === 0) {
            b.rotation.z = sign * 0.42;
            b.rotation.x = -0.22;
          }
          const radius = (thumb ? 0.0125 : 0.0105) * (1 - j * 0.14);
          capsuleY(b, radius, len, 0, -len / 2, 0, 'phalanx');
          if (!lowDetail) {
            if (j > 0) ball(b, 0, 0, 0, radius * 1.12, radius * 0.8, radius * 1.12, 'interphalangeal-joint');
            if (j === 2) ball(b, 0, -len + radius * 0.35, 0, radius * 0.92, radius * 0.75, radius * 0.92, 'fingertip');
          }
          parent = b;
        }
      }

      // 髋：股骨头、大转子、髋臼缘
      const thigh = bone(hips, 'hip' + side, sign * 0.115, -0.045, 0);
      ball(thigh, 0, -0.006, 0, 0.072, 0.072, 0.068, 'femoral-head');
      if (!lowDetail) {
        jointDot(thigh, 0, -0.006, 0, 0.013);
        ball(thigh, sign * 0.072, -0.028, -0.004, 0.030, 0.038, 0.030, 'greater-trochanter');
        ball(thigh, 0, -0.010, 0.006, 0.078, 0.045, 0.070, 'acetabular-rim');
      }
      limb(thigh, 0.4, [0.094, 0.088, 0.055], 'thigh');
      if (!lowDetail) {
        ball(thigh, 0, -0.160, 0.058, 0.058, 0.150, 0.030, 'quadriceps');
        ball(thigh, 0, -0.170, -0.058, 0.052, 0.145, 0.028, 'hamstrings');
      }

      // 膝：股骨内/外侧髁、髌骨、胫骨平台
      const shin = bone(thigh, 'knee' + side, 0, -0.4, 0);
      ball(shin, 0, 0, 0.010, 0.054, 0.055, 0.052, 'knee-joint');
      if (!lowDetail) {
        jointDot(shin, 0, 0, 0.010, 0.013);
        for (const s of [-1, 1]) ball(shin, s * 0.044, 0.004, 0.004, 0.026, 0.032, 0.030, 'femoral-condyle');
        ball(shin, 0, 0.002, 0.058, 0.030, 0.036, 0.014, 'patella');
        ball(shin, 0, -0.026, 0.006, 0.052, 0.020, 0.048, 'tibial-plateau');
      }
      limb(shin, 0.4, [0.061, 0.056, 0.032], 'shin');
      if (!lowDetail) {
        rod(shin, [0.004, -0.03, 0.032], [0.004, -0.375, 0.022], 0.011, 'tibial-crest');
        rod(shin, [sign * 0.038, -0.04, -0.012], [sign * 0.028, -0.375, -0.012], 0.009, 'fibula');
        ball(shin, 0, -0.100, -0.048, 0.046, 0.105, 0.030, 'gastrocnemius');
      }

      // 踝：内/外踝；足：跟骨、距骨、足弓、跖骨、足背
      const ankle = bone(shin, 'ankle' + side, 0, -0.4, 0);
      ball(ankle, 0, -0.005, 0, 0.035, 0.046, 0.034, 'ankle-joint');
      if (!lowDetail) {
        jointDot(ankle, 0, -0.005, 0, 0.010);
        for (const s of [-1, 1]) ball(ankle, s * 0.034, -0.018, 0, 0.016, 0.026, 0.018, 'malleolus');
      }
      const foot = bone(ankle, 'foot' + side, 0, -0.025, 0.03);
      ball(foot, 0, -0.014, -0.042, 0.048, 0.040, 0.066, 'calcaneus', false);
      ball(foot, 0, -0.020, 0.030, 0.052, 0.036, 0.082, 'metatarsus', false);
      if (!lowDetail) {
        ball(foot, 0, 0.004, -0.006, 0.034, 0.028, 0.034, 'talus');
        // 内侧纵弓：足底由跟骨向跖骨头抬升
        ball(foot, sign * 0.020, -0.044, 0.012, 0.022, 0.012, 0.070, 'medial-arch');
        for (let m = 0; m < 4; m++) {
          rod(foot, [0, -0.026, -0.010 + m * 0.012], [(m - 1.5) * 0.019, -0.032, 0.085], 0.008, 'metatarsal');
        }
      }

      // 五趾：2 节 / 趾，拇趾最粗最长，趾间关节与趾甲
      for (let t = 0; t < 5; t++) {
        const len = TOE_LENGTHS[t];
        const x = (t - 2) * 0.020 * sign;
        let parent = foot;
        for (let j = 0; j < 2; j++) {
          const b = bone(parent, 'toe' + side + t + '_' + j, j ? 0 : x, j ? 0 : -0.018, j ? len * 0.55 : 0.093);
          const radius = (t === 0 ? 0.017 : 0.0125) * (j ? 0.86 : 1);
          const cz = len * (j ? 0.20 : 0.275);
          ball(b, 0, j ? -0.002 : -0.006, cz, radius, radius * 0.86, cz + 0.006, 'toe-phalanx');
          if (!lowDetail) {
            if (j > 0) ball(b, 0, 0, 0, radius * 1.05, radius * 0.8, radius * 1.05, 'interphalangeal-joint');
            ball(b, 0, radius * 0.55, cz + len * 0.14, radius * 0.78, radius * 0.28, len * 0.16, 'toenail');
          }
          parent = b;
        }
      }
    }

    // 统计信息供回归测试与调试使用；fingers/toes 保持既有返回契约。
    return {
      fingers: 10,
      toes: 10,
      facialFeatures: 0,
      lowDetail,
      anatomy: counts,
    };
  }

  g.ZYHumanMannequin = { build, FINGER_LENGTHS, TOE_LENGTHS };
})(typeof window !== 'undefined' ? window : globalThis);
