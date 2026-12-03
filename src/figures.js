import * as THREE from 'three';
import { FIN, withFinish } from './geom.js';

// ---------------------------------------------------------------------------
// The inhabitants: smooth, faceless lay figures, each loyal to one gravity.
// ---------------------------------------------------------------------------

const AX = [new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, 1)];
const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _c = new THREE.Vector3();
const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();

let partCache = null;
function parts() {
  if (partCache) return partCache;
  const baked = (g, sx, sy, sz, ty = 0) => {
    g.scale(sx, sy, sz);
    g.translate(0, ty, 0);
    g.computeVertexNormals();
    return g;
  };
  const limb = (len, r0, r1) => {
    // tapered capsule hanging down from the origin
    const n = 5;
    const prof = [];
    for (let i = 0; i <= n; i++) {
      const a = (i / n) * Math.PI * 0.5;
      prof.push(new THREE.Vector2(Math.sin(a) * r0, r0 * 0.5 * Math.cos(a)));
    }
    prof.push(new THREE.Vector2(r1, -len));
    for (let i = 1; i <= n; i++) {
      const a = (i / n) * Math.PI * 0.5;
      prof.push(new THREE.Vector2(Math.cos(a) * r1, -len - Math.sin(a) * r1 * 0.8));
    }
    const g = new THREE.LatheGeometry(prof.reverse(), 10);
    g.computeVertexNormals();
    return g;
  };
  const tunicProf = [
    [0.0, 0.52],
    [0.235, 0.52],
    [0.225, 0.62],
    [0.185, 0.86],
    [0.175, 1.0],
    [0.2, 1.22],
    [0.205, 1.34],
    [0.15, 1.44],
    [0.07, 1.48],
    [0.0, 1.48],
  ].map((p) => new THREE.Vector2(p[0], p[1]));
  const tunic = new THREE.LatheGeometry(tunicProf, 16);
  tunic.scale(1, 1, 0.74);
  tunic.computeVertexNormals();
  const light = (g) => withFinish(g, FIN.FIGURE);
  partCache = {
    tunic: [light(tunic.clone()), withFinish(tunic.clone(), FIN.FIGURE_DARK)],
    head: light(baked(new THREE.SphereGeometry(1, 16, 12), 0.098, 0.128, 0.11)),
    neck: light(new THREE.CylinderGeometry(0.045, 0.055, 0.12, 8)),
    thigh: light(limb(0.4, 0.085, 0.062)),
    shin: light(limb(0.4, 0.062, 0.042)),
    foot: light(baked(new THREE.SphereGeometry(1, 10, 8), 0.05, 0.035, 0.115)),
    upper: light(limb(0.27, 0.058, 0.044)),
    fore: light(limb(0.25, 0.044, 0.034)),
    hand: light(baked(new THREE.SphereGeometry(1, 8, 6), 0.036, 0.05, 0.03)),
    tray: withFinish(new THREE.CylinderGeometry(0.24, 0.22, 0.025, 14), FIN.WOOD),
    cup: withFinish(new THREE.CylinderGeometry(0.035, 0.028, 0.07, 8), FIN.PLASTER),
    jug: withFinish(new THREE.CylinderGeometry(0.03, 0.055, 0.19, 8), FIN.PLASTER),
    sack: withFinish(baked(new THREE.IcosahedronGeometry(1, 2), 0.2, 0.3, 0.19), FIN.STONE),
    book: withFinish(new THREE.BoxGeometry(0.24, 0.025, 0.17), FIN.PLASTER),
  };
  return partCache;
}

export class Figure {
  constructor(spec, material) {
    this.spec = spec;
    this.up = spec.up;
    const P = parts();
    const mesh = (g) => {
      const m = new THREE.Mesh(g, material);
      m.castShadow = true;
      m.receiveShadow = true;
      return m;
    };
    const root = new THREE.Group();
    const body = new THREE.Group();
    root.add(body);
    this.root = root;
    this.body = body;

    const torso = new THREE.Group();
    body.add(torso);
    this.torso = torso;
    torso.add(mesh(P.tunic[spec.dark ? 1 : 0]));
    const neck = mesh(P.neck);
    neck.position.y = 1.5;
    torso.add(neck);
    const head = mesh(P.head);
    head.position.set(0, 1.645, 0.012);
    torso.add(head);
    this.head = head;

    const leg = (sx) => {
      const hip = new THREE.Group();
      hip.position.set(sx * 0.085, 0.86, 0);
      hip.add(mesh(P.thigh));
      const knee = new THREE.Group();
      knee.position.y = -0.4;
      knee.add(mesh(P.shin));
      const foot = mesh(P.foot);
      foot.position.set(0, -0.425, 0.05);
      knee.add(foot);
      hip.add(knee);
      body.add(hip);
      return { hip, knee };
    };
    const arm = (sx) => {
      const sh = new THREE.Group();
      sh.position.set(sx * 0.225, 1.36, 0);
      sh.add(mesh(P.upper));
      const el = new THREE.Group();
      el.position.y = -0.27;
      el.add(mesh(P.fore));
      const hand = mesh(P.hand);
      hand.position.y = -0.285;
      el.add(hand);
      sh.add(el);
      torso.add(sh);
      return { sh, el };
    };
    this.legL = leg(-1);
    this.legR = leg(1);
    this.armL = arm(-1);
    this.armR = arm(1);

    if (spec.prop === 'tray') {
      const tray = mesh(P.tray);
      tray.position.set(0, 1.09, 0.36);
      torso.add(tray);
      const c1 = mesh(P.cup);
      c1.position.set(-0.09, 1.14, 0.38);
      torso.add(c1);
      const c2 = mesh(P.cup);
      c2.position.set(0.05, 1.14, 0.44);
      torso.add(c2);
      const j = mesh(P.jug);
      j.position.set(0.08, 1.2, 0.3);
      torso.add(j);
    } else if (spec.prop === 'sack') {
      const s = mesh(P.sack);
      s.position.set(0.17, 1.42, -0.17);
      s.rotation.set(0.5, 0, -0.35);
      torso.add(s);
    } else if (spec.prop === 'book') {
      const b = mesh(P.book);
      b.position.set(0, 1.06, 0.36);
      b.rotation.x = 0.5;
      torso.add(b);
    } else if (spec.prop === 'cup') {
      const c = mesh(P.cup);
      c.position.set(0.19, 1.13, 0.33);
      torso.add(c);
    }

    this.phase = Math.random() * 6.28;
    this.s = 0;
    this.speedScale = 1;
    this.patience = 3;
    this.t = Math.random() * 10;
    this.heading = new THREE.Vector3(0, 0, 1);
    this.qTarget = new THREE.Quaternion();

    if (spec.kind === 'walk') {
      let pts = spec.path.map((p) => new THREE.Vector3(p[0], p[1], p[2]));
      if (spec.pingpong) pts = pts.concat(pts.slice(1, -1).reverse());
      this.pts = pts;
      this.segLen = [];
      this.total = 0;
      for (let i = 0; i < pts.length; i++) {
        const l = pts[i].distanceTo(pts[(i + 1) % pts.length]);
        this.segLen.push(l);
        this.total += l;
      }
      this.s = Math.random() * this.total;
      this._place(0, true);
    } else {
      root.position.set(spec.pos[0], spec.pos[1], spec.pos[2]);
      _a.set(spec.face[0], spec.face[1], spec.face[2]);
      this._orient(_a, true);
      root.quaternion.copy(this.qTarget);
      this._pose();
    }
  }

  _orient(fwd) {
    const up = AX[this.up];
    _b.copy(fwd).addScaledVector(up, -fwd.dot(up));
    if (_b.lengthSq() < 1e-8) return;
    _b.normalize();
    _c.crossVectors(up, _b);
    _m.makeBasis(_c, up, _b);
    this.qTarget.setFromRotationMatrix(_m);
  }

  _place(dt, snap) {
    const { pts, segLen } = this;
    let s = this.s % this.total;
    let i = 0;
    while (s > segLen[i]) {
      s -= segLen[i];
      i = (i + 1) % pts.length;
    }
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    const f = segLen[i] > 0 ? s / segLen[i] : 0;
    this.root.position.lerpVectors(a, b, f);
    _a.subVectors(b, a);
    this._orient(_a);
    if (snap) this.root.quaternion.copy(this.qTarget);
    else this.root.quaternion.slerp(this.qTarget, 1 - Math.exp(-dt * 7));
    // climbing or level?
    this.slope = Math.abs(_a.normalize().dot(AX[this.up]));
  }

  _pose() {
    const k = this.spec.kind;
    const { legL, legR, armL, armR, torso, body } = this;
    if (k === 'sit') {
      body.position.y = -0.78;
      for (const l of [legL, legR]) {
        l.hip.rotation.x = -1.45;
        l.knee.rotation.x = 1.45;
      }
      torso.rotation.x = 0.08;
      const reading = this.spec.prop === 'book' || this.spec.prop === 'cup';
      for (const a of [armL, armR]) {
        a.sh.rotation.x = reading ? -0.55 : -0.25;
        a.el.rotation.x = reading ? -1.25 : -0.9;
      }
      if (reading) this.head.rotation.x = 0.3;
    } else if (k === 'lean') {
      torso.rotation.x = 0.36;
      torso.position.z = -0.22;
      torso.position.y = -0.04;
      for (const a of [armL, armR]) {
        a.sh.rotation.x = -0.75;
        a.el.rotation.x = -1.2;
      }
      legL.hip.rotation.x = 0.12;
      legR.hip.rotation.x = -0.2;
      legR.knee.rotation.x = 0.35;
    }
  }

  update(dt, playerPos) {
    this.t += dt;
    const k = this.spec.kind;
    if (k !== 'walk') {
      // idle breathing
      this.torso.rotation.z = Math.sin(this.t * 0.7 + this.phase) * 0.012;
      if (k === 'lean') this.head.rotation.y = Math.sin(this.t * 0.23 + this.phase) * 0.5;
      return;
    }
    // be polite: stop if the visitor is in the way
    const p = this.root.position;
    const d = Math.hypot(p.x - playerPos[0], p.y - playerPos[1], p.z - playerPos[2]);
    // ...but not forever: after a few seconds, carry on regardless
    if (d < 1.5 && this.patience > 0) this.patience -= dt;
    else if (d >= 1.5) this.patience = Math.min(3, (this.patience || 0) + dt * 0.5);
    const want = d < 1.5 && this.patience > 0 ? 0 : 1;
    this.speedScale += (want - this.speedScale) * (1 - Math.exp(-dt * 5));
    const v = this.spec.speed * this.speedScale;
    this.s += v * dt;
    this._place(dt, false);

    const stride = 0.62;
    this.phase += (v * dt * Math.PI) / stride;
    const ph = this.phase;
    const amp = 0.52 * this.speedScale;
    const lift = 0.35 * this.slope * this.speedScale;
    const { legL, legR, armL, armR } = this;
    const sw = Math.sin(ph);
    legL.hip.rotation.x = -amp * sw - lift * Math.max(0, sw);
    legR.hip.rotation.x = amp * sw - lift * Math.max(0, -sw);
    legL.knee.rotation.x = (0.15 + 0.75 * Math.max(0, Math.sin(ph - 2.0))) * this.speedScale + lift * 1.6 * Math.max(0, sw);
    legR.knee.rotation.x = (0.15 + 0.75 * Math.max(0, Math.sin(ph - 2.0 + Math.PI))) * this.speedScale + lift * 1.6 * Math.max(0, -sw);
    this.body.position.y = Math.abs(Math.cos(ph)) * 0.022 * this.speedScale - 0.01;
    this.torso.rotation.y = sw * 0.06;
    this.torso.rotation.x = 0.04 + 0.1 * this.slope;
    const prop = this.spec.prop;
    if (prop === 'tray') {
      for (const a of [armL, armR]) {
        a.sh.rotation.x = -0.35;
        a.el.rotation.x = -1.25;
      }
      armL.sh.rotation.z = -0.1;
      armR.sh.rotation.z = 0.1;
    } else {
      armL.sh.rotation.x = amp * 0.7 * sw;
      armL.el.rotation.x = -0.25 - 0.2 * Math.max(0, sw);
      if (prop === 'sack') {
        armR.sh.rotation.x = -2.5;
        armR.el.rotation.x = -1.9;
      } else {
        armR.sh.rotation.x = -amp * 0.7 * sw;
        armR.el.rotation.x = -0.25 - 0.2 * Math.max(0, -sw);
      }
    }
  }
}

// ---------------------------------------------------------------------------
// Curios: small objects from the rest of Escher's cabinet.
// ---------------------------------------------------------------------------
function mobius() {
  const pos = [];
  const N = 90;
  const W = 6;
  const pt = (u, v) => {
    const a = u * Math.PI * 2;
    const h = a / 2;
    const r = 0.26 + v * Math.cos(h);
    return [r * Math.cos(a), v * Math.sin(h), r * Math.sin(a)];
  };
  for (let i = 0; i < N; i++) {
    for (let j = 0; j < W; j++) {
      const u0 = i / N;
      const u1 = (i + 1) / N;
      const v0 = -0.09 + (0.18 * j) / W;
      const v1 = -0.09 + (0.18 * (j + 1)) / W;
      const a = pt(u0, v0);
      const b = pt(u1, v0);
      const c = pt(u1, v1);
      const d = pt(u0, v1);
      pos.push(...a, ...b, ...c, ...a, ...c, ...d);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  return g;
}

export const CURIO_NAMES = ['a stellated solid', 'a one-sided band', 'a knot with no end', 'a sphere that holds the room', 'three cubes in one', 'a twelve-faced die'];

export function makeCurio(kind, material) {
  let g;
  const merge = (list) => {
    const pos = [];
    const nor = [];
    for (const [geo, m] of list) {
      const gg = geo.index ? geo.toNonIndexed() : geo;
      gg.applyMatrix4(m);
      pos.push(...gg.attributes.position.array);
      nor.push(...gg.attributes.normal.array);
    }
    const out = new THREE.BufferGeometry();
    out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    out.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    return out;
  };
  const I = new THREE.Matrix4();
  if (kind === 0) {
    g = merge([
      [new THREE.TetrahedronGeometry(0.36), I],
      [new THREE.TetrahedronGeometry(0.36), new THREE.Matrix4().makeRotationY(Math.PI / 2)],
    ]);
  } else if (kind === 1) {
    g = mobius();
  } else if (kind === 2) {
    g = new THREE.TorusKnotGeometry(0.2, 0.055, 96, 8, 2, 3).toNonIndexed();
  } else if (kind === 3) {
    g = new THREE.SphereGeometry(0.25, 24, 16).toNonIndexed();
  } else if (kind === 4) {
    const b = () => new THREE.BoxGeometry(0.36, 0.36, 0.36);
    g = merge([
      [b(), new THREE.Matrix4().makeRotationX(Math.PI / 4)],
      [b(), new THREE.Matrix4().makeRotationY(Math.PI / 4)],
      [b(), new THREE.Matrix4().makeRotationZ(Math.PI / 4)],
    ]);
  } else {
    g = new THREE.DodecahedronGeometry(0.27, 0).toNonIndexed();
  }
  withFinish(g, FIN.CURIO);
  const mesh = new THREE.Mesh(g, material);
  mesh.castShadow = true;
  return mesh;
}
