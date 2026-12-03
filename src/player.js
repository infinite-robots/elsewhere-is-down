import * as THREE from 'three';

// ---------------------------------------------------------------------------
// First-person walker with three possible "downs".
//
// Gravity is always along a world axis, so the body is an axis-aligned box
// and collision is the classic clip-per-axis with step-up, just with the
// axes permuted by whichever way is currently up.
//
// Changing gravity happens at seams: edges where a floor of one gravity
// meets a floor of another. The change is a rigid quarter-turn of the whole
// walker about a line parallel to that edge, so the view never jumps: for an
// inside corner the pivot sits where your feet and the wall are equally far
// (your eyes barely move while the room turns); for an outside corner the
// pivot is the edge itself and you tip over it.
// ---------------------------------------------------------------------------

export const BODY = { R: 0.28, H: 1.7, EYE: 1.56, STEP: 0.3 };
const GRAV = 22;
const WALK = 3.0;
const RUN = 5.4;
const TRIG = 0.95;

const _q = new THREE.Quaternion();
const _q2 = new THREE.Quaternion();
const _v = new THREE.Vector3();
const _m = new THREE.Matrix4();
const AXES = [new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, 1)];

export function frameForUp(up) {
  const q = new THREE.Quaternion();
  if (up === 0) q.setFromAxisAngle(AXES[2], -Math.PI / 2);
  else if (up === 2) q.setFromAxisAngle(AXES[0], Math.PI / 2);
  return q;
}

function snapQuat(q) {
  _m.makeRotationFromQuaternion(q);
  const e = _m.elements;
  for (let i = 0; i < 16; i++) e[i] = Math.round(e[i]);
  q.setFromRotationMatrix(_m);
}

const ease = (t) => {
  const s = t * t * (3 - 2 * t);
  return 0.45 * t + 0.55 * s;
};

// Height of the floor under point p for a walker whose up is axis `up`:
// the highest collider top within `above` over p and `reach` under it.
export function groundTop(world, p, up, reach = 1.2, above = 0.45) {
  const a = (up + 1) % 3;
  const b = (up + 2) % 3;
  const bit = 1 << up;
  const cols = world.colliders;
  let best = -Infinity;
  for (let i = 0; i < cols.length; i++) {
    const c = cols[i];
    if (!(c.mask & bit)) continue;
    if (p[a] < c.min[a] - 0.02 || p[a] > c.max[a] + 0.02 || p[b] < c.min[b] - 0.02 || p[b] > c.max[b] + 0.02) continue;
    const top = c.max[up];
    if (top > p[up] + above || top < p[up] - reach) continue;
    if (top > best) best = top;
  }
  return best;
}

export class Player {
  constructor(world) {
    this.world = world;
    this.pos = [0, 0, 0];
    this.vel = [0, 0, 0];
    this.up = 1;
    this.frame = new THREE.Quaternion();
    this.yaw = 0;
    this.pitch = 0;
    this.grounded = false;
    this.trans = null;
    this.cool = 0;
    this.lag = 0;
    this.bobPhase = 0;
    this.stride = 0;
    this.airTime = 0;
    this.near = [];
    this.safe = null;
    this.safeTimer = 0;
    this.events = [];
    this._mn = [0, 0, 0];
    this._mx = [0, 0, 0];
    this.fallStart = null;
    this.speedNow = 0;
    this.teleport(world.spawn.pos, world.spawn.up, world.spawn.yaw);
  }

  teleport(pos, up, yaw = 0, pitch = 0) {
    this.pos = pos.slice();
    this.vel = [0, 0, 0];
    this.up = up;
    this.frame.copy(frameForUp(up));
    this.yaw = yaw;
    this.pitch = pitch;
    this.trans = null;
    this.lag = 0;
    this.grounded = false;
    this.cool = 0.3;
    this.airTime = 0;
  }

  upVec(out) {
    return out.set(0, 1, 0).applyQuaternion(this.frame);
  }

  // forward and right in world space, in the plane of the current floor
  basis(fwd, right) {
    const s = Math.sin(this.yaw);
    const c = Math.cos(this.yaw);
    fwd.set(-s, 0, -c).applyQuaternion(this.frame);
    right.set(c, 0, -s).applyQuaternion(this.frame);
  }

  _aabb() {
    const { R, H } = BODY;
    for (let i = 0; i < 3; i++) {
      if (i === this.up) {
        this._mn[i] = this.pos[i];
        this._mx[i] = this.pos[i] + H;
      } else {
        this._mn[i] = this.pos[i] - R;
        this._mx[i] = this.pos[i] + R;
      }
    }
  }

  _gather() {
    this._aabb();
    const mn = this._mn;
    const mx = this._mx;
    const pad = 1.6;
    const bit = 1 << this.up;
    const out = this.near;
    out.length = 0;
    const cols = this.world.colliders;
    for (let i = 0; i < cols.length; i++) {
      const c = cols[i];
      if (!(c.mask & bit)) continue;
      if (c.max[0] < mn[0] - pad || c.min[0] > mx[0] + pad) continue;
      if (c.max[1] < mn[1] - pad || c.min[1] > mx[1] + pad) continue;
      if (c.max[2] < mn[2] - pad || c.min[2] > mx[2] + pad) continue;
      out.push(c);
    }
  }

  _move(axis, d) {
    if (d === 0) return 0;
    this._aabb();
    const mn = this._mn;
    const mx = this._mx;
    const a1 = (axis + 1) % 3;
    const a2 = (axis + 2) % 3;
    const E = 1e-4;
    let allowed = d;
    const near = this.near;
    for (let i = 0; i < near.length; i++) {
      const c = near[i];
      if (c.max[a1] <= mn[a1] + E || c.min[a1] >= mx[a1] - E) continue;
      if (c.max[a2] <= mn[a2] + E || c.min[a2] >= mx[a2] - E) continue;
      if (d > 0) {
        const gap = c.min[axis] - mx[axis];
        if (gap >= -2e-3 && gap < allowed) allowed = Math.max(0, gap);
      } else {
        const gap = c.max[axis] - mn[axis];
        if (gap <= 2e-3 && gap > allowed) allowed = Math.min(0, gap);
      }
    }
    this.pos[axis] += allowed;
    return allowed;
  }

  _overlaps() {
    this._aabb();
    const mn = this._mn;
    const mx = this._mx;
    const E = 2e-3;
    for (const c of this.near) {
      if (c.max[0] > mn[0] + E && c.min[0] < mx[0] - E && c.max[1] > mn[1] + E && c.min[1] < mx[1] - E && c.max[2] > mn[2] + E && c.min[2] < mx[2] - E) return true;
    }
    return false;
  }

  _unstick() {
    if (!this._overlaps()) return true;
    const base = this.pos.slice();
    const u = this.up;
    const dirs = [];
    for (let i = 0; i < 3; i++) {
      if (i === u) dirs.push([i, 1]);
      else dirs.push([i, 1], [i, -1]);
    }
    for (let step = 1; step <= 16; step++) {
      for (const [ax, sg] of dirs) {
        this.pos = base.slice();
        this.pos[ax] += sg * step * 0.05;
        if (!this._overlaps()) return true;
      }
    }
    this.pos = base;
    return false;
  }

  update(dt, input) {
    this.events.length = 0;
    this.cool = Math.max(0, this.cool - dt);

    // look
    this.yaw -= input.lookX;
    this.pitch = Math.max(-1.5, Math.min(1.5, this.pitch - input.lookY));

    if (this.trans) {
      this._updateTransition(dt);
      this.lag *= Math.exp(-dt * 12);
      return;
    }

    let remaining = Math.min(dt, 0.1);
    while (remaining > 1e-6) {
      const h = Math.min(remaining, 1 / 60);
      this._step(h, input);
      remaining -= h;
      if (this.trans) break;
    }
  }

  _step(dt, input) {
    const u = this.up;
    const t1 = (u + 1) % 3;
    const t2 = (u + 2) % 3;
    const fwd = _v;
    const right = new THREE.Vector3();
    this.basis(fwd, right);
    let wx = fwd.x * input.moveY + right.x * input.moveX;
    let wy = fwd.y * input.moveY + right.y * input.moveX;
    let wz = fwd.z * input.moveY + right.z * input.moveX;
    const wl = Math.hypot(wx, wy, wz);
    if (wl > 1) {
      wx /= wl;
      wy /= wl;
      wz /= wl;
    }
    const wish = [wx, wy, wz];
    const speed = input.run ? RUN : WALK;
    const acc = 1 - Math.exp(-dt * (this.grounded ? 13 : 2.5));
    this.vel[t1] += (wish[t1] * speed - this.vel[t1]) * acc;
    this.vel[t2] += (wish[t2] * speed - this.vel[t2]) * acc;

    this._gather();
    const wasGrounded = this.grounded;
    const u0 = this.pos[u];

    for (const t of Math.abs(this.vel[t1]) > Math.abs(this.vel[t2]) ? [t1, t2] : [t2, t1]) {
      const want = this.vel[t] * dt;
      if (want === 0) continue;
      const got = this._move(t, want);
      if (Math.abs(got) < Math.abs(want) - 1e-7) {
        let stepped = false;
        if (wasGrounded) stepped = this._tryStep(t, want - got);
        if (!stepped) this.vel[t] = 0;
      }
    }

    this.vel[u] = Math.max(-34, this.vel[u] - GRAV * dt);
    const dz = this.vel[u] * dt;
    const m = this._move(u, dz);
    this.grounded = false;
    if (dz < 0 && m > dz + 1e-9) {
      if (this.vel[u] < -9) this.events.push({ type: 'land', hard: Math.min(1, -this.vel[u] / 20) });
      this.grounded = true;
      this.vel[u] = 0;
    } else if (dz > 0 && m < dz) {
      this.vel[u] = 0;
    }
    if (wasGrounded && !this.grounded && this.vel[u] <= 0) {
      // keep feet on descending stairs
      const reach = BODY.STEP + 0.03;
      const d = this._move(u, -reach);
      if (d > -reach + 1e-6) {
        this.grounded = true;
        this.vel[u] = 0;
      } else {
        this.pos[u] -= d;
      }
    }

    if (wasGrounded && this.grounded) {
      this.lag -= this.pos[u] - u0;
      this.lag = Math.max(-0.5, Math.min(0.5, this.lag));
    }
    this.lag *= Math.exp(-dt * 12);

    const sp = Math.hypot(this.vel[t1], this.vel[t2]);
    this.speedNow = sp;
    if (this.grounded) {
      this.airTime = 0;
      this.stride += sp * dt;
      this.bobPhase += sp * dt * 4.2;
      const strideLen = input.run ? 1.05 : 0.78;
      if (this.stride > strideLen) {
        this.stride = 0;
        this.events.push({ type: 'step', up: u });
      }
      this.safeTimer += dt;
      if (this.safeTimer > 0.4) {
        this.safeTimer = 0;
        this.safe = { pos: this.pos.slice(), up: u, frame: this.frame.clone(), yaw: this.yaw };
      }
    } else {
      this.airTime += dt;
    }

    // out of the world, or falling forever: put the walker back
    const b = this.world.bounds;
    let lost = this.airTime > 7;
    for (let i = 0; i < 3; i++) if (this.pos[i] < b.min[i] || this.pos[i] > b.max[i]) lost = true;
    if (lost) this.respawn();

    // seamless rooms: stepping into a warp volume moves the walker to the
    // matching point of an identical copy of the same place
    const warps = this.world.warps;
    for (let i = 0; i < warps.length; i++) {
      const w = warps[i];
      const p = this.pos;
      if (p[0] < w.min[0] || p[0] >= w.max[0] || p[1] < w.min[1] || p[1] >= w.max[1] || p[2] < w.min[2] || p[2] >= w.max[2]) continue;
      p[0] += w.delta[0];
      p[1] += w.delta[1];
      p[2] += w.delta[2];
      this.safeTimer = 0;
      this.events.push({ type: 'warp', name: w.name });
      break;
    }

    if (this.grounded && this.cool <= 0) this._checkSeams(wish);
  }

  respawn() {
    const s = this.safe;
    if (s) {
      this.pos = s.pos.slice();
      this.up = s.up;
      this.frame.copy(s.frame);
      this.yaw = s.yaw;
    } else {
      const sp = this.world.spawn;
      this.teleport(sp.pos, sp.up, sp.yaw);
    }
    this.vel = [0, 0, 0];
    this.airTime = 0;
    this.trans = null;
    this.events.push({ type: 'respawn' });
  }

  _tryStep(t, rem) {
    const u = this.up;
    const save = this.pos.slice();
    const lift = this._move(u, BODY.STEP);
    if (lift <= 1e-6) {
      this.pos = save;
      return false;
    }
    const m = this._move(t, rem);
    if (Math.abs(m) < 1e-5) {
      this.pos = save;
      return false;
    }
    this._move(u, -lift);
    return true;
  }

  _checkSeams(wish) {
    const { R } = BODY;
    const seams = this.world.seams;
    for (let i = 0; i < seams.length; i++) {
      const s = seams[i];
      let own, other, ownC, otherC;
      if (this.up === s.A) {
        own = s.A;
        other = s.B;
        ownC = s.a0;
        otherC = s.b0;
      } else if (this.up === s.B) {
        own = s.B;
        other = s.A;
        ownC = s.b0;
        otherC = s.a0;
      } else continue;
      const c = this.pos[s.C];
      if (c < s.c0 + R * 0.6 || c > s.c1 - R * 0.6) continue;
      const a = this.pos[own] - ownC;
      if (Math.abs(a) > 0.3) continue;
      const b = this.pos[other] - otherC;
      if (s.type === 'concave') {
        if (b < 0 || b > TRIG) continue;
        const toward = Math.max(-this.vel[other] / WALK, -wish[other]);
        if (toward < 0.35) continue;
        const d = Math.max(R + 0.05, Math.min(TRIG, b));
        const pivot = this.pos.slice();
        pivot[own] = this.pos[own] + d;
        pivot[other] = otherC + d;
        this._beginTransition(own, other, pivot, otherC, 0.82, s);
        return;
      } else {
        if (b < 0.03 || b > R + 0.12) continue;
        const away = Math.max(this.vel[other] / WALK, wish[other]);
        if (away < 0.3) continue;
        const pivot = this.pos.slice();
        pivot[own] = ownC;
        pivot[other] = otherC;
        this._beginTransition(own, other, pivot, otherC, 1.0, s);
        return;
      }
    }
  }

  _beginTransition(from, to, pivot, planeCoord, dur, seam) {
    const axis = new THREE.Vector3().crossVectors(AXES[from], AXES[to]);
    this.trans = {
      from,
      to,
      axis,
      pivot: new THREE.Vector3(pivot[0], pivot[1], pivot[2]),
      pos0: new THREE.Vector3(this.pos[0], this.pos[1], this.pos[2]),
      frame0: this.frame.clone(),
      t: 0,
      dur,
      planeCoord,
      seam,
    };
    this.events.push({ type: 'turn-start', from, to, kind: seam.type, dur });
  }

  _updateTransition(dt) {
    const tr = this.trans;
    tr.t = Math.min(1, tr.t + dt / tr.dur);
    const ang = ease(tr.t) * Math.PI * 0.5;
    _q.setFromAxisAngle(tr.axis, ang);
    _v.copy(tr.pos0).sub(tr.pivot).applyQuaternion(_q).add(tr.pivot);
    this.pos[0] = _v.x;
    this.pos[1] = _v.y;
    this.pos[2] = _v.z;
    this.frame.copy(_q).multiply(tr.frame0);
    if (tr.t >= 1) {
      snapQuat(this.frame);
      this.pos[tr.to] = tr.planeCoord;
      // carry momentum through the turn
      _q2.setFromAxisAngle(tr.axis, Math.PI * 0.5);
      _v.set(this.vel[0], this.vel[1], this.vel[2]).applyQuaternion(_q2);
      this.vel = [_v.x, _v.y, _v.z];
      this.vel[tr.to] = 0;
      const from = tr.from;
      this.up = tr.to;
      this.trans = null;
      this.cool = 0.35;
      this.grounded = true;
      this.airTime = 0;
      this._gather();
      this._unstick();
      this.events.push({ type: 'turn-end', from, to: this.up });
    }
  }

  // Camera pose: eye position and orientation.
  applyTo(camera) {
    const up = this.upVec(new THREE.Vector3());
    const bob = this.trans ? 0 : Math.sin(this.bobPhase) * 0.018 * Math.min(1, this.speedNow / WALK);
    const h = BODY.EYE + this.lag + bob;
    camera.position.set(this.pos[0] + up.x * h, this.pos[1] + up.y * h, this.pos[2] + up.z * h);
    _q.setFromAxisAngle(AXES[1], this.yaw);
    _q2.setFromAxisAngle(AXES[0], this.pitch);
    camera.quaternion.copy(this.frame).multiply(_q).multiply(_q2);
  }
}
