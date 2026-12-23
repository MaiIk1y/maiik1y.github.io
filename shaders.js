// 着色器。光照公式照着 Unity 的通用渲染管线（URP）写，所以颜色和 Unity 里接近
export const LIGHTS = 8; // 同时最多几盏灯

export const VERTEX = `
varying vec3 vP, vN; varying vec2 vT; varying float vZ;
uniform vec4 uST;
void main() {
#ifdef USE_INSTANCING
  mat4 m = instanceMatrix;
  vec3 n = mat3(m) * (normal / vec3(dot(m[0].xyz, m[0].xyz), dot(m[1].xyz, m[1].xyz), dot(m[2].xyz, m[2].xyz)));
  vec4 w = m * vec4(position, 1.);
#else
  vec3 n = normal; vec4 w = vec4(position, 1.);
#endif
  vP = w.xyz; vN = normalize(n); vT = uv * uST.xy + uST.zw;
  vec4 v = viewMatrix * w; vZ = -v.z;
  gl_Position = projectionMatrix * v;
}`;

export const LIT = `
precision highp float; precision highp sampler2DShadow;
varying vec3 vP, vN; varying vec2 vT; varying float vZ;
uniform sampler2D uMap, uBump, uGlowMap, uMask, uEnv; uniform sampler2DShadow uShadow;
uniform vec4 uColor, uFog, uLightAt[${LIGHTS}]; uniform vec3 uGlow, uAmb[3], uSun, uDir, uLight[${LIGHTS}];
uniform float uSmooth, uMetal, uBumpScale, uShadowPower, uReflect, uTexel; uniform mat4 uShadowMatrix; uniform int uLights;

vec3 shine(vec3 spec, float r2, float norm, vec3 n, vec3 l, vec3 v) {
  vec3 h = normalize(l + v); float nh = clamp(dot(n, h), 0., 1.), lh = clamp(dot(l, h), 0., 1.), d = nh * nh * (r2 - 1.) + 1.00001;
  return spec * (r2 / (d * d * max(.1, lh * lh) * norm));
}
float shade(vec3 p, vec3 n) {
  vec3 c = (uShadowMatrix * vec4(p + n * .035, 1.)).xyz * .5 + .5;
  if (any(lessThan(c.xy, vec2(.004))) || any(greaterThan(c.xy, vec2(.996))) || c.z > 1.) return 1.;
  c.z -= .0007; float s = 0.;
#if TAPS > 4
  for (int x = -1; x <= 1; x++) for (int y = -1; y <= 1; y++) s += texture(uShadow, vec3(c.xy + vec2(x, y) * uTexel * 1.25, c.z));
  s /= 9.;
#else
  for (int x = 0; x < 2; x++) for (int y = 0; y < 2; y++) s += texture(uShadow, vec3(c.xy + (vec2(x, y) - .5) * uTexel * 1.3, c.z));
  s /= 4.;
#endif
  return mix(1., s, uShadowPower);
}
void main() {
  vec4 a = texture2D(uMap, vT) * uColor; vec3 flat_ = normalize(vN), n = flat_;
#ifdef BUMP
  vec3 t = texture2D(uBump, vT).xyz * 2. - 1.; t.xy *= uBumpScale;
  vec3 q0 = dFdx(vP), q1 = dFdy(vP); vec2 s0 = dFdx(vT), s1 = dFdy(vT);
  vec3 S = q0 * s1.t - q1 * s0.t, B = q1 * s0.s - q0 * s1.s; float det = sign(s0.x * s1.y - s1.x * s0.y);
  if (det != 0.) n = normalize(normalize(S) * det * t.x + normalize(B) * det * t.y + n * t.z);
#endif
  vec3 v = normalize(cameraPosition - vP);
#ifdef MASK
  vec2 k_ = texture2D(uMask, vT).rg; float metal = k_.r, smoothly = k_.g * uSmooth; // 每一处有多像金属、多光滑，看贴图
#else
  float metal = uMetal, smoothly = uSmooth;
#endif
  float omr = .96 * (1. - metal), pr = 1. - smoothly, r = max(pr * pr, .0078125), r2 = r * r, norm = r * 4. + 2.;
  vec3 diff = a.rgb * omr, spec = mix(vec3(.04), a.rgb, metal);
  vec3 amb = n.y > 0. ? mix(uAmb[1], uAmb[0], n.y * (1.4 - .4 * n.y)) : mix(uAmb[1], uAmb[2], -n.y * (1.4 + .4 * n.y));
  vec3 rf = reflect(-v, n), env = texture2D(uEnv, vec2(asin(clamp(rf.y, -1., 1.)) / 3.14159 * (63. / 64.) + .5, (pr * 7. + .5) / 8.)).rgb * uReflect;
  float fr = 1. - clamp(dot(n, v), 0., 1.); fr *= fr; fr *= fr;
  vec3 c = amb * diff + env * (1. / (r2 + 1.)) * mix(spec, vec3(clamp(smoothly + 1. - omr, 0., 1.)), fr);
  float nl = clamp(dot(n, uDir), 0., 1.);
  if (nl > 0.) c += uSun * nl * shade(vP, flat_) * (diff + shine(spec, r2, norm, n, uDir, v));
  for (int i = 0; i < ${LIGHTS}; i++) {
    if (i >= uLights) break;
    vec3 d = uLightAt[i].xyz - vP; float q = dot(d, d), k = q / (uLightAt[i].w * uLightAt[i].w); if (k >= 1.) continue;
    float s = 1. - k * k; vec3 l = d * inversesqrt(q); float m = clamp(dot(n, l), 0., 1.);
    c += uLight[i] * (s * s / q * m) * (diff + shine(spec, r2, norm, n, l, v));
  }
#ifdef GLOWMAP
  c += uGlow * texture2D(uGlowMap, vT).rgb;
#else
  c += uGlow;
#endif
  float f = uFog.w * vZ; gl_FragColor = vec4(mix(uFog.rgb, c, exp(-f * f)), 1.);
}`;

// 不受光照的东西：岩浆、炉火、影子、光柱、粒子
export const UNLIT = `
precision highp float; varying vec2 vT; varying float vZ; uniform sampler2D uMap; uniform vec4 uColor, uFog;
#ifdef PARTICLE
varying vec4 vC;
#endif
void main() {
  vec4 c = texture2D(uMap, vT) * uColor;
#ifdef PARTICLE
  c *= vC;
#endif
  float f = uFog.w * vZ; f = exp(-f * f);
#if defined(ADD)
  gl_FragColor = vec4(c.rgb * c.a * f, c.a);
#elif defined(ALPHA)
  gl_FragColor = vec4(mix(uFog.rgb, c.rgb, f), c.a);
#else
  gl_FragColor = vec4(mix(uFog.rgb, c.rgb, f), 1.);
#endif
}`;

export const PARTICLE_VERTEX = `
attribute vec4 iAt, iColor, iTurn; varying vec2 vT; varying vec4 vC; varying float vZ;
void main() {
  vT = uv; vC = iColor; vec3 r = position * iAt.w, at = vec3(iAt.xy, -iAt.z); vec4 v; // Unity 的 Z 轴和这里相反
#ifdef TURN
  vec4 q = vec4(-iTurn.xy, iTurn.zw); r += 2. * cross(q.xyz, cross(q.xyz, r) + q.w * r); v = viewMatrix * vec4(at + r, 1.);
#else
  v = viewMatrix * vec4(at, 1.); v.xyz += r;
#endif
  vZ = -v.z; gl_Position = projectionMatrix * v;
}`;

export const DEPTH_VERTEX = `
void main() {
#ifdef USE_INSTANCING
  gl_Position = projectionMatrix * viewMatrix * instanceMatrix * vec4(position, 1.);
#else
  gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.);
#endif
}`;
export const DEPTH = `void main() { gl_FragColor = vec4(1.); }`;

export const SCREEN = `varying vec2 vT; void main() { vT = position.xy * .5 + .5; gl_Position = vec4(position.xy, 0., 1.); }`;
// 天空画在最远处，只填没被挡住的地方
export const SKY_VERTEX = `varying vec2 vT; void main() { vT = position.xy; gl_Position = vec4(position.xy, 1., 1.); }`;
export const SKY = `
precision highp float; varying vec2 vT; uniform sampler2D uSky; uniform mat4 uInverse;
void main() {
  vec4 p = uInverse * vec4(vT, 1., 1.); vec3 d = normalize(p.xyz / p.w - cameraPosition);
  gl_FragColor = vec4(texture2D(uSky, vec2(.5, 1. - acos(clamp(d.y, -1., 1.)) / 3.14159265)).rgb, 1.);
}`;

// ───── 泛光：先挑出亮的部分，再一层层缩小、模糊，最后叠回来 ─────
const head = 'precision highp float; varying vec2 vT; uniform sampler2D a; uniform vec2 p;';
export const BRIGHT = head + `uniform float uLimit;
void main() {
  vec3 c = vec3(0.); for (int x = -1; x <= 1; x += 2) for (int y = -1; y <= 1; y += 2) c += min(texture2D(a, vT + vec2(x, y) * p * .75).rgb, vec3(400.));
  c *= .25; float b = max(c.r, max(c.g, c.b)), k = uLimit * .5, s = clamp(b - uLimit + k, 0., 2. * k); s = s * s / (4. * k + 1e-4);
  gl_FragColor = vec4(max(c * max(b - uLimit, s) / max(b, 1e-4), 0.), 1.);
}`;
export const BLUR_H = head + `
void main() {
  vec3 c = texture2D(a, vT).rgb * .22702703; vec2 o = vec2(p.x, 0.);
  c += (texture2D(a, vT + o * 2.7692).rgb + texture2D(a, vT - o * 2.7692).rgb) * .31621622;
  c += (texture2D(a, vT + o * 6.4615).rgb + texture2D(a, vT - o * 6.4615).rgb) * .07027027;
  gl_FragColor = vec4(c, 1.);
}`;
export const BLUR_V = head + `
void main() {
  vec3 c = texture2D(a, vT).rgb * .22702703; vec2 o = vec2(0., p.y);
  c += (texture2D(a, vT + o * 1.38461538).rgb + texture2D(a, vT - o * 1.38461538).rgb) * .31621622;
  c += (texture2D(a, vT + o * 3.23076923).rgb + texture2D(a, vT - o * 3.23076923).rgb) * .07027027;
  gl_FragColor = vec4(c, 1.);
}`;
export const MIX = head + `uniform sampler2D b; uniform float uSpread; void main() { gl_FragColor = vec4(mix(texture2D(a, vT).rgb, texture2D(b, vT).rgb, uSpread), 1.); }`;

// ───── 最后一步：泛光、暗角、曝光，再查颜色表（ACES 电影色调 + 对比度 + 饱和度） ─────
export const FINAL = `
precision highp float; precision highp sampler3D; varying vec2 vT; uniform sampler2D a, b; uniform sampler3D uTable; uniform float uBloom, uExposure, uSeed; uniform vec2 uEdge;
void main() {
  vec3 c = texture2D(a, vT).rgb + texture2D(b, vT).rgb * uBloom; vec2 d = abs(vT - .5) * uEdge.x;
  c *= pow(clamp(1. - dot(d, d), 0., 1.), uEdge.y) * uExposure;
  c = .244161 * log2(max(5.555556 * c + .047996, 1e-6)) * .30103 + .386036;
  c = texture(uTable, clamp(c, 0., 1.) * (31. / 32.) + .5 / 32.).rgb;
  float g = fract(sin(dot(gl_FragCoord.xy + uSeed, vec2(12.9898, 78.233))) * 43758.5453); // 一点点噪点，天空不会出现色带
  gl_FragColor = vec4(c + (g - .5) / 255., 1.);
}`;
