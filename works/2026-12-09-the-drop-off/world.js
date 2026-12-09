// The place: a reef shelf, the wall that drops off it, and what is at the bottom of the wall.
import * as THREE from 'three';
import { WATER_GLSL, SWELL_GLSL, CRIT } from './water.js';

export const LIP = -15.5;        // where the reef rolls over into the wall
export const FLOOR = -340;       // the bottom
export const P = -333;           // top of the temple platform
export const DOOR = new THREE.Vector3(0, -327, -7.5);

// ---------- noise ----------
function hash2(x, y) {
  let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
export function noise2(x, y) {
  const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const a = hash2(xi, yi), b = hash2(xi + 1, yi), c = hash2(xi, yi + 1), d = hash2(xi + 1, yi + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
export function fbm(x, y, o = 4) {
  let s = 0, a = .5, f = 1, n = 0;
  for (let i = 0; i < o; i++) { s += a * noise2(x * f + i * 17.3, y * f - i * 9.1); n += a; a *= .5; f *= 2.03; }
  return s / n;
}
export const smoothstep = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
export const mix = (a, b, t) => a + (b - a) * t;
export const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
let seed = 7;
export const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const R = (a, b) => a + (b - a) * rnd();

// ---------- the shapes of the ground ----------
export function reefY(x, z) {
  const h = -10.5 + (fbm(x * .04, z * .04, 4) - .5) * 4 + (fbm(x * .21 + 3, z * .21, 2) - .5) * .9;
  const e = smoothstep(9, -2.5, z);
  return mix(h, -19, e * e * e * .9 + e * .1);
}
// z of the wall's face at (x, y). The ocean is at z less than this.
export function wallZ(x, y) {
  let d = (fbm(x * .025, y * .022, 4) - .5) * 16 + (fbm(x * .11 + 40, y * .09, 3) - .5) * 4.5;
  const L = Math.sin(y * .045 + fbm(x * .02, 3.3, 2) * 4);
  d -= Math.max(0, L - .85) * 14;                                  // shelves
  d = mix(-1.2, d, smoothstep(LIP - 3.3, LIP - 20, y));            // tucks in under the reef's lip
  const m = smoothstep(-170, -260, y);                             // lower down, it has been laid, not grown
  const row = Math.floor(y / 3.2), off = (row & 1) ? 2.7 : 0, col = Math.floor((x + off) / 5.4);
  d = mix(d, d * .25 + (hash2(col, row) - .5) * .9, m);
  const f = (1 - smoothstep(26, 40, Math.abs(x))) * smoothstep(-280, -300, y);
  return mix(d, 0, f);                                             // dressed flat behind the temple
}
export const floorY = (x, z) => FLOOR + (fbm(x * .03 + 9, z * .03, 3) - .5) * 1.6;

// ---------- shared shader bits ----------
export const shared = { uTime: { value: 0 } };
const GLSL_NOISE = `
varying vec3 vWP;
uniform float uTime;
float h3(vec3 p){ p = fract(p*0.3183099+.1); p *= 17.0; return fract(p.x*p.y*p.z*(p.x+p.y+p.z)); }
float vn3(vec3 x){ vec3 i=floor(x), f=fract(x); f=f*f*(3.0-2.0*f);
  return mix(mix(mix(h3(i),h3(i+vec3(1,0,0)),f.x),mix(h3(i+vec3(0,1,0)),h3(i+vec3(1,1,0)),f.x),f.y),
             mix(mix(h3(i+vec3(0,0,1)),h3(i+vec3(1,0,1)),f.x),mix(h3(i+vec3(0,1,1)),h3(i+vec3(1,1,1)),f.x),f.y),f.z); }
float caus(vec2 p, float t){
  p = p*.32;
  vec2 i = p; float c = 1.0; float inten = .006;
  for (int n = 0; n < 4; n++) {
    float tt = t * (1.0 - (3.5 / float(n+1)));
    i = p + vec2(cos(tt - i.x) + sin(tt + i.y), sin(tt - i.y) + cos(tt + i.x));
    c += 1.0/length(vec2(p.x / (sin(i.x+tt)/inten), p.y / (cos(i.y+tt)/inten)));
  }
  c /= 4.0; c = 1.17 - pow(c, 1.4);
  return clamp(pow(abs(c), 8.0), 0.0, 1.0);
}`;
// Adds caustics from the surface, a grain so big smooth faces read as rock, and (deep) the joints of laid stone.
export function patch(mat, { caustics = true, grain = .35, masonry = false, sway = 0, bump = .45 } = {}) {
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = shared.uTime;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWP;\nuniform float uTime;\n' + SWELL_GLSL)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        ${sway ? `{ vec3 ip = vec3(0.0);
          #ifdef USE_INSTANCING
            ip = instanceMatrix[3].xyz;
          #endif
          // bent by the same swell that moves the water: on the reef, a lot; down the wall, nothing
          float k = clamp(position.y / 2.6, 0.0, 1.0);
          vec3 o = orbital((modelMatrix * vec4(ip, 1.0)).xyz, uTime) - orbital((modelMatrix * vec4(ip, 1.0)).xyz, uTime - .8);
          transformed.xz += o.xz * k * k * ${(sway * 8).toFixed(3)};
          transformed.x += sin(uTime*.7 + ip.x*.3 + ip.z*.2) * k * .015; }` : ''}`)
      .replace('#include <worldpos_vertex>', `#include <worldpos_vertex>
        { vec4 w4 = vec4(transformed, 1.0);
          #ifdef USE_INSTANCING
            w4 = instanceMatrix * w4;
          #endif
          vWP = (modelMatrix * w4).xyz; }`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\n' + GLSL_NOISE + WATER_GLSL)
      .replace('#include <color_fragment>', `#include <color_fragment>
        ${grain ? `diffuseColor.rgb *= ${(1 - grain).toFixed(3)} + ${(grain * 2).toFixed(3)} * (vn3(vWP*1.9)*.6 + vn3(vWP*7.3)*.4);` : ''}
        ${masonry ? `{ float mm = smoothstep(-165.0, -255.0, vWP.y);
          float row = floor(vWP.y/3.2); float off = mod(row, 2.0) * 2.7;
          vec2 bu = vec2(fract((vWP.x+off)/5.4), fract(vWP.y/3.2));
          float g = min(min(bu.x, 1.0-bu.x)*5.4, min(bu.y, 1.0-bu.y)*3.2);
          diffuseColor.rgb *= 1.0 - (1.0 - smoothstep(.06, .2, g)) * .7 * mm; }` : ''}`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        ${bump ? `{ vec3 q = vWP * 2.3; vec3 q2 = vWP * 6.1;
          vec3 pn = vec3(vn3(q) - .5, vn3(q + 7.1) - .5, vn3(q + 13.7) - .5) + .5 * vec3(vn3(q2) - .5, vn3(q2 + 3.3) - .5, vn3(q2 + 9.9) - .5);
          normal = normalize(normal + pn * ${bump.toFixed(2)} * 2.0); }` : ''}`)
      .replace('#include <opaque_fragment>', `
        ${caustics ? `{ vec3 fn = normalize(cross(dFdx(vWP), dFdy(vWP)));
          float up = .35 + .65 * max(fn.y, 0.0);
          outgoingLight += diffuseColor.rgb * caus(vWP.xz + vWP.y*.15, uTime*.55) * .55 * up * sunAt(vWP.y) * exp(min(vWP.y, 0.0) / 22.0); }` : ''}
        #include <opaque_fragment>`);
  };
  return mat;
}

function colorize(geo, fn) {
  const p = geo.attributes.position, n = geo.attributes.normal, c = new Float32Array(p.count * 3), col = new THREE.Color();
  for (let i = 0; i < p.count; i++) {
    fn(col, p.getX(i), p.getY(i), p.getZ(i), n ? n.getY(i) : 0);
    c[i * 3] = col.r; c[i * 3 + 1] = col.g; c[i * 3 + 2] = col.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(c, 3));
}
const tmp = new THREE.Color();
const C = (hex) => new THREE.Color(hex);

// ---------- canvases ----------
function fanTexture() {
  const cv = document.createElement('canvas'); cv.width = cv.height = 256;
  const g = cv.getContext('2d'); g.strokeStyle = '#fff'; g.lineCap = 'round';
  const branch = (x, y, a, len, w, depth) => {
    const x2 = x + Math.sin(a) * len, y2 = y - Math.cos(a) * len;
    g.lineWidth = w; g.beginPath(); g.moveTo(x, y); g.lineTo(x2, y2); g.stroke();
    if (depth > 0) for (let k = 0; k < 2; k++) branch(x2, y2, a + (k ? 1 : -1) * R(.2, .5), len * R(.68, .85), w * .72, depth - 1);
  };
  branch(128, 256, 0, 52, 7, 7);
  g.lineWidth = 1.1; g.globalAlpha = .9;             // the lace between the branches
  for (let i = 0; i < 140; i++) {
    const r = R(30, 230), a1 = R(-1.2, 1.2), a2 = a1 + R(.05, .25);
    g.beginPath(); g.arc(128, 256, r, -Math.PI / 2 + a1, -Math.PI / 2 + a2); g.stroke();
  }
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; return t;
}
function friezeTexture() {
  // A band of figures in relief, walking one way, all the same height. Grey = height.
  const cv = document.createElement('canvas'); cv.width = 2048; cv.height = 128;
  const g = cv.getContext('2d'); g.fillStyle = '#555'; g.fillRect(0, 0, 2048, 128);
  g.fillStyle = '#9a9a9a'; g.fillRect(0, 0, 2048, 10); g.fillRect(0, 118, 2048, 10);
  for (let i = 0; i < 38; i++) {
    const x = 30 + i * 53.5 + R(-3, 3);
    g.fillStyle = '#b8b8b8';
    g.beginPath(); g.arc(x + 4, 30, 8.5, 0, 7); g.fill();                      // head
    g.beginPath(); g.moveTo(x - 3, 40); g.lineTo(x + 11, 40); g.lineTo(x + 17, 112); g.lineTo(x - 11, 112); g.closePath(); g.fill(); // robe
    g.strokeStyle = '#b0b0b0'; g.lineWidth = 4;
    g.beginPath(); g.moveTo(x + 8, 50); g.lineTo(x + 24, 46 + R(-6, 6)); g.stroke();   // an arm, reaching to the next
    g.fillStyle = '#c4c4c4'; g.beginPath(); g.arc(x + 4, 22, 9, Math.PI, 0); g.fill(); // wreath
    g.strokeStyle = '#6a6a6a'; g.lineWidth = 1.5;
    for (let k = 0; k < 4; k++) { g.beginPath(); g.moveTo(x - 4 + k * 4, 44); g.lineTo(x - 8 + k * 7, 110); g.stroke(); } // folds
  }
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; return t;
}
export function radialTexture(stops) {
  const cv = document.createElement('canvas'); cv.width = cv.height = 128;
  const g = cv.getContext('2d'), gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  for (const [o, c] of stops) gr.addColorStop(o, c);
  g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(cv);
}

// ---------- build ----------
export function buildWorld(scene) {
  const out = {};
  const rockMat = patch(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .95 }), { masonry: true, grain: .4, bump: .35 });

  // the reef shelf
  {
    const geo = new THREE.PlaneGeometry(320, 104, 200, 66); geo.rotateX(-Math.PI / 2); geo.translate(0, 0, 50);
    const p = geo.attributes.position;
    for (let i = 0; i < p.count; i++) p.setY(i, reefY(p.getX(i), p.getZ(i)));
    geo.computeVertexNormals();
    colorize(geo, (c, x, y, z) => {
      const s = fbm(x * .08 + 5, z * .08, 3);
      c.set(0xc9bb94).lerp(tmp.set(0x6f6a52), smoothstep(.42, .62, s)).lerp(tmp.set(0x7c6f5a), smoothstep(4, -2, z) * .7);
      c.multiplyScalar(.8 + noise2(x * .7, z * .7) * .4);
    });
    const m = new THREE.Mesh(geo, patch(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1 }), { grain: .3, bump: .25 }));
    scene.add(m);
  }

  // the wall
  {
    const top = LIP - 3.3, bot = FLOOR - 6, h = top - bot;
    const geo = new THREE.PlaneGeometry(320, h, 220, 290); geo.rotateY(Math.PI); geo.translate(0, (top + bot) / 2, 0);
    const p = geo.attributes.position;
    for (let i = 0; i < p.count; i++) p.setZ(i, wallZ(p.getX(i), p.getY(i)));
    geo.computeVertexNormals();
    colorize(geo, (c, x, y) => {
      const s = fbm(x * .05, y * .05, 3), m = smoothstep(-165, -255, y);
      c.set(0x5f584c).lerp(tmp.set(0x3c4a3e), smoothstep(.45, .65, s) * smoothstep(-120, -30, y));
      c.lerp(tmp.set(0x8b8576), m * .75);                                      // pale laid stone
      c.multiplyScalar(.75 + noise2(x * 1.3 + 4, y * 1.3) * .5);
    });
    out.wall = new THREE.Mesh(geo, rockMat); scene.add(out.wall);
  }

  // the bottom, a long way down
  {
    const geo = new THREE.PlaneGeometry(420, 260, 140, 86); geo.rotateX(-Math.PI / 2); geo.translate(0, 0, -125);
    const p = geo.attributes.position;
    for (let i = 0; i < p.count; i++) p.setY(i, floorY(p.getX(i), p.getZ(i)));
    geo.computeVertexNormals();
    colorize(geo, (c, x, y, z) => { c.set(0x5d5a51).multiplyScalar(.7 + fbm(x * .1, z * .1, 3) * .6); });
    scene.add(new THREE.Mesh(geo, patch(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1 }), { caustics: false, grain: .25, bump: .1 })));
  }

  buildCoral(scene);
  buildRope(scene, out);
  buildTemple(scene, out);
  buildRuins(scene);
  buildSurface(scene, out);
  return out;
}

function buildCoral(scene) {
  const dummy = new THREE.Object3D();
  const place = (mesh, i, x, y, z, sx, sy, sz, rx = 0, ry = 0, rz = 0, color) => {
    dummy.position.set(x, y, z); dummy.rotation.set(rx, ry, rz); dummy.scale.set(sx, sy, sz); dummy.updateMatrix();
    mesh.setMatrixAt(i, dummy.matrix); if (color) mesh.setColorAt(i, color);
  };
  const onReef = () => { const x = R(-90, 90), z = R(1, 98); return [x, reefY(x, z), z]; };
  const coralMat = ({ sway = 0, bump = .35, ...o } = {}) => patch(new THREE.MeshStandardMaterial({ roughness: .85, ...o }), { grain: .4, sway, bump: sway ? 0 : bump });

  // boulder and brain corals
  {
    const g = new THREE.SphereGeometry(1, 18, 12), p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i), k = 1 + (noise2(x * 3 + 1, z * 3 + y * 2) - .5) * .25;
      p.setXYZ(i, x * k, Math.max(y, -.3) * k, z * k);
    }
    g.computeVertexNormals();
    const pal = [0xc9a24a, 0xb07c4b, 0xd8b7a0, 0x8d8a4a, 0x9a7a90, 0xa3b07a].map(C);
    const n = 260, m = new THREE.InstancedMesh(g, coralMat(), n);
    for (let i = 0; i < n; i++) {
      const [x, y, z] = onReef(), s = R(.5, 2.6);
      place(m, i, x, y - .1, z, s * R(.9, 1.4), s * R(.5, 1.1), s * R(.9, 1.4), 0, R(0, 6), 0, pal[i % pal.length].clone().multiplyScalar(R(.75, 1.15)));
    }
    scene.add(m);
  }
  // staghorn thickets
  {
    const g = new THREE.ConeGeometry(.11, 1.7, 6); g.translate(0, .85, 0);
    const pal = [0xc8a878, 0xb59bc4, 0xd0b48c].map(C);
    const n = 1300, m = new THREE.InstancedMesh(g, coralMat(), n);
    let i = 0;
    while (i < n) {
      const [cx, cy, cz] = onReef(), col = pal[Math.floor(rnd() * 3)], k = Math.floor(R(14, 34));
      for (let j = 0; j < k && i < n; j++, i++) {
        const a = R(0, 6.28), r = R(0, 1.6);
        place(m, i, cx + Math.cos(a) * r, cy - .1, cz + Math.sin(a) * r, 1, R(.6, 1.5), 1, R(-.7, .7), 0, R(-.7, .7), col.clone().multiplyScalar(R(.8, 1.1)));
      }
    }
    scene.add(m);
  }
  // table corals
  {
    const top = new THREE.CylinderGeometry(1, .8, .22, 20); top.translate(0, 1, 0);
    const stalk = new THREE.CylinderGeometry(.12, .2, 1, 6); stalk.translate(0, .5, 0);
    const n = 40, mt = new THREE.InstancedMesh(top, coralMat(), n), ms = new THREE.InstancedMesh(stalk, coralMat(), n);
    for (let i = 0; i < n; i++) {
      const [x, y, z] = onReef(), s = R(1, 2.4), c = C(0xa89a6a).multiplyScalar(R(.8, 1.2)), tilt = R(-.15, .15);
      place(mt, i, x, y, z, s, R(.8, 1.3), s, tilt, 0, tilt, c); place(ms, i, x, y, z, 1, R(.8, 1.3), 1, tilt, 0, tilt, c);
    }
    scene.add(mt, ms);
  }
  // tube sponges, on the reef and on the upper wall
  {
    const g = new THREE.CylinderGeometry(.32, .26, 1.6, 10, 1, true); g.translate(0, .8, 0);
    const pal = [0xc4643a, 0x8a5aa0, 0xd59a3a, 0x6c7fa8].map(C);
    const n = 320, m = new THREE.InstancedMesh(g, coralMat({ side: THREE.DoubleSide }), n);
    for (let i = 0; i < n; i++) {
      const c = pal[i % 4].clone().multiplyScalar(R(.7, 1.1));
      if (i < 200) { const [x, y, z] = onReef(); place(m, i, x, y - .1, z, 1, R(.6, 1.6), 1, R(-.3, .3), 0, R(-.3, .3), c); }
      else { const x = R(-80, 80), y = R(LIP - 4, -110), z = wallZ(x, y); place(m, i, x, y, z + .2, R(.8, 1.3), R(.6, 1.4), R(.8, 1.3), -1.0, 0, R(-.4, .4), c); }
    }
    scene.add(m);
  }
  // sea fans, on the reef, and standing out from the wall into the current
  {
    const g = new THREE.PlaneGeometry(2.6, 2.6); g.translate(0, 1.3, 0);
    const mat = coralMat({ map: fanTexture(), alphaTest: .45, side: THREE.DoubleSide, sway: .06 });
    const pal = [0x8e3b8a, 0xb4442e, 0xd2843a, 0x6f2f6a].map(C);
    const n = 420, m = new THREE.InstancedMesh(g, mat, n);
    for (let i = 0; i < n; i++) {
      const c = pal[i % 4].clone().multiplyScalar(R(.7, 1.1)), s = R(.6, 1.8);
      if (i < 140) { const [x, y, z] = onReef(); place(m, i, x, y - .1, z, s, s, s, 0, R(0, 6), 0, c); }
      else {
        const x = R(-90, 90), y = i < 360 ? R(LIP - 2, -75) : R(-75, -190), z = wallZ(x, y);
        place(m, i, x, y, z + .3, s * 1.3, s * 1.3, s * 1.3, -R(.9, 1.3), R(-.5, .5) + Math.PI / 2, 0, y < -75 ? C(0x9a9488) : c);
      }
    }
    scene.add(m);
  }
  // long whips standing off the wall, further down than anything else grows
  {
    const g = new THREE.ConeGeometry(.05, 4, 4); g.translate(0, 2, 0);
    const n = 160, m = new THREE.InstancedMesh(g, coralMat({ sway: .05 }), n);
    for (let i = 0; i < n; i++) {
      const x = R(-90, 90), y = R(-60, -230), z = wallZ(x, y);
      place(m, i, x, y, z + .3, 1, R(.6, 1.8), 1, -R(.8, 1.4), 0, R(-.6, .6), C(0xd8d2c0).multiplyScalar(R(.6, 1)));
    }
    scene.add(m);
  }
  // loose rubble on the reef
  {
    const g = new THREE.DodecahedronGeometry(1, 0);
    const n = 90, m = new THREE.InstancedMesh(g, coralMat({ flatShading: true }), n);
    for (let i = 0; i < n; i++) { const [x, y, z] = onReef(), s = R(.3, 1.2); place(m, i, x, y, z, s, s * .6, s, R(0, 3), R(0, 3), 0, C(0x8a8170)); }
    scene.add(m);
  }
}

// Someone tied a line off at the lip and let it down. It stops partway.
export const ROPE_X = 5, ROPE_END = -186;
function buildRope(scene, out) {
  const pts = [new THREE.Vector3(ROPE_X - .4, reefY(ROPE_X - .4, 1.4) + .25, 1.4), new THREE.Vector3(ROPE_X, LIP - .6, -1.6)];
  for (let y = LIP - 6; y >= ROPE_END; y -= 6) {
    const x = ROPE_X + Math.sin(y * .05) * 1.4;
    let z = Infinity; for (let k = -3; k <= 3; k++) z = Math.min(z, wallZ(x, y + k));
    pts.push(new THREE.Vector3(x, y, z - 2.6 + Math.sin(y * .13) * .4));
  }
  const curve = new THREE.CatmullRomCurve3(pts);
  out.ropeCurve = curve;
  const mat = new THREE.MeshStandardMaterial({ color: 0xd8c69a, roughness: .9 });
  scene.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 700, .055, 5), mat));
  // the stake and the knot
  const stake = new THREE.Mesh(new THREE.CylinderGeometry(.06, .04, .9, 6), new THREE.MeshStandardMaterial({ color: 0x6d6a66, metalness: .6, roughness: .5 }));
  stake.position.copy(pts[0]).add(new THREE.Vector3(0, .1, 0)); scene.add(stake);
  const knot = new THREE.Mesh(new THREE.TorusGeometry(.1, .045, 6, 12), mat); knot.position.copy(pts[0]); knot.rotation.x = Math.PI / 2; scene.add(knot);
  // the end, pulled apart rather than cut
  const end = pts[pts.length - 1];
  for (let i = 0; i < 7; i++) {
    const a = i / 7 * 6.28, c = new THREE.CatmullRomCurve3([end.clone(), end.clone().add(new THREE.Vector3(Math.cos(a) * .12, -.5, Math.sin(a) * .12)),
      end.clone().add(new THREE.Vector3(Math.cos(a) * R(.3, .6), -R(.9, 1.6), Math.sin(a) * R(.3, .6)))]);
    scene.add(new THREE.Mesh(new THREE.TubeGeometry(c, 8, .016, 3), mat));
  }
  out.ropeEnd = end;
}

function buildTemple(scene, out) {
  const stoneMat = patch(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .92 }), { caustics: false, grain: .22, bump: .1 });
  const silt = (geo, base = 0x8f8b7e) => colorize(geo, (c, x, y, z, ny) => {
    c.set(base).lerp(tmp.set(0x6b665a), noise2(x * .6 + z * .3, y * .6) * .5).lerp(tmp.set(0xa9a395), smoothstep(.5, .9, ny) * .7);
  });
  const add = (geo, x, y, z, base) => { silt(geo, base); const m = new THREE.Mesh(geo, stoneMat); m.position.set(x, y, z); scene.add(m); return m; };
  const box = (x0, x1, y0, y1, z0, z1, base) => add(new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0, Math.ceil((x1 - x0) / 2), Math.ceil((y1 - y0) / 2), Math.ceil((z1 - z0) / 2)), (x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2, base);

  // steps up out of the silt, and the platform
  for (let i = 0; i < 7; i++) box(-18.5 - i * .4, 18.5 + i * .4, FLOOR - 2, FLOOR + i + 1, -31 + i * 13 / 7, -18);
  box(-19, 19, FLOOR - 2, P, -18, .5);

  // columns, one of them broken and lying down the steps
  const colGeo = (h, broken) => {
    const g = new THREE.CylinderGeometry(1.25, 1.45, h, 40, Math.ceil(h / 2)), p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), z = p.getZ(i), y = p.getY(i), a = Math.atan2(z, x), r = Math.hypot(x, z);
      if (r < .01) continue;
      const k = 1 - .05 * (.5 + .5 * Math.cos(a * 20));
      let yy = y; if (broken && y > h / 2 - .01) yy = y - R(0, 1.6);
      p.setXYZ(i, x * k, yy, z * k);
    }
    g.computeVertexNormals(); return g;
  };
  out.columns = [];
  for (const x of [-16, -9.6, -3.2, 3.2, 9.6, 16]) {
    const broken = x === 9.6, h = broken ? 8.5 : 19;
    box(x - 1.7, x + 1.7, P, P + .9, -16.7, -13.3);
    add(colGeo(h, broken), x, P + .9 + h / 2, -15);
    if (!broken) box(x - 1.8, x + 1.8, P + 19.9, P + 20.9, -16.8, -13.2);
    out.columns.push({ x, z: -15, top: P + .9 + h });
  }
  const fallen = add(colGeo(9.5, true), 13, FLOOR + 3.3, -25.5); fallen.rotation.set(.12, .5, Math.PI / 2 - .25);

  // the beam over the columns, its frieze, and the pediment
  box(-19, 19, P + 20.9, P + 24, -18, -7);
  const fr = friezeTexture();
  const frieze = new THREE.Mesh(new THREE.PlaneGeometry(37, 2.3), new THREE.MeshStandardMaterial({ map: fr, bumpMap: fr, bumpScale: 6, roughness: .9, color: 0xb0aa9a }));
  frieze.position.set(0, P + 22.45, -18.03); frieze.rotation.y = Math.PI; scene.add(frieze);
  const tri = new THREE.Shape(); tri.moveTo(-19.5, 0); tri.lineTo(19.5, 0); tri.lineTo(0, 6.5); tri.closePath();
  const ped = new THREE.ExtrudeGeometry(tri, { depth: 11.5, bevelEnabled: false }); ped.computeVertexNormals();
  add(ped, 0, P + 24, -18.25);

  // the front wall of the house, and its door
  box(-15, -3, P, P + 20.9, -9, -7); box(3, 15, P, P + 20.9, -9, -7); box(-3, 3, P + 12, P + 20.9, -9, -7);
  box(-3.9, -3, P, P + 12.9, -9.5, -8.6, 0xa29d8e); box(3, 3.9, P, P + 12.9, -9.5, -8.6, 0xa29d8e); box(-3.9, 3.9, P + 12, P + 12.9, -9.5, -8.6, 0xa29d8e);
  const recess = new THREE.BoxGeometry(6, 12, 7); silt(recess, 0x54504a);
  const rm = new THREE.Mesh(recess, patch(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .95, side: THREE.BackSide }), { caustics: false }));
  rm.position.set(0, P + 6, -3.5); scene.add(rm);

  // the light inside. Now and then something passes in front of it.
  out.glow = new THREE.ShaderMaterial({
    uniforms: { uTime: shared.uTime, uPass: { value: -9 }, uOn: { value: 1 } },
    vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }`,
    fragmentShader: `varying vec2 vUv; uniform float uTime, uPass, uOn;
      void main(){
        vec2 q = vUv - vec2(.5, .38);
        float core = exp(-dot(q*vec2(2.4, 1.1), q*vec2(2.4, 1.1)) * 9.0);
        float shimmer = .85 + .15 * sin(uTime*1.7 + vUv.y*9.0) * sin(uTime*.6 + vUv.x*5.0);
        float shade = 1.0 - .85 * smoothstep(.16, .02, abs(vUv.x - uPass)) * smoothstep(.95, .55, vUv.y);
        vec3 c = vec3(.78, .95, .80) * (.35 + core * 2.6) * shimmer * shade * uOn;
        gl_FragColor = vec4(c, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`
  });
  const gp = new THREE.Mesh(new THREE.PlaneGeometry(6, 12), out.glow); gp.rotation.y = Math.PI; gp.position.set(0, P + 6, -.6); scene.add(gp);

  // a halo round the door, so it can be seen from a long way up
  out.halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: radialTexture([[0, 'rgba(255,255,255,1)'], [.2, 'rgba(255,255,255,.35)'], [.5, 'rgba(255,255,255,.08)'], [1, 'rgba(255,255,255,0)']]),
    color: 0xbfe8c8, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, fog: false }));
  out.halo.position.set(0, P + 6, -9.5); out.halo.scale.setScalar(34); scene.add(out.halo);

  // windows and doors cut into the cliff on either side: the temple is only the part you can see
  const dark = new THREE.MeshBasicMaterial({ color: 0x000000 });
  for (let i = 0; i < 56; i++) {
    const side = i % 2 ? 1 : -1, x = side * R(30, 120), y = R(-334, -262), w = R(1.2, 2.6), h = w * R(1.4, 2.4);
    const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, 3), dark); b.position.set(x, y, wallZ(x, y) - .6); scene.add(b);
  }
}

function buildRuins(scene) {
  const mat = patch(new THREE.MeshStandardMaterial({ roughness: .95 }), { caustics: false, grain: .3, bump: .15 });
  const dummy = new THREE.Object3D(), n = 420, m = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), mat, n);
  let i = 0;
  for (let k = 0; k < 13 && i < n; k++) {
    const z = -44 - k * 14 + R(-2, 2);
    for (let x = -120; x < 120 && i < n; x += R(9, 15)) {
      if (Math.abs(x) < 16 || rnd() < .22) continue;
      const w = R(4, 10), d = R(4, 9), fallen = rnd() < .35, h = fallen ? R(.8, 2.5) : R(3, 15) * (1 - k / 18);
      dummy.position.set(x, floorY(x, z) + h / 2 - .4, z); dummy.rotation.set(R(-.06, .06), R(-.1, .1), R(-.06, .06));
      dummy.scale.set(w, h, d); dummy.updateMatrix(); m.setMatrixAt(i, dummy.matrix);
      m.setColorAt(i, C(0x7d796e).multiplyScalar(R(.6, 1.1))); i++;
    }
  }
  // the processional way: pairs of stubs leading out from the steps
  for (let k = 0; k < 14 && i < n; k++) for (const s of [-1, 1]) {
    const x = s * 11, z = -36 - k * 9, h = rnd() < .3 ? R(5, 9) : R(.8, 3);
    dummy.position.set(x, floorY(x, z) + h / 2 - .3, z); dummy.rotation.set(0, R(0, 1), 0); dummy.scale.set(1.8, h, 1.8);
    dummy.updateMatrix(); m.setMatrixAt(i, dummy.matrix); m.setColorAt(i, C(0x8c887c).multiplyScalar(R(.7, 1))); i++;
  }
  m.count = i; scene.add(m);
}

function buildSurface(scene, out) {
  // The underside of the sea. The sky is squeezed into a bright circle overhead (Snell's window);
  // outside it the surface is a mirror and shows the water below. Ripples break up the edge.
  out.surface = new THREE.ShaderMaterial({
    uniforms: { uTime: shared.uTime, uShade: { value: 1 } }, depthWrite: false, fog: false,
    vertexShader: `varying vec3 vP; void main(){ vP = (modelMatrix*vec4(position,1.)).xyz; gl_Position = projectionMatrix*viewMatrix*vec4(vP,1.); }`,
    fragmentShader: `varying vec3 vP; uniform float uTime, uShade;
      ${WATER_GLSL}
      void main(){
        vec3 toP = vP - cameraPosition; float dist = length(toP); vec3 d = toP / dist;
        vec2 g = vec2(0.0);
        ${[[.9, .3, 1.9, 1.4], [-.4, .9, 2.7, 1.9], [.6, -.8, 4.1, 2.6], [-.95, -.2, 6.3, 3.4], [.2, .98, 9.5, 4.3]].map(([x, z, k, sp]) => {
          const n = Math.hypot(x, z); return `{ vec2 dir = vec2(${(x / n).toFixed(3)}, ${(z / n).toFixed(3)}); g += dir * cos(dot(vP.xz, dir) * ${k.toFixed(2)} - uTime * ${sp.toFixed(2)}) * ${(.12 / Math.sqrt(k)).toFixed(3)}; }`; }).join('\n        ')}
        g *= 1.0 / (1.0 + dist * .04);
        vec3 n = normalize(vec3(-g.x, -1.0, -g.y));          // facing down, into the water
        float ci = clamp(dot(d, -n), 0.0, 1.0);
        float window = smoothstep(${(CRIT - .025).toFixed(4)}, ${(CRIT + .02).toFixed(4)}, ci);
        vec3 air = refract(d, n, 1.333);
        float sunAng = acos(clamp(dot(normalize(air + vec3(0.0, 1e-4, 0.0)), normalize(vec3(.21, .73, -.64))), -1.0, 1.0));
        vec3 sky = mix(vec3(.22, .52, .95), vec3(.1, .36, 1.0), max(air.y, 0.0)) * .75
                 + vec3(1.0, .95, .85) * (exp(-sunAng / .08) * 6.0 + exp(-sunAng / .45) * .5);
        float trans = 1.0 - pow(1.0 - ci, 5.0) * .9;
        vec3 below = waterRadiance(reflect(d, n), 0.5);
        vec3 c = mix(below, sky * trans, window);
        vec3 T = exp(-EXT * dist);
        c = grade((c * T + waterRadiance(d, -cameraPosition.y) * (1.0 - T)) * uShade);
        gl_FragColor = vec4(c, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`
  });
  const s = new THREE.Mesh(new THREE.PlaneGeometry(900, 900, 1, 1), out.surface); s.rotation.x = Math.PI / 2; s.position.y = -.2; s.renderOrder = -.5; scene.add(s);

  // shafts of sun, slanting down past the edge into the blue
  const cv = document.createElement('canvas'); cv.width = 64; cv.height = 256;
  const g = cv.getContext('2d'), gr = g.createLinearGradient(0, 0, 0, 256);
  gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(.5, 'rgba(255,255,255,.35)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 64, 256);
  g.globalCompositeOperation = 'destination-in';
  const gx = g.createLinearGradient(0, 0, 64, 0); gx.addColorStop(0, 'rgba(0,0,0,0)'); gx.addColorStop(.5, 'rgba(0,0,0,1)'); gx.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = gx; g.fillRect(0, 0, 64, 256);
  const tex = new THREE.CanvasTexture(cv);
  out.rays = [];
  for (let i = 0; i < 22; i++) {
    const mat = new THREE.MeshBasicMaterial({ map: tex, color: 0xcff6ff, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, opacity: 0, side: THREE.DoubleSide });
    const h = R(70, 130), w = R(2, 7);
    const geo = new THREE.PlaneGeometry(w, h); geo.translate(0, -h / 2, 0);
    const m = new THREE.Mesh(geo, mat);
    m.position.set(R(-60, 60), -1, R(-55, 25)); m.userData = { base: R(.05, .14), ph: R(0, 6), sp: R(.15, .4) };
    scene.add(m); out.rays.push(m);
  }
}
