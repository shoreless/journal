import * as THREE from 'three';
import { buildWorld, reefY, wallZ, floorY, shared, smoothstep, clamp, mix, LIP, FLOOR, P, DOOR, ROPE_END } from './world.js';
import { buildLife, SCALE } from './life.js';
import { Sound } from './sound.js';

const params = new URLSearchParams(location.search);
const $ = id => document.getElementById(id);
const canvas = $('view');
let renderer;
try { renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' }); }
catch (e) { document.body.classList.add('no-gl'); throw e; }
renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 1.75));
renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.1;

const WATER_GLSL = `vec3 waterColor(vec3 d, vec3 mid) {
    float dd = max(-cameraPosition.y, 0.0);
    return d.y > 0.0 ? mix(mid, mid * (1.4 + 2.2 * exp(-dd / 70.0)), pow(d.y, .7)) : mix(mid, mid * .18, pow(-d.y, .55));
  }`;
// Fog that is lighter looking up and darker looking down, matching the water behind it.
THREE.ShaderChunk.fog_pars_vertex = '#ifdef USE_FOG\nvarying float vFogDepth; varying vec3 vFogDir;\n#endif';
THREE.ShaderChunk.fog_vertex = '#ifdef USE_FOG\nvFogDepth = - mvPosition.z; vFogDir = transpose(mat3(viewMatrix)) * mvPosition.xyz;\n#endif';
THREE.ShaderChunk.fog_pars_fragment = '#ifdef USE_FOG\nuniform vec3 fogColor; varying float vFogDepth; varying vec3 vFogDir;\n#ifdef FOG_EXP2\nuniform float fogDensity;\n#else\nuniform float fogNear; uniform float fogFar;\n#endif\n' + WATER_GLSL + '\n#endif';
THREE.ShaderChunk.fog_fragment = `#ifdef USE_FOG
  #ifdef FOG_EXP2
    float fogFactor = 1.0 - exp(- fogDensity * fogDensity * vFogDepth * vFogDepth);
  #else
    float fogFactor = smoothstep(fogNear, fogFar, vFogDepth);
  #endif
  gl_FragColor.rgb = mix(gl_FragColor.rgb, waterColor(normalize(vFogDir), fogColor), fogFactor);   // three hands fogColor over already in sRGB
#endif`;
const scene = new THREE.Scene();
scene.fog = new THREE.FogExp2(0x2a8fae, .012);
const camera = new THREE.PerspectiveCamera(68, 1, .1, 700);
camera.rotation.order = 'YXZ';
scene.add(camera);

// ---- light ----
const hemi = new THREE.HemisphereLight(0x8fdcf0, 0x123040, 1.2); scene.add(hemi);
const sun = new THREE.DirectionalLight(0xe8fbff, 2.4); sun.position.set(15, 100, -45);   // from over the open water, so the wall's face takes it scene.add(sun);
const lamp = new THREE.SpotLight(0xfff0d8, 0, 60, .4, .55, 1.15);
lamp.position.set(.32, -.28, 0); camera.add(lamp);
const lampTarget = new THREE.Object3D(); lampTarget.position.set(.1, -.15, -6); camera.add(lampTarget); lamp.target = lampTarget;
const doorLight = new THREE.PointLight(0xc6f0cf, 70, 110, 1.05); doorLight.position.set(0, P + 5, -10); scene.add(doorLight);
const doorLight2 = new THREE.PointLight(0xc6f0cf, 25, 14, 1.2); doorLight2.position.set(0, P + 6, -4); scene.add(doorLight2);

// ---- the water itself: brighter above, darker below, black eventually ----
const dome = new THREE.Mesh(new THREE.SphereGeometry(500, 32, 20), new THREE.ShaderMaterial({
  side: THREE.BackSide, depthWrite: false, fog: false,
  uniforms: { uMid: { value: new THREE.Color() } },
  vertexShader: `varying vec3 vD; void main(){ vD = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }`,
  fragmentShader: `varying vec3 vD; uniform vec3 uMid;
    ${WATER_GLSL}
    void main(){ gl_FragColor = vec4(waterColor(normalize(vD), uMid), 1.); }`
}));
dome.renderOrder = -1; scene.add(dome);

// light from the lamp scattering back off the water between you and everything
const haze = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
  uniforms: { uI: { value: 0 }, uAsp: { value: 1 } }, transparent: true, depthTest: false, depthWrite: false, blending: THREE.AdditiveBlending,
  vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }`,
  fragmentShader: `varying vec2 vUv; uniform float uI, uAsp; void main(){ vec2 q = (vUv - vec2(.54, .4)) * vec2(uAsp, 1.);
    float g = exp(-dot(q, q) * 5.0) * .8 + exp(-dot(q, q) * 1.2) * .25; gl_FragColor = vec4(vec3(1., .94, .84) * g * uI, 1.); }`
}));
haze.frustumCulled = false; haze.renderOrder = 999; scene.add(haze);

const world = buildWorld(scene);
const life = buildLife(scene);
const sound = new Sound();

// colours of the water by depth (sRGB), and how thick it is
const SUN0 = new THREE.Color(0xe8fbff), SUN1 = new THREE.Color(0x2a6fb8), HEMI0 = new THREE.Color(0x8fdcf0), HEMI1 = new THREE.Color(0x1f5aa8);
const STOPS = [[0, 0x3db6c9], [12, 0x2a95b4], [40, 0x13557f], [80, 0x072b48], [130, 0x03152a], [190, 0x010812], [250, 0x000306], [340, 0x000102]];
const DENS = [[0, .0105], [40, .0135], [120, .019], [240, .023], [340, .02]];
const STOPC = STOPS.map(([d, h]) => [d, new THREE.Color(h)]);
function waterAt(d, out) {
  for (let i = 1; i < STOPC.length; i++) if (d <= STOPC[i][0] || i === STOPC.length - 1) {
    const [d0, c0] = STOPC[i - 1], [d1, c1] = STOPC[i];
    return out.copy(c0).lerp(c1, clamp((d - d0) / (d1 - d0)));
  }
}
function densAt(d) {
  for (let i = 1; i < DENS.length; i++) if (d <= DENS[i][0] || i === DENS.length - 1) return mix(DENS[i - 1][1], DENS[i][1], clamp((d - DENS[i - 1][0]) / (DENS[i][0] - DENS[i - 1][0])));
}

// ---- you ----
const pos = new THREE.Vector3(0, -6.5, 40), vel = new THREE.Vector3();
let yaw = 0, pitch = -.12, state = 'intro', time = 0, endT = 0;
let lampState = 'off', lampLevel = 0, lampDieT = 0;
const at = params.get('at');
const SPOTS = { reef: [0, -7, 30, -.2, 0], lip: [-20, -10, -22, -.55, -2.2], edge: [0, -9, 4, -.6, 0], over: [2, -24, -6, -.9, 0], wall: [3, -40, -14, -.1, 2.8], 60: [3, -60, -18, 0, 3.6], 150: [3, -150, -18, -.15, 2.7], up: [3, -80, -10, 1.2, 2.5],
  230: [0, -230, -14, -.2, 3.4], 280: [2, -280, -22, -.7, 0], 262: [4, -262, -8, -.9, 3.0], temple: [0, -322, -60, .05, Math.PI], door: [0, -327, -20, 0, Math.PI], floor: [40, -335, -90, .1, 2.6] };
if (at && SPOTS[at]) { const s = SPOTS[at]; pos.set(s[0], s[1], s[2]); pitch = s[3]; yaw = s[4]; }

// ---- words ----
const lineEl = $('line');
const said = new Set(), queue = [];
let lineT = 0, showing = false;
// A line that has waited too long is about somewhere you no longer are, so it is dropped.
function say(key, text) { if (said.has(key)) return; said.add(key); queue.push({ text, at: time }); }
function updateLine(dt) {
  lineT -= dt * (showing && queue.length ? 1.6 : 1);
  while (queue.length && time - queue[0].at > 14) queue.shift();
  if (showing && lineT <= 0) { lineEl.classList.remove('on'); showing = false; lineT = 1.4; }
  else if (!showing && lineT <= 0 && queue.length) {
    const { text } = queue.shift(); lineEl.textContent = text; lineEl.classList.add('on'); showing = true; lineT = 3 + text.length * .04;
  }
}

// ---- input ----
const keys = new Set();
let drag = null, holding = false;
canvas.addEventListener('pointerdown', e => {
  if (state !== 'dive') return;
  canvas.setPointerCapture(e.pointerId); drag = { x: e.clientX, y: e.clientY, id: e.pointerId }; holding = true;
});
canvas.addEventListener('pointermove', e => {
  if (!drag || e.pointerId !== drag.id) return;
  const s = e.pointerType === 'touch' ? .0055 : .0042;
  yaw -= (e.clientX - drag.x) * s; pitch = clamp(pitch - (e.clientY - drag.y) * s, -1.5, 1.5);
  drag.x = e.clientX; drag.y = e.clientY;
});
const up = e => { if (drag && e.pointerId === drag.id) { drag = null; holding = false; } };
canvas.addEventListener('pointerup', up); canvas.addEventListener('pointercancel', up);
addEventListener('keydown', e => {
  if (e.target.tagName === 'BUTTON' && (e.key === ' ' || e.key === 'Enter')) return;
  keys.add(e.key.toLowerCase());
  if (e.key.toLowerCase() === 'f') toggleLamp();
  if (e.key.toLowerCase() === 'm') toggleSound();
  if (state === 'intro' && (e.key === 'Enter' || e.key === ' ')) begin();
  if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' '].includes(e.key.toLowerCase())) e.preventDefault();
});
addEventListener('keyup', e => keys.delete(e.key.toLowerCase()));
addEventListener('blur', () => { keys.clear(); holding = false; drag = null; });

function toggleLamp() {
  if (state !== 'dive' || lampState === 'dying' || lampState === 'dead') return;
  lampState = lampState === 'on' ? 'off' : 'on'; sound.click();
  if (lampState === 'on' && -pos.y > 20) say('lamp', 'I put the lamp on. It makes a small room, and the dark stands round the walls of it.');
  syncButtons();
}
function toggleSound() { const on = sound.toggle(); $('sound').textContent = on ? 'sound on' : 'sound off'; $('sound').setAttribute('aria-pressed', on); }
function syncButtons() {
  const b = $('lamp');
  b.textContent = lampState === 'dead' ? 'lamp gone' : lampState === 'dying' ? 'lamp…' : lampState === 'on' ? 'lamp on' : 'lamp off';
  b.setAttribute('aria-pressed', lampState === 'on'); b.disabled = lampState === 'dead' || lampState === 'dying';
}
$('lamp').addEventListener('click', toggleLamp);
$('sound').addEventListener('click', toggleSound);
$('begin').addEventListener('click', begin);
$('again').addEventListener('click', () => { location.href = location.pathname; });

function begin() {
  if (state !== 'intro') return;
  state = 'dive'; document.body.dataset.state = 'dive';
  $('hint').classList.add('on'); setTimeout(() => $('hint').classList.remove('on'), 9000);
}
if (at) { begin(); if (params.has('lamp')) { lampState = 'on'; lampLevel = 1; } }
if (params.has('still')) document.body.classList.add('still');

// ---- moving through water, and not through rock ----
const fwd = new THREE.Vector3(), right = new THREE.Vector3();
function collide(p) {
  p.y = Math.min(p.y, -1.3);
  p.x = clamp(p.x, -130, 130); p.z = clamp(p.z, -170, 96);
  if (p.z > -2.5) {                                    // over the reef, or tucked under its lip
    const ry = reefY(p.x, Math.max(p.z, -2.5));
    if (p.y < ry + 1.5) { if (p.y > ry - 2.5 || p.z > 6) p.y = ry + 1.5; }
  }
  if (p.y < LIP + 1.5) {
    const wz = wallZ(p.x, p.y) - 1.4;
    if (p.z > wz && !(p.y > reefY(p.x, Math.max(p.z, -2.5)) + 1)) p.z = wz;
  }
  p.y = Math.max(p.y, floorY(p.x, p.z) + 1.6);
  // the temple
  if (Math.abs(p.x) < 19.5 && p.z > -31.5 && p.z < 0) {
    let top = P;
    if (p.z < -18) top = FLOOR + Math.ceil((p.z + 31) / (13 / 7) + .001);
    if (p.y < top + 1.4 && p.y > top - 3) p.y = top + 1.4;
  }
  for (const c of world.columns) if (p.y < c.top + 1 && p.y > P - 1) {
    const dx = p.x - c.x, dz = p.z - c.z, d = Math.hypot(dx, dz);
    if (d < 2.4) { p.x = c.x + dx / d * 2.4; p.z = c.z + dz / d * 2.4; }
  }
  if (Math.abs(p.x) < 20 && p.z > -19.2 && p.z < -6 && p.y > P + 19.5 && p.y < P + 31.5) {
    if (p.y < P + 22) p.y = P + 19.5; else p.y = P + 31.5;
  }
  const inDoor = Math.abs(p.x) < 2.2 && p.y < P + 10.6;
  if (Math.abs(p.x) < 15.5 && p.y < P + 21 && p.z > -10.4 && !inDoor) p.z = -10.4;
  if (inDoor && p.z > -9) p.x = clamp(p.x, -2.2, 2.2);
}

// ---- the end ----
function end() {
  state = 'end'; endT = 0; document.body.dataset.state = 'end';
  say('in', 'I am going in.');
  $('endline').textContent = `The log stops at ${Math.round(-pos.y)} metres.`;
}

// ---- frame ----
const fog = new THREE.Color(), tmpV = new THREE.Vector3(), lampPos = new THREE.Vector3();
let breathT = 3, last = performance.now();
const depthEl = $('depth'), fade = $('fade'), vignette = $('vignette');
function resize() {
  const w = innerWidth, h = innerHeight;
  renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix();
  SCALE.value = h * renderer.getPixelRatio() / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2));
  haze.material.uniforms.uAsp.value = w / h;
}
addEventListener('resize', resize); resize();

function frame(now) {
  const dt = Math.min(.05, (now - last) / 1000); last = now; time += dt;
  shared.uTime.value = time;
  const depth = -pos.y;

  // look and swim
  if (state === 'dive') {
    const turn = (keys.has('arrowleft') || keys.has('a') ? 1 : 0) - (keys.has('arrowright') || keys.has('d') ? 1 : 0);
    yaw += turn * 1.4 * dt;
    if (keys.has('q')) pitch = clamp(pitch + dt, -1.5, 1.5);
    if (keys.has('e')) pitch = clamp(pitch - dt, -1.5, 1.5);
    camera.getWorldDirection(fwd);
    const swim = (holding || keys.has('w') || keys.has('arrowup') || keys.has(' ') ? 1 : 0) - (keys.has('s') || keys.has('arrowdown') ? .6 : 0);
    vel.addScaledVector(fwd, swim * 6.5 * dt);
    // past the edge, there's nothing holding you up
    const over = pos.z < -1 || pos.y < LIP - 1;
    if (over) vel.y -= mix(.7, 2.3, smoothstep(0, 250, depth)) * 1.3 * dt;
    vel.multiplyScalar(Math.exp(-1.3 * dt));
    pos.addScaledVector(vel, dt);
    collide(pos);
    // the door
    if (Math.abs(pos.x) < 2.6 && pos.y < P + 11 && pos.z > -8.8) end();
  } else if (state === 'intro') {
    yaw = Math.sin(time * .08) * .12;
  } else if (state === 'end') {
    endT += dt; vel.multiplyScalar(Math.exp(-2 * dt)); pos.z += dt * .8 * Math.max(0, 1 - endT / 3); pos.addScaledVector(vel, dt);
    const lookIn = Math.atan2(-(DOOR.x - pos.x), -(DOOR.z + 6 - pos.z));
    yaw += (lookIn - yaw) * dt; pitch += (-.02 - pitch) * dt;
  }
  const sway = Math.sin(time * 1.1) * .06;
  camera.position.set(pos.x, pos.y + sway, pos.z);
  camera.rotation.set(pitch + Math.sin(time * .7) * .008, yaw, Math.sin(time * .5) * .012);
  camera.updateMatrixWorld();
  camera.getWorldDirection(fwd);

  // the water at this depth
  waterAt(depth, fog);
  const shade = 1 - life.overhead * .35;
  scene.fog.color.copy(fog).multiplyScalar(shade); scene.fog.density = densAt(depth);
  const du = dome.material.uniforms;
  du.uMid.value.copy(scene.fog.color).convertLinearToSRGB();
  dome.position.copy(camera.position);
  const sunK = Math.exp(-depth / 30) * shade, sunL = Math.exp(-Math.max(0, depth - 8) / 40) * shade;
  const blue = smoothstep(4, 45, depth);            // the reds go first, then everything but blue
  sun.color.copy(SUN0).lerp(SUN1, blue); hemi.color.copy(HEMI0).lerp(HEMI1, blue);
  sun.intensity = 2.4 * sunL; hemi.intensity = (1.4 + .9 * smoothstep(5, 30, depth)) * Math.exp(-Math.max(0, depth - 8) / 55) * shade + .012 * Math.exp(-depth / 200);
  world.surface.uniforms.uVis.value = Math.exp(-depth / 18); world.surface.uniforms.uCam.value.copy(pos);
  for (const r of world.rays) {
    r.rotation.set(0, Math.atan2(pos.x - r.position.x, pos.z - r.position.z), .12);
    const near = smoothstep(2, 14, Math.hypot(pos.x - r.position.x, pos.z - r.position.z));
    r.material.opacity = r.userData.base * (.6 + .4 * Math.sin(time * r.userData.sp + r.userData.ph)) * sunK * 3 * near;
  }

  // the lamp
  if (state === 'dive' && lampState === 'off' && depth > 56) { lampState = 'on'; say('lamp', 'I put the lamp on. It makes a small room, and the dark stands round the walls of it.'); syncButtons(); }
  if (state === 'dive' && lampState === 'on' && depth > 262) { lampState = 'dying'; lampDieT = 0; syncButtons(); }
  let lt = lampState === 'on' ? 1 : 0;
  if (lampState === 'dying') {
    lampDieT += dt;
    const k = lampDieT / 3.8;
    lt = (Math.sin(lampDieT * 31) * Math.sin(lampDieT * 13.7) > k * 1.4 - .5 ? 1 : 0) * (1 - k * .6);
    if (Math.random() < dt * 6) sound.click();
    if (lampDieT > 3.8) { lampState = 'dead'; syncButtons(); if (state === 'dive') say('dead', 'The lamp has gone. There is a light below me that is not mine.'); }
  }
  lampLevel = lampState === 'dying' ? lt : lampLevel + (lt - lampLevel) * Math.min(1, dt * 12);
  lamp.intensity = 95 * lampLevel;
  lamp.getWorldPosition(lampPos);
  const dark = smoothstep(15, 90, depth);
  haze.material.uniforms.uI.value = lampLevel * dark * .09;

  // the door: the light inside, and the halo you can see from far off
  const dDoor = pos.distanceTo(DOOR);
  doorLight.intensity = 70 * smoothstep(120, 220, depth); doorLight2.intensity = 25 * smoothstep(200, 260, depth);
  if (Math.random() < dt / 9 && world.glow.uniforms.uPass.value < -1) world.glow.uniforms.uPass.value = 1.3;
  if (world.glow.uniforms.uPass.value > -1) world.glow.uniforms.uPass.value -= dt * .16;
  const nearDoor = smoothstep(90, 12, dDoor);
  world.halo.material.opacity = smoothstep(150, 230, depth) * clamp(1.3 - dDoor / 160) * (.8 + .2 * Math.sin(time * .9)) * mix(1, .35, smoothstep(30, 8, dDoor));

  life.update(time, dt, camera.position, fwd, { amb: .05 + .5 * Math.exp(-depth / 30), lamp: lampLevel, lampPos, ended: state === 'end' });

  // breath, and bubbles
  breathT -= dt;
  if (breathT <= 0 && state !== 'intro') {
    const fast = lampState === 'dead' || lampState === 'dying';
    breathT = fast ? 2.9 : mix(5.4, 3.6, smoothstep(0, 300, depth));
    sound.breathe(fast);
    setTimeout(() => life.breathe(camera.position, fwd), fast ? 1000 : 1500);
  }
  sound.update(dt, { depth, nearDoor, lampDead: lampState === 'dead', ended: state === 'end' });

  // what gets said
  if (state === 'dive') {
    if (pos.z < 16 && depth < 30) say('edge', 'The fish come out as far as the edge and no further. I watched them turn back all morning.');
    if (pos.z < -3 && depth > 18) say('over', 'Then there was nothing under me at all.');
    if (depth > 30) say('rope', 'Someone had tied a line off at the lip and let it down. I followed it.');
    if (depth > 48) say('colour', 'The colours went first. Red, then orange, then yellow.');
    if (life.overhead > .7) say('shadow', 'Something went over, between me and the light. I did not see the end of it.');
    if (life.creatureSeen > 2.5) say('lights', 'Out past the lamp, lights went by in a row. I counted forty and then stopped counting.');
    if (depth > -ROPE_END - 2 && Math.hypot(pos.x - world.ropeEnd.x, pos.z - world.ropeEnd.z) < 22) say('ropeend', 'The line ends here. It was not cut. It was pulled apart.');
    if (depth > 205) say('courses', 'The wall has courses in it now, as if it was laid.');
    if (life.eyesSeen >= 2) say('eyes', 'Something keeps to the edge of the lamp. When I turn the light on it, it is not there.');
    if (depth > 296 && dDoor < 75) say('temple', 'Steps. Columns. A door, and the light is coming from inside it.');
    if (depth > 330 && dDoor > 90) say('streets', 'Streets. All of it built, as far out as I can see.');
  }
  updateLine(dt);

  depthEl.textContent = `${Math.max(0, Math.round(depth))} m`;
  vignette.style.opacity = (.25 + .75 * smoothstep(20, 220, depth)).toFixed(3);
  if (state === 'end') fade.style.opacity = (smoothstep(1.5, 6, endT)).toFixed(3);

  renderer.render(scene, camera);
  requestAnimationFrame(frame);
}
syncButtons();
requestAnimationFrame(frame);

// for looking in from outside (tests)
window.dive = { scene, camera, renderer, pos, vel, set: (x, y, z, p = pitch, yw = yaw) => { pos.set(x, y, z); pitch = p; yaw = yw; vel.set(0, 0, 0); }, get state() { return state; }, life, said };
