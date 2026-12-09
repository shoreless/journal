// The water, in one place: how it takes light away, what light it gives back, and how it moves.
// The same numbers are used by the fog, the background, the surface, the snow and the lights,
// so nothing fades towards a colour that isn't the colour of the water behind it.
//
// Ideas from mrdoob's Codevember 2026 / 17 "Kelp" (per-channel extinction, a forward-scattering
// phase function, Snell's window, swell-driven orbital motion). The numbers here are for clear
// tropical water, not his kelp forest, and the code is my own.
import * as THREE from 'three';

// Per metre. Red goes within a few metres, blue lasts. Absorption softened a little in the red
// so the reef keeps some warmth at 7 m.
export const ABSORB = [.11, .028, .014];
export const SCATTER = [.012, .02, .024];
export const EXT = ABSORB.map((a, i) => a + SCATTER[i]);
export const KD = EXT.map(c => c * 1.12);                        // how fast the daylight itself fades with depth
export const ALBEDO = SCATTER.map((s, i) => s / EXT[i]);
export const SUN_DIR = new THREE.Vector3(.16, .86, -.48).normalize();   // towards the sun, after refraction; over open water
export const SUN_E = [3.6, 3.55, 3.3];
export const WB = [1.7, 1.06, .9];                             // a fixed dive-camera white balance
export const CRIT = Math.sqrt(1 - 1 / (1.333 * 1.333));          // edge of Snell's window, as a cosine

const v3 = a => `vec3(${a.map(x => x.toFixed(4)).join(', ')})`;
export const WATER_GLSL = `
#ifndef WATER_GLSL
#define WATER_GLSL
const vec3 EXT = ${v3(EXT)};
const vec3 KD = ${v3(KD)};
const vec3 ALBEDO = ${v3(ALBEDO)};
const vec3 SUN_DIR = ${v3(SUN_DIR.toArray())};
const vec3 SUN_E = ${v3(SUN_E)};
const vec3 WB = ${v3(WB)};
float hgPhase(float mu, float g) { return (1.0 - g*g) / (12.566 * pow(1.0 + g*g - 2.0*g*mu, 1.5)); }
// The light the water itself sends towards the eye from direction d, at a given depth.
vec3 waterRadiance(vec3 d, float depth) {
  vec3 light = SUN_E * exp(-KD * max(depth, 0.0));
  float mu = dot(d, SUN_DIR);
  float phase = .65 * hgPhase(mu, .86) + .35 * hgPhase(mu, .45);
  float vert = d.y > 0.0 ? mix(1.0, 1.7, d.y) : mix(1.0, .14, pow(-d.y, .6));
  return light * ALBEDO * (.2 * vert + phase * .55 * max(vert, .3));
}
vec3 sunAt(float y) { return SUN_E * exp(-EXT * max(-y, 0.0) / SUN_DIR.y); }
// white balance, and a little more saturation, as a dive camera would
vec3 grade(vec3 c) { c *= WB; float l = dot(c, vec3(.2126, .7152, .0722)); return max(mix(vec3(l), c, 1.22), 0.0); }
#endif
`;

// The same in JS, for the lights.
const hg = (mu, g) => (1 - g * g) / (12.566 * Math.pow(1 + g * g - 2 * g * mu, 1.5));
export function waterRadiance(dx, dy, dz, depth, out) {
  const mu = dx * SUN_DIR.x + dy * SUN_DIR.y + dz * SUN_DIR.z;
  const phase = .65 * hg(mu, .86) + .35 * hg(mu, .45);
  const vert = dy > 0 ? 1 + .7 * dy : 1 - .86 * Math.pow(-dy, .6);
  const k = .2 * vert + phase * .55 * Math.max(vert, .3);
  return out.setRGB(...[0, 1, 2].map(i => SUN_E[i] * Math.exp(-KD[i] * Math.max(depth, 0)) * ALBEDO[i] * k), THREE.LinearSRGBColorSpace);
}
export function sunAt(depth, out) {
  return out.setRGB(...[0, 1, 2].map(i => SUN_E[i] * Math.exp(-EXT[i] * Math.max(depth, 0) / SUN_DIR.y)), THREE.LinearSRGBColorSpace);
}

// ---- the swell ----
// Two long swells passing overhead. Under a wave the water moves in circles that shrink with
// depth as exp(-k·depth): a surge on the reef, nothing at all by 40 m.
export const SWELLS = [
  { x: .94, z: .34, k: .105, w: .80, a: 1.5, p: .4 },
  { x: -.4, z: .92, k: .17, w: 1.04, a: .6, p: 1.9 }
];
export function orbital(x, y, z, t, out) {
  out.set(0, 0, 0);
  for (const s of SWELLS) {
    const ph = s.w * t - s.k * (x * s.x + z * s.z) + s.p, a = s.a * Math.exp(-s.k * Math.max(-y, 0));
    out.x += s.x * a * Math.sin(ph); out.z += s.z * a * Math.sin(ph); out.y += .3 * a * Math.cos(ph);
  }
  return out;
}
export const SWELL_GLSL = `
vec3 orbital(vec3 p, float t) {
  vec3 o = vec3(0.0);
  ${SWELLS.map(s => `{ float ph = ${s.w.toFixed(3)} * t - ${s.k.toFixed(3)} * (p.x * ${s.x.toFixed(3)} + p.z * ${s.z.toFixed(3)}) + ${s.p.toFixed(3)};
    float a = ${s.a.toFixed(3)} * exp(-${s.k.toFixed(3)} * max(-p.y, 0.0));
    o += vec3(${s.x.toFixed(3)} * sin(ph), .3 * cos(ph), ${s.z.toFixed(3)} * sin(ph)) * a; }`).join('\n  ')}
  return o;
}`;

// ---- the fog, rewritten for water ----
// Each channel fades on its own (exp(-EXT·distance)) towards the water's own light in that
// direction. Tone mapping and colour conversion move after it, so the mixing happens in linear light.
export function installWaterFog() {
  const C = THREE.ShaderChunk, TM = C.tonemapping_fragment, CS = C.colorspace_fragment;
  C.tonemapping_fragment = `#ifndef USE_FOG\n${TM}\n#endif`;
  C.colorspace_fragment = `#ifndef USE_FOG\n${CS}\n#endif`;
  C.fog_pars_vertex = '#ifdef USE_FOG\nvarying vec3 vFogDir;\n#endif';
  C.fog_vertex = '#ifdef USE_FOG\nvFogDir = transpose(mat3(viewMatrix)) * mvPosition.xyz;\n#endif';
  C.fog_pars_fragment = `#ifdef USE_FOG\nuniform vec3 fogColor; uniform float fogDensity; varying vec3 vFogDir;\n${WATER_GLSL}\n#endif`;
  // fogDensity carries a brightness for the whole water (it dims when something passes overhead).
  C.fog_fragment = `#ifdef USE_FOG
    { float dist = length(vFogDir); vec3 T = exp(-EXT * dist);
      vec3 inscatter = waterRadiance(vFogDir / max(dist, 1e-4), -cameraPosition.y) * fogDensity;
      gl_FragColor.rgb = grade(gl_FragColor.rgb * T + inscatter * (1.0 - T)); }
    ${TM}
    ${CS}
  #endif`;
}
