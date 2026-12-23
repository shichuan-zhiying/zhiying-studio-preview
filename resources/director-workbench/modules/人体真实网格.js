/*
 * 真实网格级人体渲染层。
 *
 * 离线烘焙产物 resources/human-mesh.bin + .json 把 83 个分段网格合并成
 * 一张 14454 顶点 / 23280 三角面的连续蒙皮人体；关节过渡带内含平滑权重，
 * 因此弯曲时相邻段连续变形，不再出现刚性拼接的断裂与穿插。
 *
 * 骨骼名称、层级与 bind 矩阵沿用导演台既有契约（root/spine/.../finger/toe），
 * 姿势系统、关键帧、动作录制、群演、碰撞代理全部无需改造。
 */
(function (g) {
  'use strict';

  const META_URL = './resources/human-mesh.json';
  const BIN_URL = './resources/human-mesh.bin';
  const REQUIRED = ['position', 'normal', 'index', 'skinIndex', 'skinWeight', 'boneInverse'];

  let meta = null;
  let binary = null;
  let pending = null;
  let sharedGeometry = null;

  function validate(document, buffer) {
    if (!document || document.version !== 1 || !document.buffers || !Array.isArray(document.boneNames)) {
      throw new Error('真实人体网格元数据版本无效');
    }
    for (const key of REQUIRED) {
      const part = document.buffers[key];
      const alignment = key === 'skinIndex' ? 2 : 4;
      if (!part || !Number.isFinite(part.offset) || !Number.isFinite(part.byteLength) ||
          part.offset % alignment !== 0 ||
          part.offset + part.byteLength > buffer.byteLength) {
        throw new Error('真实人体网格缓冲区无效：' + key);
      }
    }
    if (document.buffers.position.count !== document.vertexCount ||
        document.buffers.skinWeight.count !== document.vertexCount ||
        document.buffers.boneInverse.count !== document.boneNames.length) {
      throw new Error('真实人体网格顶点或骨骼数量不匹配');
    }
    return document;
  }

  async function prepare() {
    if (meta && binary) return meta;
    if (!pending) {
      pending = (async () => {
        const [metaResponse, binaryResponse] = await Promise.all([fetch(META_URL), fetch(BIN_URL)]);
        if (!metaResponse.ok || !binaryResponse.ok) throw new Error('真实人体网格资源不可用');
        const [document, buffer] = await Promise.all([metaResponse.json(), binaryResponse.arrayBuffer()]);
        validate(document, buffer);
        meta = document;
        binary = buffer;
        sharedGeometry = null;
        return document;
      })().finally(() => { pending = null; });
    }
    return pending;
  }

  function typed(document, buffer, name, Ctor) {
    const part = document.buffers[name];
    return new Ctor(buffer, part.offset, part.byteLength / Ctor.BYTES_PER_ELEMENT);
  }

  function createGeometry(T, document, buffer) {
    const geometry = new T.BufferGeometry();
    geometry.setAttribute('position', new T.BufferAttribute(typed(document, buffer, 'position', Float32Array), 3));
    geometry.setAttribute('normal', new T.BufferAttribute(typed(document, buffer, 'normal', Float32Array), 3));
    geometry.setAttribute('skinIndex', new T.BufferAttribute(typed(document, buffer, 'skinIndex', Uint16Array), 4));
    geometry.setAttribute('skinWeight', new T.BufferAttribute(typed(document, buffer, 'skinWeight', Float32Array), 4));
    geometry.setIndex(new T.BufferAttribute(typed(document, buffer, 'index', Uint32Array), 1));
    geometry.computeBoundingBox();
    geometry.computeBoundingSphere();
    return geometry;
  }

  function boneInverses(T, document, buffer) {
    const values = typed(document, buffer, 'boneInverse', Float32Array);
    return document.boneNames.map((_, index) => new T.Matrix4().fromArray(values, index * 16));
  }

  function createSkeleton(T, bones, document, buffer) {
    const list = document.boneNames.map((name) => bones[name]);
    if (list.some((bone) => !bone || !bone.isBone)) {
      throw new Error('真实人体网格与导演台骨架契约不匹配');
    }
    return new T.Skeleton(list, boneInverses(T, document, buffer));
  }

  function createSkin(T, group, bones, document, buffer, material) {
    const skeleton = createSkeleton(T, bones, document, buffer);
    const skin = new T.SkinnedMesh(createGeometry(T, document, buffer), material);
    skin.bind(skeleton, new T.Matrix4());
    skin.frustumCulled = false;
    skin.castShadow = false;
    skin.receiveShadow = true;
    skin.userData.noCollision = true;
    skin.userData.humanMesh = true;
    group.add(skin);
    return { skin, skeleton };
  }

  // 静态碰撞代理：蒙皮网格的 boundingBox 是 bind pose 的，不能直接参与 OBB 求解。
  // 代理不可见但保持与原白模主体相近的碰撞体积，且随骨骼更新矩阵。
  const PROXIES = [
    ['root', [0, -0.06, 0], [0.32, 0.20, 0.22]],
    ['spine', [0, 0.20, 0], [0.40, 0.42, 0.26]],
    ['neck', [0, 0.045, 0], [0.12, 0.09, 0.12]],
    ['head', [0, 0.12, 0], [0.20, 0.25, 0.20]],
  ];
  for (const side of ['L', 'R']) {
    PROXIES.push(
      ['shoulder' + side, [0, -0.14, 0], [0.14, 0.28, 0.14]],
      ['elbow' + side, [0, -0.13, 0], [0.10, 0.26, 0.10]],
      ['wrist' + side, [0, -0.02, 0], [0.08, 0.08, 0.08]],
      ['hip' + side, [0, -0.20, 0], [0.18, 0.40, 0.18]],
      ['knee' + side, [0, -0.20, 0], [0.12, 0.40, 0.12]],
      ['foot' + side, [0, -0.03, 0.05], [0.10, 0.08, 0.25]],
    );
  }

  function addCollisionProxies(T, bones, material) {
    const cache = new Map();
    let count = 0;
    for (const [name, position, size] of PROXIES) {
      const bone = bones[name];
      if (!bone) continue;
      const key = size.join(',');
      let geometry = cache.get(key);
      if (!geometry) {
        geometry = new T.BoxGeometry(size[0], size[1], size[2]);
        cache.set(key, geometry);
      }
      const proxy = new T.Mesh(geometry, material);
      proxy.position.set(position[0], position[1], position[2]);
      proxy.visible = false;
      proxy.userData.collisionProxy = true;
      proxy.userData.anatomy = 'collision-proxy';
      bone.add(proxy);
      count++;
    }
    return count;
  }

  function attach(options) {
    if (!meta || !binary) return null;
    const { T, group, bones, material, collisionMaterial } = options;
    const result = sharedSkin(T, group, bones, material);
    if (!result) return null;
    result.proxies = addCollisionProxies(T, bones, collisionMaterial || material);
    return result;
  }

  function geometry(T) {
    if (!meta || !binary) return null;
    if (!sharedGeometry) sharedGeometry = createGeometry(T, meta, binary);
    return sharedGeometry;
  }

  function sharedSkin(T, group, bones, material) {
    const geo = geometry(T);
    if (!geo) return null;
    const skeleton = createSkeleton(T, bones, meta, binary);
    const skin = new T.SkinnedMesh(geo, material);
    skin.bind(skeleton, new T.Matrix4());
    skin.frustumCulled = false;
    skin.castShadow = false;
    skin.receiveShadow = true;
    skin.userData.noCollision = true;
    skin.userData.humanMesh = true;
    skin.userData.sharedGeometry = true;
    group.add(skin);
    return { skin, skeleton };
  }

  function status() {
    return {
      ready: Boolean(meta && binary),
      vertexCount: meta?.vertexCount || 0,
      triangleCount: meta?.triangleCount || 0,
      boneCount: meta?.boneNames.length || 0,
      blendedRatio: meta?.stats?.blendedRatio || 0,
    };
  }

  g.ZYHumanMesh = {
    prepare, attach, geometry, sharedSkin, status,
    createGeometry, createSkeleton, createSkin, addCollisionProxies,
    validate, META_URL, BIN_URL, PROXIES,
  };
})(typeof window !== 'undefined' ? window : globalThis);
