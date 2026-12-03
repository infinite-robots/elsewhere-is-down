import * as THREE from 'three';
import { FIN, withFinish } from './geom.js';
import { groundTop } from './player.js';

// ---------------------------------------------------------------------------
// The inhabitants: smooth, faceless lay figures, each loyal to one gravity.
// ---------------------------------------------------------------------------

const AX = [new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, 1)];
const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _c = new THREE.Vector3();
const _d = new THREE.Vector3();
const _e = new THREE.Vector3();
const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();

// Where each figure starts on its round is fixed, so the house is the same
// house on every visit.
let seed = 20261203;
function rand() {
  seed = (seed * 16807) % 2147483647;
  return seed / 2147483647;
}

const TREAD = 0.25; // every stair in the house
const STEP_FLAT = 0.34;
const STEP_STAIR = TREAD * Math.SQRT2; // one tread per step
const THIGH = 0.4;
const SHIN = 0.425; // knee to the middle of the foot
const SOLE = 0.036; // middle of the foot above the ground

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
  constructor(spec, material, world) {
    this.spec = spec;
    this.up = spec.up;
    this.world = world;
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
      return { hip, knee, foot, sx };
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
    this.legs = [this.legL, this.legR];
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

    // every node of the rig, in a fixed order, so a copy can mirror a leader
    this.nodes = [];
    root.traverse((o) => this.nodes.push(o));

    this.phase = rand() * 6.28;
    this.s = 0;
    this.dir = 1;
    this.speedScale = 1;
    this.wait = 0;
    this.slope = 0;
    this.t = rand() * 10;
    this.qTarget = new THREE.Quaternion();
    this.leader = null; // set by the caller for figures that copy another
    this.offset = new THREE.Vector3();
    this.copies = []; // world offsets at which copies of this figure walk

    if (spec.kind === 'walk' && !spec.follow) {
      let pts = spec.path.map((p) => new THREE.Vector3(p[0], p[1], p[2]));
      if (spec.pingpong) pts = pts.concat(pts.slice(1, -1).reverse());
      this.pts = pts;
      // 'wrap' paths are one turn of a staircase that never ends: reaching
      // the last point puts the walker back on the first
      this.wrap = !!spec.wrap;
      this.jump = this.wrap ? new THREE.Vector3().subVectors(pts[0], pts[pts.length - 1]) : null;
      this.segLen = [];
      this.total = 0;
      const nSeg = this.wrap ? pts.length - 1 : pts.length;
      for (let i = 0; i < nSeg; i++) {
        const l = pts[i].distanceTo(pts[(i + 1) % pts.length]);
        this.segLen.push(l);
        this.total += l;
      }
      this.s = spec.s0 !== undefined ? spec.s0 : rand() * this.total;
      if (spec.copies) this.copies = spec.copies.map((o) => new THREE.Vector3(o[0], o[1], o[2]));
      this._place(0, true);
      // gait: which foot is in the air, how far through its step, where both are
      this.sw = 0;
      this.gf = 0;
      this.steps = 0;
      this.hold = true;
      this.feet = [0, 1].map((i) => {
        const p = new THREE.Vector3();
        this._footTarget(this.s, this.legs[i].sx, p);
        return { p, a: p.clone(), b: p.clone(), now: p.clone() };
      });
      this._solve();
    } else if (spec.kind === 'walk') {
      this.offset.fromArray(spec.offset);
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

  // Point and unit tangent of the path at arc length s.
  _pathAt(s, pos, tan) {
    const { pts, segLen, total } = this;
    s = ((s % total) + total) % total;
    let i = 0;
    while (i < segLen.length - 1 && s > segLen[i]) {
      s -= segLen[i];
      i++;
    }
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    pos.lerpVectors(a, b, segLen[i] > 0 ? Math.min(1, s / segLen[i]) : 0);
    if (tan) tan.subVectors(b, a).normalize();
  }

  _place(dt, snap) {
    this._pathAt(this.s, this.root.position, _a);
    this.slope = Math.abs(_a.dot(AX[this.up]));
    _a.multiplyScalar(this.dir);
    this.rise = _a.dot(AX[this.up]); // > 0 going up
    this._orient(_a);
    if (snap) this.root.quaternion.copy(this.qTarget);
    else this.root.quaternion.slerp(this.qTarget, 1 - Math.exp(-dt * 7));
  }

  // Where a foot should come down when the body reaches arc length s: beside
  // the path, on the floor, and on a stair in the middle of a tread.
  _footTarget(s, sx, out) {
    const up = this.up;
    const U = AX[up];
    this._pathAt(s, out, _d);
    // on a wrapping stair, a step past the end lands on the next turn up
    if (this.wrap) out.addScaledVector(this.jump, -Math.floor(s / this.total));
    const climbing = Math.abs(_d.dot(U)) > 0.3;
    _d.multiplyScalar(this.dir);
    _d.addScaledVector(U, -_d.dot(U)).normalize();
    _e.crossVectors(U, _d);
    out.addScaledVector(_e, sx * 0.09);
    const p = [out.x, out.y, out.z];
    if (climbing) {
      const d = [Math.abs(_d.x), Math.abs(_d.y), Math.abs(_d.z)];
      const h = d[0] > d[1] && d[0] > d[2] ? 0 : d[1] > d[2] ? 1 : 2;
      p[h] = (Math.floor(p[h] / TREAD) + 0.5) * TREAD;
    }
    const top = groundTop(this.world, p, up, 0.9, 0.5);
    if (top > -Infinity) p[up] = top;
    out.set(p[0], p[1], p[2]);
    this.lastOnStair = climbing;
    return out;
  }

  // Two-bone IK for both legs from the current foot positions.
  _solve() {
    const U = AX[this.up];
    const { root, body } = this;
    _q.copy(root.quaternion).invert();
    let drop = 0;
    const local = [];
    for (let i = 0; i < 2; i++) {
      const v = new THREE.Vector3().copy(this.feet[i].now).addScaledVector(U, SOLE).sub(root.position).applyQuaternion(_q);
      v.z -= 0.03; // the foot sits a little forward of the shin
      local.push(v);
      const dy = 0.86 - 0.012 - v.y;
      const dx = v.x - this.legs[i].sx * 0.085;
      const reach = Math.sqrt(dx * dx + dy * dy + v.z * v.z);
      drop = Math.max(drop, reach - (THIGH + SHIN - 0.008));
    }
    // the hips sink as far as the longer reach needs, without snapping
    // the hips sink at once, as far as the longer reach needs, and rise gently
    this.sink = Math.max(Math.min(0.4, Math.max(0, drop)), (this.sink || 0) - 0.012);
    body.position.y = -0.012 - this.sink;
    for (let i = 0; i < 2; i++) {
      const leg = this.legs[i];
      _d.copy(local[i]).sub(body.position).sub(leg.hip.position);
      let len = _d.length();
      _d.multiplyScalar(1 / Math.max(len, 1e-5));
      len = Math.max(0.3, Math.min(THIGH + SHIN - 0.004, len));
      const alpha = Math.acos(Math.max(-1, Math.min(1, (THIGH * THIGH + len * len - SHIN * SHIN) / (2 * THIGH * len))));
      const inner = Math.acos(Math.max(-1, Math.min(1, (THIGH * THIGH + SHIN * SHIN - len * len) / (2 * THIGH * SHIN))));
      // the knee bends in the plane that holds the leg and is square to the hips
      _a.set(1, 0, 0).addScaledVector(_d, -_d.x).normalize();
      _b.copy(_d).applyAxisAngle(_a, -alpha).negate(); // thigh's own up axis
      _c.crossVectors(_a, _b);
      _m.makeBasis(_a, _b, _c);
      leg.hip.quaternion.setFromRotationMatrix(_m);
      leg.knee.rotation.x = Math.PI - inner;
      // keep the sole roughly level
      leg.foot.rotation.x = -(Math.PI - inner) + alpha + Math.atan2(_d.z, -_d.y);
    }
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
    } else if (k === 'stand') {
      for (const a of [armL, armR]) a.el.rotation.x = -0.12;
    }
  }

  // Copies walk in step with their leader, a fixed distance away.
  _mirror() {
    const src = this.leader.nodes;
    const dst = this.nodes;
    for (let i = 0; i < dst.length; i++) {
      dst[i].position.copy(src[i].position);
      dst[i].quaternion.copy(src[i].quaternion);
    }
    this.root.position.add(this.offset);
  }

  update(dt, playerPos, playerUp = 1) {
    this.t += dt;
    const k = this.spec.kind;
    if (k !== 'walk') {
      // idle breathing
      this.torso.rotation.z = Math.sin(this.t * 0.7 + this.phase) * 0.012;
      if (k === 'lean') this.head.rotation.y = Math.sin(this.t * 0.23 + this.phase) * 0.5;
      else if (k === 'stand' && this.spec.sway) this.head.rotation.y = Math.sin(this.t * 0.31 + this.phase) * 0.35;
      return;
    }
    if (this.leader) {
      this._mirror();
      return;
    }

    // Manners: if the visitor stands in the way, wait a moment, then turn
    // round and go back the way you came. "In the way" is judged body to
    // body, since the visitor may be standing on what this walker calls a wall.
    const p = this.root.position;
    const U = AX[this.up];
    const V = AX[playerUp];
    let d = 1e9;
    let ahead = 0;
    _b.set(0, 0, 1).applyQuaternion(this.root.quaternion);
    for (let i = -1; i < this.copies.length; i++) {
      _c.set(playerPos[0] - p.x, playerPos[1] - p.y, playerPos[2] - p.z);
      if (i >= 0) _c.sub(this.copies[i]);
      if (_c.lengthSq() > 16) continue;
      for (let m = 0; m < 3; m++)
        for (let n = 0; n < 3; n++) {
          _a.copy(_c).addScaledVector(V, 0.25 + n * 0.65).addScaledVector(U, -(0.3 + m * 0.6));
          const l = _a.length();
          if (l < d) {
            d = l;
            ahead = l > 1e-4 ? _a.dot(_b) / l : 0;
          }
        }
    }
    // having turned back, keep going for a while whatever happens: a visitor
    // standing across the road is in the way in both directions
    this.resolve = Math.max(0, (this.resolve || 0) - dt);
    const blocked = d < 1.1 && ahead > 0.2 && this.resolve === 0;
    if (blocked) {
      this.wait += dt;
      if (this.wait > 1.0) {
        this.dir = -this.dir;
        this.wait = 0;
        this.hold = true;
        this.resolve = 2.5;
      }
    } else this.wait = Math.max(0, this.wait - dt);
    this.speedScale += ((blocked ? 0 : 1) - this.speedScale) * (1 - Math.exp(-dt * 5));

    const climbing = this.slope > 0.3;
    const L = climbing ? STEP_STAIR : STEP_FLAT;
    const v = this.spec.speed * this.speedScale * (climbing ? 0.62 : 1);
    const ds = v * dt;
    this.s += this.dir * ds;
    if (this.wrap && (this.s >= this.total || this.s < 0)) {
      const sign = this.s < 0 ? -1 : 1;
      this.s -= sign * this.total;
      for (const f of this.feet) for (const q of [f.p, f.a, f.b, f.now]) q.addScaledVector(this.jump, sign);
    } else if (!this.wrap) this.s = ((this.s % this.total) + this.total) % this.total;
    this._place(dt, false);

    // feet
    const moving = this.speedScale > 0.12;
    if (this.hold && moving) {
      // push off: the trailing foot swings first
      this.hold = false;
      this.gf = 0;
      this._beginSwing(L);
    }
    if (!this.hold) {
      this.gf += moving ? ds / L : dt * 1.6;
      while (this.gf >= 1) {
        this.gf -= 1;
        const f = this.feet[this.sw];
        f.p.copy(f.b);
        this.sw = 1 - this.sw;
        this.steps++;
        if (!moving) {
          this.hold = true;
          this.gf = 0;
          break;
        }
        this._beginSwing(L);
      }
    }
    for (let i = 0; i < 2; i++) {
      const f = this.feet[i];
      if (this.hold || i !== this.sw) {
        f.now.copy(f.p);
        continue;
      }
      const t = this.gf;
      const e = t * t * (3 - 2 * t);
      const ha = f.a.dot(U);
      const hb = f.b.dot(U);
      // going up, the foot rises first; going down, it travels first
      const tv = hb > ha + 0.02 ? 1 - (1 - t) * (1 - t) : hb < ha - 0.02 ? t * t : e;
      f.now.lerpVectors(f.a, f.b, e);
      f.now.addScaledVector(U, ha + (hb - ha) * tv + 0.07 * Math.sin(Math.PI * t) - f.now.dot(U));
    }
    this._solve();

    const sw = Math.sin((this.steps + this.gf) * Math.PI) * (this.hold ? 0 : 1);
    const amp = 0.5 * this.speedScale;
    const { armL, armR } = this;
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

  _beginSwing(L) {
    // start with whichever foot is further behind
    _b.set(0, 0, 1).applyQuaternion(this.qTarget);
    const back0 = _a.subVectors(this.feet[0].p, this.root.position).dot(_b);
    const back1 = _a.subVectors(this.feet[1].p, this.root.position).dot(_b);
    if (this.gf === 0 && Math.abs(back0 - back1) > 0.02) this.sw = back0 < back1 ? 0 : 1;
    const f = this.feet[this.sw];
    f.a.copy(f.p);
    // On the flat a foot lands half a step ahead of where the body will be by
    // then. Going upstairs it lands most of a tread ahead, so the body rises
    // over a bent knee; going down it lands under the body, and the knee
    // bends behind.
    const lead = this.rise > 0.3 ? 0.75 : this.rise < -0.3 ? 0.08 : 0.5;
    this._footTarget(this.s + this.dir * L * (lead + 1 - this.gf), this.legs[this.sw].sx, f.b);
    f.onStair = this.lastOnStair;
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

export function curioGeometry(kind) {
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
  return g;
}

export function makeCurio(kind, material) {
  const g = withFinish(curioGeometry(kind), FIN.CURIO);
  const mesh = new THREE.Mesh(g, material);
  mesh.castShadow = true;
  return mesh;
}
