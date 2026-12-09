// Things that move: fish on the reef, snow falling through the dark, and the things further out.
import * as THREE from 'three';
import { reefY, wallZ, rnd, smoothstep, clamp, FLOOR } from './world.js';
import { WATER_GLSL, SWELL_GLSL, orbital } from './water.js';

const R = (a, b) => a + (b - a) * rnd();

// One kind of glowing point, used for everything that makes its own light.
function glowPoints(n, size, minPx = 1.5) {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
  geo.setAttribute('aBright', new THREE.BufferAttribute(new Float32Array(n), 1));
  geo.setAttribute('aColor', new THREE.BufferAttribute(new Float32Array(n * 3).fill(1), 3));
  const mat = new THREE.ShaderMaterial({
    uniforms: { uScale: SCALE, uSize: { value: size }, uMin: { value: minPx }, uFade: { value: .012 } },
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: `attribute float aBright; attribute vec3 aColor; varying vec3 vC; uniform float uScale, uSize, uMin, uFade;
      void main(){ vec4 mv = modelViewMatrix * vec4(position, 1.); gl_Position = projectionMatrix * mv;
        float d = -mv.z; float px = uSize * uScale / max(d, .1);
        gl_PointSize = max(px, uMin);
        vC = aColor * aBright * exp(-d * uFade) * min(1.0, px / uMin);
        if (aBright <= 0.0) gl_PointSize = 0.0; }`,
    fragmentShader: `varying vec3 vC; void main(){ vec2 q = gl_PointCoord - .5; float r = length(q) * 2.0;
      float a = exp(-r*r*5.0) + .5 * exp(-r*r*40.0); if (r > 1.0) discard; gl_FragColor = vec4(vC * a, 1.0); }`
  });
  const pts = new THREE.Points(geo, mat); pts.frustumCulled = false;
  return pts;
}
export const SCALE = { value: 500 };

export function buildLife(scene) {
  const life = { creatureSeen: 0, eyesSeen: 0, overhead: 0, eyesWatched: 0 };
  const dummy = new THREE.Object3D();

  // ---- reef fish: they keep to the reef and turn back at the edge ----
  const fishGeo = (() => {
    const N = [0, 0, .25], T = [0, .09, 0], B = [0, -.09, 0], L = [-.035, 0, 0], Rr = [.035, 0, 0], K = [0, 0, -.15], TT = [0, .08, -.29], TB = [0, -.08, -.29];
    const tris = [N, T, L, N, L, B, N, B, Rr, N, Rr, T, K, L, T, K, B, L, K, Rr, B, K, T, Rr, K, TT, TB];
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(tris.flat()), 3)); g.computeVertexNormals(); return g;
  })();
  const fishMat = new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, roughness: .5, metalness: .2, flatShading: true });
  const fish = [];
  const pal = [0xf2c94c, 0x3a7bd5, 0xe8743b, 0xdfe6ea, 0x9b59b6, 0x2bb3a3].map(c => new THREE.Color(c));
  for (let gI = 0; gI < 30; gI++) {
    const x = R(-45, 45), z = R(14, 70), r = Math.min(R(1.5, 6), z - 8), y = reefY(x, z) + R(1.2, 4), col = pal[gI % pal.length], s = R(.7, 2.2);
    for (let k = 0; k < 7; k++) fish.push({ cx: x, cz: z, cy: y + R(-.6, .6), rx: r * R(.8, 1.2), rz: r * R(.8, 1.2), th: R(0, 6.28), sp: R(.25, .6) * (gI % 2 ? 1 : -1), s: s * R(.8, 1.2), col, ph: R(0, 6) });
  }
  // the school along the lip: back and forth, never out over the drop
  for (let k = 0; k < 110; k++) fish.push({ cx: R(-6, 6), cz: 9, cy: R(-12.5, -8), rx: R(14, 22), rz: R(2.5, 4.5), th: R(0, 6.28), sp: .16 * R(.9, 1.1), s: R(.5, .8), col: new THREE.Color(0xc9d6dc), ph: R(0, 6) });
  const fishMesh = new THREE.InstancedMesh(fishGeo, fishMat, fish.length);
  fish.forEach((f, i) => fishMesh.setColorAt(i, f.col));
  scene.add(fishMesh);

  // ---- marine snow ----
  const S = 44, NS = 5000;
  const snowGeo = new THREE.BufferGeometry(), sp = new Float32Array(NS * 3);
  for (let i = 0; i < NS * 3; i++) sp[i] = rnd() * S;
  snowGeo.setAttribute('position', new THREE.BufferAttribute(sp, 3));
  // Each speck is lit by the daylight that reaches its own depth, scattered mostly forwards (so
  // specks glint when you look towards the light), and by the lamp; then dimmed by the water
  // between it and you. One too small to draw is drawn at 1.5 px with its light spread over that,
  // so it dims with distance instead of flickering.
  const snowMat = new THREE.ShaderMaterial({
    uniforms: { uCam: { value: new THREE.Vector3() }, uTime: { value: 0 }, uScale: SCALE, uLamp: { value: 0 }, uShade: { value: 1 },
      uLampPos: { value: new THREE.Vector3() }, uLampDir: { value: new THREE.Vector3(0, 0, -1) }, uDrift: { value: new THREE.Vector3() } },
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: `uniform vec3 uCam, uLampPos, uLampDir, uDrift; uniform float uTime, uScale, uLamp, uShade; varying vec3 vC;
      ${WATER_GLSL}
      ${SWELL_GLSL}
      void main(){
        vec3 rel = mod(position + uDrift - uCam, ${S.toFixed(1)}) - ${(S / 2).toFixed(1)};
        vec3 wp = uCam + rel;
        float box = max(max(abs(rel.x), abs(rel.y)), abs(rel.z)) / ${(S / 2).toFixed(1)};
        wp += orbital(wp, uTime);
        vec4 mv = viewMatrix * vec4(wp, 1.); gl_Position = projectionMatrix * mv;
        vec3 v = wp - cameraPosition; float d = length(v); v /= max(d, 1e-4);
        float px = (.035 + .035 * fract(position.x * 7.13)) * uScale / max(-mv.z, .1);
        float shown = max(px, 1.5);
        gl_PointSize = shown;
        float coverage = (px / shown) * (px / shown);
        float mu = dot(v, SUN_DIR);
        vec3 sun = sunAt(wp.y) * (.6 * hgPhase(mu, .8) + .4 / 12.566) * 2.4 * uShade;
        vec3 L = wp - uLampPos; float ld = length(L);
        float cone = smoothstep(.86, .97, dot(L / ld, uLampDir));
        vec3 lamp = vec3(1.0, .94, .84) * uLamp * cone * 7.0 * exp(-EXT * ld) / (1.0 + ld * ld * .05);
        float fade = (1.0 - smoothstep(.75, 1.0, box)) * smoothstep(.3, 1.0, d);
        vC = (sun + lamp) * coverage * exp(-EXT * d) * fade * WB;
      }`,
    fragmentShader: `varying vec3 vC; void main(){ float r = length(gl_PointCoord - .5) * 2.0; if (r > 1.0) discard; gl_FragColor = vec4(vC * (1.0 - r*r), 1.0); }`
  });
  const snow = new THREE.Points(snowGeo, snowMat); snow.frustumCulled = false; scene.add(snow);

  // ---- my own bubbles, going back up ----
  const NB = 60, bub = glowPoints(NB, .05, 1.2), bubs = [];
  bub.material.uniforms.uFade.value = .2;
  for (let i = 0; i < NB; i++) bubs.push({ p: new THREE.Vector3(), v: 0, life: 0 });
  scene.add(bub);
  life.breathe = (cam, dir) => {
    let n = 0;
    for (const b of bubs) if (b.life <= 0 && n < 14) {
      b.p.copy(cam).addScaledVector(dir, .5).add(new THREE.Vector3(R(-.25, .25), -.35 + R(-.1, .1), R(-.25, .25)));
      b.v = R(.6, 1.4); b.life = R(2, 4); b.d = R(0, .25); n++;
    }
  };

  // ---- a shadow that crosses between you and the light ----
  const lathe = new THREE.LatheGeometry(Array.from({ length: 24 }, (_, i) => { const u = i / 23; return new THREE.Vector2(Math.max(.001, Math.sin(Math.PI * Math.pow(u, .55)) * .11 * (1 - u * .4)), u - .5); }), 14);
  lathe.rotateZ(Math.PI / 2);
  const shadow = new THREE.Mesh(lathe, new THREE.MeshBasicMaterial({ color: 0x000000 }));
  shadow.scale.set(58, 58, 40); shadow.visible = false; scene.add(shadow);
  let sh = null;

  // ---- lights in a row, going by, much longer than anything should be ----
  const NC = 46, crea = glowPoints(NC * 2, .7, 1.8); crea.material.uniforms.uFade.value = .005; scene.add(crea);
  let cr = null;
  const cc = crea.geometry.attributes.aColor; for (let i = 0; i < NC * 2; i++) cc.setXYZ(i, .35, .9, 1);

  // ---- eyes at the edge of the lamp ----
  const eyes = glowPoints(2, .13, 2); eyes.material.uniforms.uFade.value = .02; scene.add(eyes);
  const ec = eyes.geometry.attributes.aColor; ec.setXYZ(0, .9, 1, .62); ec.setXYZ(1, .9, 1, .62);
  const ey = { p: new THREE.Vector3(), side: new THREE.Vector3(), t: 0, wait: 3, on: false, seen: 0 };

  // ---- small living lights down near the bottom ----
  const NJ = 44, jel = glowPoints(NJ, .3, 1.5); jel.material.uniforms.uFade.value = .02; scene.add(jel);
  const jels = [];
  for (let i = 0; i < NJ; i++) {
    jels.push({ p: new THREE.Vector3(R(-70, 70), R(FLOOR + 2, -175), R(-80, -6)), ph: R(0, 6), sp: R(.08, .25) });
    const c = i % 3 ? [.35, .85, 1] : [.75, .5, 1]; jel.geometry.attributes.aColor.setXYZ(i, ...c);
  }

  // ------------------------------------------------------------------
  const v = new THREE.Vector3(), sw = new THREE.Vector3();
  life.update = (t, dt, cam, dir, ctx) => {
    const depth = -cam.y;

    // fish
    fishMesh.visible = depth < 80;
    if (fishMesh.visible) {
      fish.forEach((f, i) => {
        f.th += f.sp * dt * (1.5 / Math.max(1.5, (f.rx + f.rz) * .25));
        const x = f.cx + Math.cos(f.th) * f.rx, z = f.cz + Math.sin(f.th) * f.rz, y = f.cy + Math.sin(t * .7 + f.ph) * .3;
        const dx = -Math.sin(f.th) * f.rx * Math.sign(f.sp), dz = Math.cos(f.th) * f.rz * Math.sign(f.sp);
        orbital(x, y, z, t, sw);
        dummy.position.set(x + sw.x, y + sw.y, z + sw.z); dummy.rotation.set(0, Math.atan2(dx, dz) + Math.sin(t * 11 + f.ph) * .18, 0);
        dummy.scale.setScalar(f.s); dummy.updateMatrix(); fishMesh.setMatrixAt(i, dummy.matrix);
      });
      fishMesh.instanceMatrix.needsUpdate = true;
    }

    // snow
    const su = snowMat.uniforms;
    su.uCam.value.copy(cam); su.uTime.value = t; su.uLamp.value = ctx.lamp; su.uShade.value = ctx.shade;
    su.uDrift.value.x += .14 * dt; su.uDrift.value.z += .05 * dt; su.uDrift.value.y -= .05 * dt;      // the current, and a slow sinking
    su.uLampPos.value.copy(ctx.lampPos); su.uLampDir.value.copy(dir);

    // bubbles
    const bp = bub.geometry.attributes.position, bb = bub.geometry.attributes.aBright;
    bubs.forEach((b, i) => {
      if (b.life > 0) { b.life -= dt; b.p.y += b.v * dt; b.p.x += Math.sin(t * 9 + i) * .004; b.v += dt * .3; }
      bp.setXYZ(i, b.p.x, b.p.y, b.p.z); bb.setX(i, b.life > 0 ? .35 * Math.min(1, b.life) * (.15 + ctx.amb + ctx.lamp * .5) : 0);
    });
    bp.needsUpdate = bb.needsUpdate = true;

    // the shadow overhead, once, between 60 and 110 m
    if (!sh && depth > 62 && depth < 110 && !ctx.ended) { sh = { x: cam.x - 150, y: cam.y + 26, z: Math.min(cam.z - 16, -18) }; shadow.visible = true; }
    life.overhead = 0;
    if (sh) {
      sh.x += dt * 8; shadow.position.set(sh.x, sh.y + Math.sin(sh.x * .03) * 2, sh.z);
      shadow.rotation.set(0, Math.sin(sh.x * .02) * .1, Math.sin(t * .8) * .04);
      life.overhead = smoothstep(40, 5, Math.abs(sh.x - cam.x));
      if (sh.x > cam.x + 170) { shadow.visible = false; sh.done = true; }
    }

    // the long thing with lights, passing once at ~130 m and again, closer, at ~230 m
    if ((!cr || cr.done) && !ctx.ended) {
      if (!life.pass1 && depth > 128) { life.pass1 = true; cr = { t: 0, dir: 1, x0: cam.x - 190, y: cam.y - 14, z: -78, sp: 6.5 }; }
      else if (!life.pass2 && depth > 232) { life.pass2 = true; cr = { t: 0, dir: -1, x0: cam.x + 190, y: cam.y - 24, z: -46, sp: 5.5 }; }
    }
    const cp = crea.geometry.attributes.position, cb = crea.geometry.attributes.aBright;
    let vis = 0;
    if (cr && !cr.done) {
      cr.t += dt;
      for (let k = 0; k < NC; k++) {
        const tt = cr.t - k * .34, x = cr.x0 + cr.dir * tt * cr.sp, y = cr.y + Math.sin(tt * .22) * 5 + Math.sin(tt * .9) * .6, z = cr.z + Math.sin(tt * .13) * 9;
        const glow = (.25 + .75 * Math.pow(.5 + .5 * Math.sin(t * 2.6 - k * .45), 5)) * Math.min(1, k / 3 + .2) * (k > NC - 6 ? (NC - k) / 6 : 1);
        cp.setXYZ(k * 2, x, y + .7, z); cp.setXYZ(k * 2 + 1, x, y - .7, z);
        cb.setX(k * 2, glow * 1.4); cb.setX(k * 2 + 1, glow * 1.1);
        if (k === 10) { v.set(x - cam.x, y - cam.y, z - cam.z).normalize(); vis = Math.max(0, v.dot(dir)); }
      }
      if (vis > .6) life.creatureSeen += dt;
      if (cr.t * cr.sp > 420) cr.done = true;
    } else for (let i = 0; i < NC * 2; i++) cb.setX(i, 0);
    cp.needsUpdate = cb.needsUpdate = true;

    // eyes, at the edge of the lamp's light. Look straight at them and they are not there.
    const eb = eyes.geometry.attributes.aBright, epos = eyes.geometry.attributes.position;
    let e = 0;
    if (depth > 205 && ctx.lamp > .5 && !ctx.ended) {
      if (!ey.on) {
        ey.wait -= dt;
        if (ey.wait <= 0) {
          const a = (rnd() < .5 ? -1 : 1) * R(.32, .4), dy = R(-2, 2);
          v.copy(dir).setY(dir.y * .5).normalize().applyAxisAngle(new THREE.Vector3(0, 1, 0), a);
          // as far off as the water allows: against the wall, that can be close
          for (let d = R(18, 24); d > 5; d -= 2.5) {
            ey.p.copy(cam).addScaledVector(v, d); ey.p.y += dy;
            if (ey.p.z < wallZ(ey.p.x, ey.p.y) - 2 && ey.p.y > FLOOR + 2) { ey.on = true; ey.t = 0; ey.side.set(v.z, 0, -v.x).normalize().multiplyScalar(.28); break; }
          }
          if (!ey.on) ey.wait = .5;
        }
      } else {
        ey.t += dt;
        v.copy(ey.p).sub(ctx.lampPos); const dist = v.length(); v.divideScalar(dist);
        const ang = Math.acos(clamp(v.dot(dir), -1, 1));
        e = smoothstep(.5, .4, ang) * smoothstep(0, .4, ey.t) * Math.exp(-dist * .02) * 2.2;
        if (e > .3) ey.watched = (ey.watched || 0) + dt;
        const blink = Math.sin(ey.t * 1.3) > .97 ? 0 : 1;
        e *= blink;
        if (ang < .24 || ey.t > 9 || dist > 40) {           // looked at, or gone
          if (ey.watched > .25) { life.eyesSeen++; }
          ey.on = false; ey.watched = 0; ey.wait = R(5, 11);
        }
      }
    } else ey.on = false;
    epos.setXYZ(0, ey.p.x - ey.side.x, ey.p.y, ey.p.z - ey.side.z); epos.setXYZ(1, ey.p.x + ey.side.x, ey.p.y, ey.p.z + ey.side.z);
    eb.setX(0, e); eb.setX(1, e); epos.needsUpdate = eb.needsUpdate = true;

    // jellies
    const jp = jel.geometry.attributes.position, jb = jel.geometry.attributes.aBright;
    jels.forEach((j, i) => {
      j.p.y += j.sp * dt; if (j.p.y > -170) j.p.y = FLOOR + 2;
      j.p.x += Math.sin(t * .1 + j.ph) * dt * .2;
      jp.setXYZ(i, j.p.x, j.p.y, j.p.z);
      jb.setX(i, (.25 + .75 * Math.pow(.5 + .5 * Math.sin(t * 1.3 + j.ph), 3)) * smoothstep(150, 200, depth) * .9);
    });
    jp.needsUpdate = jb.needsUpdate = true;
  };
  return life;
}
