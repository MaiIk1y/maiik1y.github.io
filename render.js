// 画面。C# 那边告诉这里“有哪些物体、各在什么位置”，这里负责画出来。
import * as T from './lib/three.module.min.js?v=8870ee76';
import * as G from './shaders.js?v=8870ee76';

const FLOATS = 13; // 每个移动过的物体占几个数：编号 + 三个轴 + 位置
const half = T.DataUtils.toHalfFloat;
const SLICE = 25, NEAR = 45, SUN = 57, ABOVE = 60, BELOW = 35; // 不动的大块按多少米高切一层；会动的东西离镜头多近就一定留着影子；顺着阳光看离镜头多近的要留着投影子；往太阳那边、背太阳那边多远以内的才投影子
const frustum = new T.Frustum(), viewProj = new T.Matrix4(), ball = new T.Sphere();

export class View {
  constructor(canvas, pictures, things) {
    this.canvas = canvas; this.pictures = pictures; this.things = things;
    const R = this.R = new T.WebGLRenderer({ canvas, antialias: false, alpha: false, depth: false, stencil: false, powerPreference: 'high-performance' });
    R.setPixelRatio(1); R.outputColorSpace = T.LinearSRGBColorSpace; R.toneMapping = T.NoToneMapping; R.autoClear = false; R.info.autoReset = false; R.sortObjects = true;
    const gl = R.getContext(); this.hdr = !!(gl.getExtension('EXT_color_buffer_float') || gl.getExtension('EXT_color_buffer_half_float'));
    const debug = gl.getExtension('WEBGL_debug_renderer_info'); this.gpu = String(gl.getParameter(debug ? debug.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
    this.weak = /SwiftShader|llvmpipe|Basic Render/i.test(this.gpu); // 没有显卡加速，只能靠处理器硬算
    this.scene = new T.Scene(); this.scene.matrixWorldAutoUpdate = false; this.cam = new T.PerspectiveCamera(60, 1, .1, 400);
    this.meshes = new Map(); this.looks = new Map(); this.nodes = []; this.groups = new Map(); this.parts = new Map(); this.still = []; this.batches = []; this.dirty = new Set();
    this.white = picture1(255, 255, 255); this.flatBump = picture1(128, 128, 255);
    this.level = this.weak ? 3 : 0; this.scale = 1; this.size = [1, 1];
    this.makeShadow(); this.makeSky(); this.makeUniforms(); this.makeScreen();
    this.setQuality(this.level);
    canvas.addEventListener('webglcontextlost', e => e.preventDefault());
  }

  // ───────────── 公用的东西 ─────────────
  makeUniforms() {
    const v = n => Array.from({ length: n }, () => new T.Vector3());
    this.u = {
      uEnv: { value: this.white }, uFog: { value: new T.Vector4() }, uAmb: { value: v(3) }, uSun: { value: new T.Vector3() }, uDir: { value: new T.Vector3(0, 1, 0) },
      uShadow: { value: this.shadow.depthTexture }, uShadowMatrix: { value: new T.Matrix4() }, uShadowPower: { value: 1 }, uTexel: { value: 1 / this.shadow.width },
      uLightAt: { value: Array.from({ length: G.LIGHTS }, () => new T.Vector4(0, 0, 0, 1)) }, uLight: { value: v(G.LIGHTS) }, uLights: { value: 0 }, uReflect: { value: 1 },
    };
  }
  makeShadow() {
    const n = 2048, depth = new T.DepthTexture(n, n, T.UnsignedIntType); depth.compareFunction = T.LessEqualCompare; depth.minFilter = depth.magFilter = T.LinearFilter;
    this.shadow = new T.WebGLRenderTarget(n, n, { depthTexture: depth, format: T.RedFormat, minFilter: T.NearestFilter, magFilter: T.NearestFilter, generateMipmaps: false });
    this.sunCam = new T.OrthographicCamera(-1, 1, 1, -1, 1, 260); this.sunCam.layers.set(1);
    this.depthOnly = new T.ShaderMaterial({ vertexShader: G.DEPTH_VERTEX, fragmentShader: G.DEPTH, side: T.DoubleSide, colorWrite: false, polygonOffset: true, polygonOffsetFactor: 1.5, polygonOffsetUnits: 2 });
  }
  makeSky() {
    this.skyData = new Uint16Array(128 * 4).fill(half(1)); this.sky = new T.DataTexture(this.skyData, 1, 128, T.RGBAFormat, T.HalfFloatType); this.sky.minFilter = this.sky.magFilter = T.LinearFilter; this.sky.needsUpdate = true;
    const m = new T.ShaderMaterial({ uniforms: { uSky: { value: this.sky }, uInverse: { value: new T.Matrix4() } }, vertexShader: G.SKY_VERTEX, fragmentShader: G.SKY, depthWrite: false, depthFunc: T.LessEqualDepth });
    this.skyMesh = new T.Mesh(triangle(), m); this.skyMesh.frustumCulled = false; this.skyMesh.renderOrder = 100; this.scene.add(this.skyMesh);
  }
  makeScreen() {
    const pass = (f, u, more) => new T.ShaderMaterial({ uniforms: Object.fromEntries(Object.entries({ a: null, p: new T.Vector2(), ...u }).map(([k, value]) => [k, { value }])), vertexShader: G.SCREEN, fragmentShader: f, depthTest: false, depthWrite: false, blending: T.NoBlending, ...more });
    this.pass = { bright: pass(G.BRIGHT, { uLimit: 1 }), h: pass(G.BLUR_H), v: pass(G.BLUR_V), mix: pass(G.MIX, { b: null, uSpread: .6 }), final: pass(G.FINAL, { b: null, uTable: null, uBloom: 0, uExposure: 1, uSeed: 0, uEdge: new T.Vector2() }) };
    this.quad = new T.Mesh(triangle(), this.pass.final); this.quad.frustumCulled = false; this.one = new T.Scene(); this.one.add(this.quad); this.flat = new T.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  }
  draw(kind, input, to, more) {
    const m = this.pass[kind]; m.uniforms.a.value = input.texture; m.uniforms.p.value.set(1 / input.width, 1 / input.height); for (const k in more) m.uniforms[k].value = more[k];
    this.quad.material = m; this.R.setRenderTarget(to); this.R.render(this.one, this.flat); return to;
  }

  // ───────────── C# 发来的东西 ─────────────
  setup(info) {
    this.cam.near = info.near; this.cam.far = info.far; this.u.uReflect.value = info.reflect; if (info.env) this.u.uEnv.value = environment(info.env); const p = info.post, limit = toLinear(p.threshold);
    this.pass.bright.uniforms.uLimit.value = limit; this.pass.mix.uniforms.uSpread.value = .05 + .9 * p.scatter; const f = this.pass.final.uniforms; f.uBloom.value = p.bloom; f.uExposure.value = 2 ** p.exposure; f.uEdge.value.set(p.vignette * 3, p.smoothness * 5); f.uTable.value = gradeTable(p.contrast, p.saturation);
  }
  mesh(id, v, n, t, index, subs) {
    for (let i = 2; i < v.length; i += 3) { v[i] = -v[i]; n[i] = -n[i]; } // Unity 的 Z 轴和这里相反
    const flipped = new Uint32Array(index.length); for (let i = 0; i < index.length; i += 3) { flipped[i] = index[i]; flipped[i + 1] = index[i + 2]; flipped[i + 2] = index[i + 1]; }
    let at = 0; this.meshes.set(id, { v, n, t, index: flipped, subs: Array.from(subs, c => { const r = [at, c]; at += c; return r; }), parts: [] });
  }
  /// Blender 做的东西：从小包里取出来。同一件画很多次，显卡里只存一份
  thing(id, name) { const m = this.things.get(name); this.meshes.set(id, { ...m, subs: [[0, m.index.length]], parts: [], thing: true }); }
  picture(name, color) { const t = name && this.pictures[name]; if (!t) return null; if (color && t.colorSpace !== T.SRGBColorSpace) { t.colorSpace = T.SRGBColorSpace; t.needsUpdate = true; } return t; }
  material(id, m) {
    const lit = m.kind === 'lit', clear = m.surface > .5, add = m.blend > 1.5, bump = this.picture(m.bump), glowMap = this.picture(m.glowMap, true), map = this.picture(m.map, true), mask = this.picture(m.mask); if (clear && map) { map.wrapS = map.wrapT = m.name === '岩浆硬壳' ? T.RepeatWrapping : T.ClampToEdgeWrapping; }
    const u = { ...this.u, uColor: { value: new T.Vector4(...m.color) }, uMap: { value: map || this.white }, uST: { value: new T.Vector4(...m.st) } }, d = { TAPS: 9 };
    if (lit) { Object.assign(u, { uBump: { value: bump || this.flatBump }, uBumpScale: { value: m.bumpScale }, uSmooth: { value: m.smooth }, uMetal: { value: m.metal }, uGlow: { value: new T.Vector3(...m.glow) }, uGlowMap: { value: glowMap || this.white } }); if (bump) d.BUMP = 1; if (glowMap) d.GLOWMAP = 1; if (mask) { u.uMask = { value: mask }; d.MASK = 1; for (const t of [map, mask, glowMap]) t.wrapS = t.wrapT = T.ClampToEdgeWrapping; } }
    if (clear) d[add ? 'ADD' : 'ALPHA'] = 1;
    const make = (more, shape) => new T.ShaderMaterial({ name: m.name, uniforms: u, defines: { ...d, ...(m.kind === 'particle' && !shape ? { PARTICLE: 1 } : {}), ...more }, vertexShader: m.kind === 'particle' && !shape ? G.PARTICLE_VERTEX : G.VERTEX, fragmentShader: lit ? G.LIT : G.UNLIT, transparent: clear, depthWrite: !clear, side: m.cull < .5 ? T.DoubleSide : T.FrontSide, ...(clear ? add ? { blending: T.CustomBlending, blendEquation: T.AddEquation, blendSrc: T.OneFactor, blendDst: T.OneFactor } : { blending: T.NormalBlending } : { blending: T.NoBlending }) });
    this.looks.set(id, { id, info: m, u, make, order: clear ? /硬壳/.test(m.name) ? 1 : /影子/.test(m.name) ? 2 : 3 : lit ? 0 : 1, solid: null, inst: null });
  }
  solid(id) { const k = this.looks.get(id); return k.solid ||= k.make({}, true); /* 蒸汽柱、泡泡这样的整块模型，不是一颗颗的粒子 */ }

  /// 物体出现、消失、换了模型或材质
  change(list) {
    for (const [i, on, mesh, mats, cast, still, name] of list) {
      const n = this.nodes[i] ||= { i, slots: [], m: new Float32Array(16), has: false, still: !!still, batched: null };
      if (n.batched) this.unbatch(n); this.leave(n); n.on = !!on; if (!on) continue;
      Object.assign(n, { mesh, mats, cast: !!cast, name }); if (n.still && !this.built && !this.meshes.get(mesh).thing) continue; this.enter(n); if (n.has) this.move(n);
    }
  }
  enter(n) {
    const mesh = this.meshes.get(n.mesh); n.mats.forEach((mat, k) => {
      const sub = Math.min(k, mesh.subs.length - 1), cast = this.casts(n, mat), key = n.mesh + '/' + sub + '/' + mat + (cast ? 'c' : ''); let g = this.groups.get(key); if (!g) this.groups.set(key, g = this.group(mesh, sub, mat, cast));
      if (g.list.length === g.room) this.grow(g); n.slots.push({ g, at: g.list.length }); g.list.push(n); this.dirty.add(g);
    });
  }
  /// 和 Unity 一样：不受光照的材质（岩浆、影子、炉火）不会投下影子
  casts(n, mat) { return n.cast && this.looks.get(mat).info.kind === 'lit'; }
  leave(n) {
    for (const s of n.slots) { const g = s.g, last = g.list.pop(); this.dirty.add(g); if (last !== n) { g.list[s.at] = last; for (const o of last.slots) if (o.g === g) o.at = s.at; g.data.set(last.m, s.at * 16); } } n.slots.length = 0;
  }
  group(mesh, sub, mat, cast) {
    const k = this.looks.get(mat), geo = mesh.parts[sub] ||= part(mesh, sub), o = new T.InstancedMesh(geo, this.solid(mat), 4); o.instanceMatrix.setUsage(T.DynamicDrawUsage); o.frustumCulled = false; o.renderOrder = k.order; o.matrixAutoUpdate = false; if (cast) o.layers.enable(1); if (!geo.boundingSphere) geo.computeBoundingSphere(); this.scene.add(o); return { mesh: o, list: [], room: 4, data: new Float32Array(64), seen: new Int32Array(4), late: new Int32Array(4), count: -1, view: -1 }; // data 是全部成员的矩阵，显卡里只放看得见的
  }
  grow(g) { g.room *= 2; const a = new Float32Array(g.room * 16); a.set(g.data); g.mesh.instanceMatrix = new T.InstancedBufferAttribute(new Float32Array(g.room * 16), 16).setUsage(T.DynamicDrawUsage); g.data = a; g.seen = new Int32Array(g.room); g.late = new Int32Array(g.room); g.count = g.view = -1; this.dirty.add(g); }
  move(n) { for (const s of n.slots) { s.g.data.set(n.m, s.at * 16); this.dirty.add(s.g); } }

  /// 每帧画之前挑出看得见的：雾是指数平方的，超过 2.1 / 浓度 就什么也看不见了
  cull() {
    const c = this.cam, at = c.position, sun = this.u.uDir.value, fog = this.u.uFog.value.w, lim = Math.min(fog > 0 ? 2.1 / fog : Infinity, c.far);
    for (const o of this.batches) { const b = o.geometry.boundingSphere, along = (b.center.x - at.x) * sun.x + (b.center.y - at.y) * sun.y + (b.center.z - at.z) * sun.z; o.userData.view = o.geometry.boundingBox.distanceToPoint(at) <= lim; o.userData.shade = (o.layers.mask & 2) !== 0 && along - b.radius < ABOVE && along + b.radius > -BELOW; }
    frustum.setFromProjectionMatrix(viewProj.multiplyMatrices(c.projectionMatrix, c.matrixWorldInverse));
    for (const g of this.groups.values()) {
      const list = g.list, data = g.data, seen = g.seen, late = g.late, s = g.mesh.geometry.boundingSphere, sx = s.center.x, sy = s.center.y, sz = s.center.z; let count = 0, more = 0, changed = this.dirty.has(g); const casts = g.mesh.layers.mask & 2;
      for (let i = 0, a = 0; i < list.length; i++, a += 16) {
        const x = data[a] * sx + data[a + 4] * sy + data[a + 8] * sz + data[a + 12], y = data[a + 1] * sx + data[a + 5] * sy + data[a + 9] * sz + data[a + 13], z = data[a + 2] * sx + data[a + 6] * sy + data[a + 10] * sz + data[a + 14];
        const r = s.radius * Math.sqrt(Math.max(data[a] ** 2 + data[a + 1] ** 2 + data[a + 2] ** 2, data[a + 4] ** 2 + data[a + 5] ** 2 + data[a + 6] ** 2, data[a + 8] ** 2 + data[a + 9] ** 2 + data[a + 10] ** 2));
        const d = Math.sqrt((x - at.x) ** 2 + (y - at.y) ** 2 + (z - at.z) ** 2) - r; ball.center.set(x, y, z); ball.radius = r;
        if (d < lim && frustum.intersectsSphere(ball)) { if (seen[count] !== i) { seen[count] = i; changed = true; } count++; continue; }
        if (!casts) continue; const along = (x - at.x) * sun.x + (y - at.y) * sun.y + (z - at.z) * sun.z; // 远处或画面外的，影子可能落进画面
        if (along - r < ABOVE && along + r > -BELOW && (d < NEAR || (d + r) ** 2 - along * along < (SUN + r) ** 2)) late[more++] = i;
      }
      if (g.view !== count) { g.view = count; changed = true; } for (let i = 0; i < more; i++, count++) if (seen[count] !== late[i]) { seen[count] = late[i]; changed = true; } // 看得见的排在前面，只投影子的排在后面
      if (count !== g.count) { g.count = count; changed = true; }
      if (!changed || !count) continue;
      const attr = g.mesh.instanceMatrix, out = attr.array; for (let i = 0; i < count; i++) for (let k = 0, from = seen[i] * 16, to = i * 16; k < 16; k++) out[to + k] = data[from + k];
      attr.clearUpdateRanges(); attr.addUpdateRange(0, count * 16); attr.needsUpdate = true;
    }
    this.dirty.clear();
  }
  /// 画影子的时候和画画面的时候，各画哪些
  choose(shadow) {
    for (const o of this.batches) o.visible = shadow ? o.userData.shade : o.userData.view;
    for (const g of this.groups.values()) { g.mesh.count = shadow ? g.count : g.view; g.mesh.visible = g.mesh.count > 0; }
  }

  /// 不会动的东西，按材质和高度分层合并成几大块
  build() {
    this.built = true; const bins = new Map();
    for (const n of this.nodes) { if (!n?.still || !n.on || !n.has) continue; const mesh = this.meshes.get(n.mesh); if (mesh.thing) continue; n.batched = []; n.mats.forEach((mat, k) => { const cast = this.casts(n, mat), key = mat + (cast ? 'c' : ''), m = n.m, [x, y, z] = mesh.mid ||= middle(mesh.v), slice = Math.floor((m[1] * x + m[5] * y + m[9] * z + m[13]) / SLICE); let layers = bins.get(key); if (!layers) bins.set(key, layers = new Map()); let b = layers.get(slice); if (!b) layers.set(slice, b = { mat, cast, items: [] }); b.items.push({ n, mesh, sub: mesh.subs[Math.min(k, mesh.subs.length - 1)] }); }); }
    for (const layers of bins.values()) for (const b of layers.values()) {
      let nv = 0, ni = 0; for (const it of b.items) { it.map = new Map(); for (let i = 0; i < it.sub[1]; i++) { const x = it.mesh.index[it.sub[0] + i]; if (!it.map.has(x)) it.map.set(x, nv++); } ni += it.sub[1]; }
      const v = new Float32Array(nv * 3), nn = new Float32Array(nv * 3), t = new Float32Array(nv * 2), index = new Uint32Array(ni); let at = 0; const geo = new T.BufferGeometry();
      for (const it of b.items) {
        const m = it.n.m, s = [0, 4, 8].map(k => 1 / Math.max(1e-12, m[k] ** 2 + m[k + 1] ** 2 + m[k + 2] ** 2)), M = it.mesh;
        for (const [from, to] of it.map) { const x = M.v[from * 3], y = M.v[from * 3 + 1], z = M.v[from * 3 + 2], a = M.n[from * 3] * s[0], c = M.n[from * 3 + 1] * s[1], d = M.n[from * 3 + 2] * s[2]; for (let k = 0; k < 3; k++) { v[to * 3 + k] = m[k] * x + m[4 + k] * y + m[8 + k] * z + m[12 + k]; nn[to * 3 + k] = m[k] * a + m[4 + k] * c + m[8 + k] * d; } t[to * 2] = M.t[from * 2]; t[to * 2 + 1] = M.t[from * 2 + 1]; }
        it.n.batched.push({ geo, at, count: it.sub[1] }); for (let i = 0; i < it.sub[1]; i++) index[at++] = it.map.get(M.index[it.sub[0] + i]);
      }
      geo.setAttribute('position', new T.BufferAttribute(v, 3)); geo.setAttribute('normal', new T.BufferAttribute(nn, 3)); geo.setAttribute('uv', new T.BufferAttribute(t, 2)); geo.setIndex(new T.BufferAttribute(index, 1)); geo.computeBoundingBox(); geo.computeBoundingSphere(); const o = new T.Mesh(geo, this.solid(b.mat)); o.frustumCulled = true; o.matrixAutoUpdate = false; o.renderOrder = this.looks.get(b.mat).order; if (b.cast) o.layers.enable(1); this.scene.add(o); this.batches.push(o);
    }
  }
  /// 原来以为不动的东西动了（比如灯亮了）：从大块里挖掉，改成单独画
  unbatch(n) { for (const { geo, at, count } of n.batched) { geo.index.array.fill(0, at, at + count); geo.index.addUpdateRange(at, count); geo.index.needsUpdate = true; } n.batched = null; }

  /// 每一帧：F 是和 C# 共用的内存，o 是起点
  read(F, o) {
    let at = o + 512; const u = this.u;
    for (let k = F[o]; k > 0; k--, at += FLOATS) {
      const n = this.nodes[F[at]], m = n.m; m[0] = F[at + 1]; m[1] = F[at + 2]; m[2] = -F[at + 3]; m[4] = F[at + 4]; m[5] = F[at + 5]; m[6] = -F[at + 6]; m[8] = -F[at + 7]; m[9] = -F[at + 8]; m[10] = F[at + 9]; m[12] = F[at + 10]; m[13] = F[at + 11]; m[14] = -F[at + 12]; m[15] = 1; n.has = true;
      if (n.batched) { this.unbatch(n); this.enter(n); } if (n.slots.length) this.move(n); else if (n.still && this.built && n.on) { this.enter(n); this.move(n); }
    }
    if (!this.built) this.build();
    // 粒子
    for (const p of this.parts.values()) p.mesh.visible = false; at = o + F[o + 1];
    for (let k = F[o + 2]; k > 0; k--) { const sys = F[at], mat = F[at + 1], turn = F[at + 2], count = F[at + 3]; at += 4; this.particles(sys + '/' + mat, mat, turn, F, at, count); at += count * 12; }
    // 会变的材质（岩浆流动、发光变化）
    at = o + F[o + 3]; for (let k = F[o + 4]; k > 0; k--, at += 14) { const m = this.looks.get(F[at])?.u; if (!m) continue; m.uColor.value.set(F[at + 1], F[at + 2], F[at + 3], F[at + 4]); m.uST.value.set(F[at + 5], F[at + 6], F[at + 7], F[at + 8]); if (m.uGlow) { m.uGlow.value.set(F[at + 9], F[at + 10], F[at + 11]); m.uSmooth.value = F[at + 12]; m.uMetal.value = F[at + 13]; } }
    // 灯：离镜头近的优先
    at = o + F[o + 5]; const x = F[o + 8], y = F[o + 9], z = F[o + 10], lamps = []; for (let k = F[o + 6]; k > 0; k--, at += 7) lamps.push([Math.hypot(F[at] - x, F[at + 1] - y, F[at + 2] - z) - F[at + 3], at]); lamps.sort((a, b) => a[0] - b[0]); const many = Math.min(this.maxLights, lamps.length); u.uLights.value = many;
    for (let i = 0; i < many; i++) { const a = lamps[i][1]; u.uLightAt.value[i].set(F[a], F[a + 1], -F[a + 2], F[a + 3]); u.uLight.value[i].set(F[a + 4], F[a + 5], F[a + 6]); }
    // 镜头、雾、环境光、太阳
    const c = this.cam; c.position.set(x, y, -z); c.up.set(F[o + 14], F[o + 15], -F[o + 16]); c.lookAt(x + F[o + 11], y + F[o + 12], -z - F[o + 13]); if (c.fov !== F[o + 17]) { c.fov = F[o + 17]; c.updateProjectionMatrix(); } c.updateMatrixWorld();
    u.uFog.value.set(F[o + 18], F[o + 19], F[o + 20], F[o + 21]); for (let i = 0; i < 3; i++) u.uAmb.value[i].set(F[o + 22 + i * 3], F[o + 23 + i * 3], F[o + 24 + i * 3]); u.uSun.value.set(F[o + 31], F[o + 32], F[o + 33]); u.uDir.value.set(-F[o + 34], -F[o + 35], F[o + 36]).normalize(); u.uShadowPower.value = F[o + 37];
    if (F[o + 7]) { for (let i = 0; i < 128; i++) { for (let k = 0; k < 3; k++) this.skyData[i * 4 + k] = half(Math.min(60000, F[o + 64 + i * 3 + k])); } this.sky.needsUpdate = true; }
  }
  particles(key, mat, turn, F, at, count) {
    let p = this.parts.get(key); if (!p || p.room < count) {
      if (p) { this.scene.remove(p.mesh); p.mesh.geometry.dispose(); } const room = Math.max(64, count * 2 | 0), geo = new T.InstancedBufferGeometry(); geo.setAttribute('position', new T.BufferAttribute(new Float32Array([-.5, -.5, 0, .5, -.5, 0, .5, .5, 0, -.5, .5, 0]), 3)); geo.setAttribute('uv', new T.BufferAttribute(new Float32Array([0, 0, 1, 0, 1, 1, 0, 1]), 2)); geo.setIndex([0, 1, 2, 0, 2, 3]);
      const buf = new T.InstancedInterleavedBuffer(new Float32Array(room * 12), 12).setUsage(T.DynamicDrawUsage); ['iAt', 'iColor', 'iTurn'].forEach((n, i) => geo.setAttribute(n, new T.InterleavedBufferAttribute(buf, 4, i * 4)));
      const m = this.looks.get(mat).make(turn ? { TURN: 1 } : {}); m.side = T.DoubleSide; const mesh = new T.Mesh(geo, m); mesh.frustumCulled = false; mesh.matrixAutoUpdate = false; mesh.renderOrder = 5; this.scene.add(mesh); this.parts.set(key, p = { mesh, buf, room });
    }
    p.buf.array.set(F.subarray(at, at + count * 12)); p.buf.clearUpdateRanges(); p.buf.addUpdateRange(0, count * 12); p.buf.needsUpdate = true; p.mesh.geometry.instanceCount = count; p.mesh.visible = true;
  }

  // ───────────── 画质 ─────────────
  /// 0 最好 … 4 最省
  setQuality(q) {
    this.level = q = Math.max(0, Math.min(4, q)); this.maxLights = [8, 8, 6, 4, 3][q]; this.samples = [4, 4, 2, 0, 0][q]; this.pixels = [2.2e6, 1.45e6, 9.5e5, 5.5e5, 2.6e5][q]; this.bloomDiv = q > 2 ? 4 : 2; this.shadowEvery = q > 2 ? 2 : 1; this.targets = null;
  }
  resize(w, h, dpr) { if (this.size[0] === w && this.size[1] === h && this.dpr === dpr) return; this.size = [w, h]; this.dpr = dpr; this.targets = null; }
  prepare() {
    const [w, h] = this.size, want = w * h * this.dpr ** 2, k = Math.min(1, Math.sqrt(this.pixels / want)) * this.dpr, W = Math.max(2, Math.round(w * k)), H = Math.max(2, Math.round(h * k)); this.R.setSize(W, H, false);
    if (this.made) for (const t of this.made) t.dispose(); this.made = []; const target = (a, b, more) => { const t = new T.WebGLRenderTarget(Math.max(1, a | 0), Math.max(1, b | 0), { type: this.hdr ? T.HalfFloatType : T.UnsignedByteType, minFilter: T.LinearFilter, magFilter: T.LinearFilter, depthBuffer: false, generateMipmaps: false, ...more }); this.made.push(t); return t; };
    const t = this.targets = { main: target(W, H, { samples: this.samples, depthBuffer: true }), down: [], side: [], up: [] }; let a = W / this.bloomDiv, b = H / this.bloomDiv; const many = Math.min(6, Math.max(2, Math.floor(Math.log2(Math.max(a, b)) - 1))); for (let i = 0; i < many; i++) { t.down.push(target(a, b)); if (i) t.side.push(target(a, b)); else t.side.push(null); if (i < many - 1) t.up.push(target(a, b)); a /= 2; b /= 2; }
    this.cam.aspect = W / H; this.cam.updateProjectionMatrix(); this.frame = 0;
  }

  render() {
    const R = this.R, u = this.u; if (!this.targets) this.prepare(); R.info.reset(); this.frame++; this.cull();
    if (this.frame % this.shadowEvery === 0 || this.frame < 3) { // 太阳的影子：只照镜头附近，对齐到格子上，走动时影子边缘不会抖
      const S = this.sunCam, r = 32, f = new T.Vector3(); this.cam.getWorldDirection(f); const mid = this.cam.position.clone().addScaledVector(f, 11); S.left = S.bottom = -r; S.right = S.top = r; S.up.set(0, 0, 1); S.position.set(0, 0, 0).addScaledVector(u.uDir.value, 1); S.lookAt(0, 0, 0); S.updateMatrixWorld(); const q = S.quaternion, inv = q.clone().invert(), step = 2 * r / this.shadow.width, l = mid.clone().applyQuaternion(inv); l.x = Math.round(l.x / step) * step; l.y = Math.round(l.y / step) * step; l.applyQuaternion(q);
      S.position.copy(l).addScaledVector(u.uDir.value, 130); S.updateMatrixWorld(); S.updateProjectionMatrix(); u.uShadowMatrix.value.multiplyMatrices(S.projectionMatrix, S.matrixWorldInverse); this.choose(true); this.scene.overrideMaterial = this.depthOnly; R.setRenderTarget(this.shadow); R.clear(true, true, false); R.render(this.scene, S); this.scene.overrideMaterial = null;
    }
    this.choose(false); const t = this.targets, sky = this.skyMesh.material.uniforms; sky.uInverse.value.multiplyMatrices(this.cam.matrixWorld, this.cam.projectionMatrixInverse); R.setRenderTarget(t.main); R.clear(true, true, false); R.render(this.scene, this.cam);
    this.draw('bright', t.main, t.down[0]); for (let i = 1; i < t.down.length; i++) { this.draw('h', t.down[i - 1], t.side[i]); this.draw('v', t.side[i], t.down[i]); } let low = t.down[t.down.length - 1]; for (let i = t.down.length - 2; i >= 0; i--) low = this.draw('mix', t.down[i], t.up[i], { b: low.texture });
    this.draw('final', t.main, null, { b: low.texture, uSeed: this.frame % 61 });
  }
}

function triangle() { const g = new T.BufferGeometry(); g.setAttribute('position', new T.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3)); return g; }
function picture1(...c) { const t = new T.DataTexture(new Uint8Array([...c, 255]), 1, 1); t.needsUpdate = true; return t; }
/// 模型自己的包围盒中心（有些模型的顶点离原点很远）
function middle(v) { const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity]; for (let i = 0; i < v.length; i++) { const k = i % 3; lo[k] = Math.min(lo[k], v[i]); hi[k] = Math.max(hi[k], v[i]); } return lo.map((a, k) => (a + hi[k]) / 2); }
function part(m, sub) {
  const [at, count] = m.subs[sub], map = new Map(), index = new Uint32Array(count); for (let i = 0; i < count; i++) { const x = m.index[at + i]; if (!map.has(x)) map.set(x, map.size); index[i] = map.get(x); } const v = new Float32Array(map.size * 3), n = new Float32Array(map.size * 3), t = new Float32Array(map.size * 2);
  for (const [a, b] of map) { for (let k = 0; k < 3; k++) { v[b * 3 + k] = m.v[a * 3 + k]; n[b * 3 + k] = m.n[a * 3 + k]; } t[b * 2] = m.t[a * 2]; t[b * 2 + 1] = m.t[a * 2 + 1]; } const g = new T.BufferGeometry(); g.setAttribute('position', new T.BufferAttribute(v, 3)); g.setAttribute('normal', new T.BufferAttribute(n, 3)); g.setAttribute('uv', new T.BufferAttribute(t, 2)); g.setIndex(new T.BufferAttribute(map.size < 65536 ? new Uint16Array(index) : index, 1)); return g;
}
export function texture(image) { const t = new T.Texture(image); t.wrapS = t.wrapT = T.RepeatWrapping; t.anisotropy = 6; t.needsUpdate = true; return t; }
const toLinear = v => v <= .04045 ? v / 12.92 : v < 1 ? ((v + .055) / 1.055) ** 2.4 : v ** 2.2, toScreen = v => v <= .0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - .055;

/// 反射环境只随仰角变化，按粗糙度预先模糊成一张小表
function environment({ n, f }) {
  const EN = 64, RN = 8, d = new Uint16Array(EN * RN * 4), at = y => { const e = Math.asin(Math.max(-1, Math.min(1, y))); if (Math.abs(y) > .7072) { const face = y > 0 ? f[2] : f[3], r = Math.min(1, Math.tan(Math.PI / 2 - Math.abs(e))); return face[(n >> 1) * n + Math.min(n - 1, Math.floor((r * .5 + .5) * n))]; } return f[4][Math.min(n - 1, Math.max(0, Math.floor((1 - Math.tan(e)) * .5 * n))) * n + (n >> 1)]; };
  for (let r = 0; r < RN; r++) for (let i = 0; i < EN; i++) { const e0 = (i / (EN - 1) * 2 - 1) * Math.PI / 2, w = Math.max(.01, Math.pow(r / (RN - 1), 1.3) * 1.5), s = [0, 0, 0]; let t = 0; for (let k = -20; k <= 20; k++) { const c = at(Math.sin(e0 + k / 20 * w)), g = Math.exp(-3 * (k / 20) ** 2); for (let j = 0; j < 3; j++) s[j] += c[j] * g; t += g; } for (let j = 0; j < 3; j++) d[(r * EN + i) * 4 + j] = half(s[j] / t); d[(r * EN + i) * 4 + 3] = half(1); }
  const t = new T.DataTexture(d, EN, RN, T.RGBAFormat, T.HalfFloatType); t.minFilter = t.magFilter = T.LinearFilter; t.needsUpdate = true; return t;
}

/// 颜色表：ACES 电影色调 + 对比度 + 饱和度，公式和 URP 一样
function gradeTable(contrast, saturation) {
  const N = 32, d = new Uint16Array(N ** 3 * 4), mul = (m, c) => [m[0] * c[0] + m[1] * c[1] + m[2] * c[2], m[3] * c[0] + m[4] * c[1] + m[5] * c[2], m[6] * c[0] + m[7] * c[1] + m[8] * c[2]], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], lerp = (a, b, t) => a + (b - a) * t;
  const S0 = [.4397010, .3829780, .1773350, .0897923, .8134230, .0967616, .0175440, .1115440, .8707040], A1 = [1.4514393161, -.2365107469, -.2149285693, -.0765537734, 1.1762296998, -.0996759264, .0083161484, -.0060324498, .9977163014], X1 = [.6624541811, .1340042065, .1561876870, .2722287168, .6740817658, .0536895174, -.0055746495, .0040607335, 1.0103391003], X2 = [1.6410233797, -.3248032942, -.2364246952, -.6636628587, 1.6153315917, .0167563477, .0117218943, -.0082844420, .9883948585], XR = [3.2409699419, -1.5373831776, -.4986107603, -.9692436363, 1.8759675015, .0415550574, .0556300797, -.2039769589, 1.0569715142], DC = [.98722400, -.00611327, .0159533, -.00759836, 1.00186000, .0053302, .00307257, -.00509595, 1.0816800], Y = [.272229, .674082, .0536895];
  const aces = c => {
    c = mul(S0, c); const mi = Math.min(...c), ma = Math.max(...c), sat = (Math.max(ma, 1e-4) - Math.max(mi, 1e-4)) / Math.max(ma, 1e-2), [r, g, b] = c, k = Math.max(b * (b - g) + g * (g - r) + r * (r - b), 0), yc = (r + g + b + 1.75 * Math.sqrt(k)) / 3, x = (sat - .4) / .2, t = Math.max(1 - Math.abs(x / 2), 0), s = (1 + Math.sign(x) * (1 - t * t)) / 2, gl = .05 * s, gm = .08, add = yc <= 2 / 3 * gm ? gl : yc >= 2 * gm ? 0 : gl * (gm / yc - .5); c = c.map(v => v * (1 + add));
    const h = c[0] === c[1] && c[1] === c[2] ? 0 : Math.atan2(Math.sqrt(3) * (c[1] - c[2]), 2 * c[0] - c[1] - c[2]) * 180 / Math.PI; let w = Math.max(0, Math.min(1, 1 - Math.abs(2 * h / 135))); w = w * w * (3 - 2 * w); w *= w; c[0] += w * sat * (.03 - c[0]) * .18; c = mul(A1, c).map(v => Math.max(v, 0)); let l = dot(c, Y); c = c.map(v => lerp(l, v, .96)).map(v => (v * (v + .0245786) - .000090537) / (v * (.983729 * v + .4329510) + .238081));
    let X = mul(X1, c); const su = Math.max(X[0] + X[1] + X[2], 1e-5), cx = X[0] / su, cy = Math.max(X[1] / su, 1e-5), yy = Math.pow(Math.max(X[1], 0), .9811); X = [cx * yy / cy, yy, (1 - cx - X[1] / su) * yy / cy]; c = mul(X2, X); l = dot(c, Y); c = c.map(v => lerp(l, v, .93)); return mul(XR, mul(DC, mul(X1, c))).map(v => Math.max(0, Math.min(1, v)));
  };
  const open = Array.from({ length: N }, (_, i) => Math.max(0, (10 ** ((i / (N - 1) - .386036) / .244161) - .047996) / 5.555556));
  for (let b = 0, o = 0; b < N; b++) for (let g = 0; g < N; g++) for (let r = 0; r < N; r++, o += 4) { let c = aces([open[r], open[g], open[b]]).map(v => Math.max((10 ** (((.244161 * Math.log10(5.555556 * v + .047996) + .386036 - .4135884) * (1 + contrast / 100) + .4135884 - .386036) / .244161) - .047996) / 5.555556, 0)); const u = dot(c, [.2126729, .7151522, .0721750]); c = c.map(v => toScreen(Math.max(0, Math.min(1, u + (v - u) * (1 + saturation / 100))))); d[o] = half(c[0]); d[o + 1] = half(c[1]); d[o + 2] = half(c[2]); d[o + 3] = half(1); }
  const t = new T.Data3DTexture(d, N, N, N); t.format = T.RGBAFormat; t.type = T.HalfFloatType; t.minFilter = t.magFilter = T.LinearFilter; t.wrapS = t.wrapT = t.wrapR = T.ClampToEdgeWrapping; t.unpackAlignment = 1; t.needsUpdate = true; return t;
}

/// 解开 Blender 做的那包东西（格式见 Blender/export.py）：每件一份点、法线、贴图坐标、三角形
export async function unpack(bytes) {
  const raw = new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()), size = raw[0] | raw[1] << 8 | raw[2] << 16 | raw[3] << 24, head = JSON.parse(new TextDecoder().decode(raw.subarray(4, 4 + size))), out = new Map(); let at = 4 + size;
  const wide = n => { const a = new Uint16Array(n); let sum = 0; for (let i = 0; i < n; i++) { sum = sum + (raw[at + i] | raw[at + n + i] << 8) & 65535; a[i] = sum; } at += n * 2; return a; }, thin = n => { const a = new Uint8Array(n); let sum = 0; for (let i = 0; i < n; i++) { sum = sum + raw[at + i] & 255; a[i] = sum; } at += n; return a; };
  for (const [name, k, n, count] of head) {
    const P = [0, 1, 2].map(() => wide(n)), N = [0, 1, 2].map(() => thin(n)), U = [0, 1].map(() => wide(n)), I = wide(count), v = new Float32Array(n * 3), nn = new Float32Array(n * 3), t = new Float32Array(n * 2), index = new Uint32Array(count);
    for (let i = 0; i < n; i++) { for (let c = 0; c < 3; c++) { const f = c === 2 ? -1 : 1; v[i * 3 + c] = (P[c][i] << 16 >> 16) * k * f; nn[i * 3 + c] = (N[c][i] << 24 >> 24) / 127 * f; } t[i * 2] = U[0][i] / 65535; t[i * 2 + 1] = U[1][i] / 65535; } // Z 轴和 Unity 相反
    for (let i = 0; i < count; i += 3) { index[i] = I[i]; index[i + 1] = I[i + 2]; index[i + 2] = I[i + 1]; } out.set(name, { v, n: nn, t, index });
  }
  return out;
}
