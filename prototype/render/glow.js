/* 辉光粒子材质：halo（柔光）+ core（亮核）两遍共用一份几何 */
import * as THREE from '../vendor/three.module.js';

/* ---------------- 6.5 辉光粒子材质 ----------------
 * 两遍绘制共用同一份几何：
 *   halo —— 大而极柔的光晕，只做叠加，不写深度
 *   core —— 小而亮的核，中心提白，参与深度遮挡
 * 这样不需要后处理 bloom，也能得到霓虹点云的效果
 */
const VERT = `
attribute vec3 aColor;
attribute vec3 aPartC;
attribute float aSeed;
uniform float uTime;
uniform float uSize;
uniform float uDpr;
uniform float uDrift;
uniform vec3 uHoverC;
uniform float uHoverPush;
varying vec3 vColor;
void main() {
  vColor = aColor;
  vec3 p = position;
  vec2 hv = aPartC.xz - uHoverC.xz;
  float hd = length(hv);
  p.xz += (hv / max(hd, 0.001)) * (uHoverPush * (1.0 - smoothstep(12.0, 64.0, hd)));
  float t = uTime * 0.85 + aSeed * 6.28318;
  p.x += sin(t) * uDrift;
  p.y += cos(t * 0.87) * uDrift * 0.7;
  p.z += sin(t * 1.27) * uDrift;
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_PointSize = uSize * uDpr;
  gl_Position = projectionMatrix * mv;
}
`;

const FRAG = `
uniform float uOpacity;
uniform float uSoft;
uniform float uHot;
uniform vec3 uTint;
uniform float uTintMix;
varying vec3 vColor;
void main() {
  vec2 d = gl_PointCoord - 0.5;
  float r = length(d) * 2.0;
  if (r > 1.0) discard;
  float a = 1.0 - smoothstep(uSoft, 1.0, r);
  // 浅色展厅平衡色调：保留真实材质色相与暗部细节（不死黑），同时压住纯白避免与亮底融合
  float l = dot(vColor, vec3(0.299, 0.587, 0.114));
  vec3 sat = mix(vec3(l), vColor, 1.28);
  // 把亮度映射到清晰通透的中亮区间（0.24 ~ 0.78），暗部提亮看清细节，亮部与白底保持干净反差
  vec3 balanced = clamp(sat * 0.72 + vec3(0.10), 0.18, 0.78);
  vec3 c = mix(balanced, uTint * (0.48 + 0.45 * clamp(l, 0.0, 1.0)), uTintMix);
  gl_FragColor = vec4(c, a * uOpacity);
}
`;

const FRAG_DARK = `
uniform float uOpacity;
uniform float uSoft;
uniform float uHot;
uniform vec3 uTint;
uniform float uTintMix;
varying vec3 vColor;
void main() {
  vec2 d = gl_PointCoord - 0.5;
  float r = length(d) * 2.0;
  if (r > 1.0) discard;
  float a = 1.0 - smoothstep(uSoft, 1.0, r);
  vec3 c = mix(vColor, uTint, uTintMix);
  c += vec3(uHot) * (1.0 - smoothstep(0.0, 0.55, r));
  gl_FragColor = vec4(c, a * uOpacity);
}
`;

export function makeGlow(opt) {
  const dark = opt.theme === 'dark';
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uSize: { value: opt.size },
      uDpr: { value: Math.min(window.devicePixelRatio || 1, 2) },
      uOpacity: { value: opt.opacity },
      uSoft: { value: opt.soft },
      uHot: { value: opt.hot },
      uTint: { value: new THREE.Color(dark ? '#9ed4ff' : '#5a7496') },
      uTintMix: { value: dark ? 0.1 : 0.12 },
      uDrift: { value: 0.5 },
      uHoverC: { value: new THREE.Vector3() },
      uHoverPush: { value: 0 },
    },
    vertexShader: VERT,
    fragmentShader: dark ? FRAG_DARK : FRAG,
    transparent: true,
    depthTest: true,
    depthWrite: !!opt.depthWrite,
    blending: dark ? THREE.AdditiveBlending : THREE.NormalBlending,
  });
}
