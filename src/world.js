import * as THREE from 'three';
import { Geo, FIN, permPoint, basisFrom, archSpandrelGeometry, rectMinus, tribarPieces, plateGeometry } from './geom.js';
import { buildRooms } from './rooms.js';

// ---------------------------------------------------------------------------
// The house. A cube hall of side L whose three "floor" faces are the planes
// x = 0, y = 0 and z = 0. Each is the ground for one gravity (up = +X, +Y, +Z)
// and a wall for the other two. Everything below is written for the walker
// whose up is +Y, then stamped three times through the rotation
// (x,y,z) -> (z,x,y), so each gravity gets the same bones with its own garden.
//
// Each floor also has one marked door, low in its far wall, to a room built
// around an illusion (rooms.js). Each of those rooms holds one bar of the
// triangle that unlocks the way out, the great door under the first gallery.
// ---------------------------------------------------------------------------

export const L = 20;
const T = 0.6; // shell thickness
const S = 0.25; // stair rise = run, so every riser is another walker's tread

export const GRAVITY_NAMES = ['X', 'Y', 'Z'];

export function buildWorld() {
  const W = {
    L,
    colliders: [],
    seams: [],
    figures: [],
    curios: [],
    belvederes: [],
    warps: [], // volumes that move the walker between identical copies of a place
    pieces: [], // the three bars of the triangle
    indoor: [], // boxes where the open air cannot be heard
    marks: {}, // named boxes the game reacts to
    exit: null,
    ames: null,
    wheel: null,
    fall: null,
    geo: {
      inner: new Geo(), // casts and receives shadow
      shell: new Geo(), // the three floors: receive only
      ceil: [new Geo(), new Geo(), new Geo()], // far walls, hidden in the exterior view
      out: new Geo(), // gardens
      high: new Geo(), // studies and overlooks hanging off the outside
      decal: new Geo(), // carpets
      fine: new Geo(), // balusters: too thin to cast a clean shadow
      court: new Geo(), // the waterfall court
      water: new Geo(),
      indoor: new Geo(), // passages and interiors the sun never reaches
      towerUp: new Geo(), // the mill tower's upper room, built where the lower one stands
      penrose: new Geo(), // one turn of the endless stair, drawn three times
      penroseEnds: new Geo(),
      ames: new Geo(), // the room that is not the shape it seems
      margin: new Geo(), // what lies outside the picture
    },
    // facing the way out, which is locked
    spawn: { pos: [14, 0, 13.4], up: 1, yaw: Math.PI },
  };
  const allGeos = () => Object.values(W.geo).flat();

  let k = 0;
  const P = (p) => permPoint(p, k);
  const AX = (a) => (a + k) % 3;

  const solid = (min, max, mask = 7) => {
    let m = 0;
    for (let g = 0; g < 3; g++) if (mask & (1 << g)) m |= 1 << AX(g);
    W.colliders.push({ min: P(min), max: P(max), mask: m });
  };
  const block = (geo, min, max, fin, collide = true) => {
    geo.box(min, max, fin);
    if (collide) solid(min, max);
  };
  const seam = (s) => {
    W.seams.push({
      type: s.type,
      A: AX(s.A),
      B: AX(s.B),
      C: AX(s.C),
      a0: s.a0,
      b0: s.b0,
      c0: s.c0,
      c1: s.c1,
      name: s.name + ':' + k,
    });
  };

  // --- stairs --------------------------------------------------------------
  // Treads face +U. The flight leaves a landing edge at (D = d0, U = u0) and
  // descends along sign * D for n risers. Rails are slanted so they serve
  // both walkers who share the flight.
  function stairs(geo, o) {
    const { U, D, sign, d0, u0, n, Wd, w0, w1, th = 0.5, uMin = -1e9, fin = FIN.STONE } = o;
    const mk = (d, u, w) => {
      const p = [0, 0, 0];
      p[D] = d;
      p[U] = u;
      p[Wd] = w;
      return p;
    };
    for (let j = 1; j < n; j++) {
      const da = d0 + sign * (j - 1) * S;
      const db = d0 + sign * j * S;
      const top = u0 - j * S;
      const bot = Math.max(top - th, uMin);
      const min = mk(Math.min(da, db), bot, w0);
      const max = mk(Math.max(da, db), top, w1);
      block(geo, min, max, fin);
    }
    const eD = [0, 0, 0];
    eD[D] = sign;
    const eU = [0, 0, 0];
    eU[U] = 1;
    const r = Math.SQRT1_2;
    const e1 = [r * (eD[0] - eU[0]), r * (eD[1] - eU[1]), r * (eD[2] - eU[2])];
    const e2 = [r * (eD[0] + eU[0]), r * (eD[1] + eU[1]), r * (eD[2] + eU[2])];
    const e3 = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
    const basis = basisFrom(e1, e2, e3);
    const dEnd = d0 + sign * n * S;
    for (const side of ['lo', 'hi']) {
      const rail = o.rails && o.rails[side];
      if (!rail) continue;
      const gap = rail.gap || 0;
      const w = side === 'lo' ? w0 + 0.05 : w1 - 0.05;
      const last = n - 1 - gap;
      // collision: one square panel per step forms a slanted band
      for (let j = 1; j <= last; j++) {
        const da = d0 + sign * (j - 1) * S;
        let db = d0 + sign * (j * S + 0.9);
        if (sign > 0) db = Math.min(db, dEnd);
        else db = Math.max(db, dEnd);
        const top = u0 - j * S;
        const min = mk(Math.min(da, db), Math.max(top - S, uMin), w - 0.04);
        const max = mk(Math.max(da, db), top + 0.9, w + 0.04);
        solid(min, max);
      }
      // visuals
      const H = 0.64;
      const nose = (t) => mk(d0 + sign * t, u0 - t, w);
      const off = (p, h) => [p[0] + e2[0] * h, p[1] + e2[1] * h, p[2] + e2[2] * h];
      const tA = 0.1;
      const tB = last * S + 0.2;
      const mid = off(nose((tA + tB) / 2), H);
      geo.obox(mid, [((tB - tA) * Math.SQRT2) / 2, 0.04, 0.045], basis, FIN.WOOD);
      geo.obox(off(nose((tA + tB) / 2), 0.1), [((tB - tA) * Math.SQRT2) / 2, 0.025, 0.03], basis, FIN.WOOD);
      for (let j = 0; j <= last; j++) {
        const t = j * S + 0.125;
        if (t > tB) break;
        const isPost = j === 0 || j === last || j % 8 === 0;
        (isPost ? geo : W.geo.fine).obox(off(nose(t), H / 2), [isPost ? 0.045 : 0.016, H / 2, isPost ? 0.045 : 0.016], basis, FIN.WOOD);
      }
    }
  }

  // Level balustrade along `axis` from a to a+len at the given corner.
  function balustrade(geo, o) {
    const { axis, from, to, at, up = 1, h = 1.0 } = o; // at: point with coords on the other axes
    const mk = (t, u, thick) => {
      const p = at.slice();
      p[axis] = t;
      p[up] += u;
      return p;
    };
    const other = 3 - axis - up;
    const lo = at.slice();
    lo[axis] = from;
    const hi = at.slice();
    hi[axis] = to;
    hi[up] += h;
    lo[other] -= 0.04;
    hi[other] += 0.04;
    solid(lo, hi);
    // top rail
    const r0 = mk(from, h - 0.07);
    const r1 = mk(to, h);
    r0[other] -= 0.06;
    r1[other] += 0.06;
    geo.box(r0, r1, FIN.WOOD);
    const b0 = mk(from, 0.0);
    const b1 = mk(to, 0.06);
    b0[other] -= 0.04;
    b1[other] += 0.04;
    geo.box(b0, b1, FIN.STONE);
    const count = Math.max(1, Math.round((to - from) / 0.22));
    for (let i = 0; i <= count; i++) {
      const t = from + ((to - from) * i) / count;
      const post = i === 0 || i === count || i % 9 === 0;
      const hw = post ? 0.05 : 0.018;
      const p0 = mk(t - hw, 0.06);
      const p1 = mk(t + hw, h - 0.07);
      p0[other] -= hw;
      p1[other] += hw;
      (post ? geo : W.geo.fine).box(p0, p1, post ? FIN.STONE : FIN.WOOD);
    }
  }

  // Arched top for a rectangular opening. u/v axes span the wall, t is depth.
  function archTop(geo, o) {
    const { uAx, vAx, u0, u1, vs, tAx, t0, t1, fin } = o;
    const eu = [0, 0, 0];
    eu[uAx] = 1;
    const ev = [0, 0, 0];
    ev[vAx] = 1;
    const et = [eu[1] * ev[2] - eu[2] * ev[1], eu[2] * ev[0] - eu[0] * ev[2], eu[0] * ev[1] - eu[1] * ev[0]];
    const sgn = et[tAx];
    const g = archSpandrelGeometry(u0, u1, vs, sgn > 0 ? t0 : -t1, sgn > 0 ? t1 : -t0);
    geo.add(g, basisFrom(eu, ev, et), fin);
    g.dispose();
    const lo = [0, 0, 0];
    const hi = [0, 0, 0];
    lo[uAx] = u0;
    hi[uAx] = u1;
    lo[vAx] = vs;
    hi[vAx] = vs + (u1 - u0) / 2;
    lo[tAx] = t0;
    hi[tAx] = t1;
    solid(lo, hi);
  }

  const carpet = (min, max) => W.geo.decal.box(min, max, FIN.RUNNER);

  // ---- trees and garden furniture ----------------------------------------
  // foliage blobs are knobbly rather than round
  const ico = new THREE.IcosahedronGeometry(1, 2);
  {
    const pos = ico.attributes.position;
    const v = new THREE.Vector3();
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i);
      const b = 1 + 0.1 * Math.sin(v.x * 5.1 + v.y * 3.3) + 0.08 * Math.sin(v.y * 6.7 - v.z * 4.9) + 0.07 * Math.sin(v.z * 8.3 + v.x * 2.1);
      pos.setXYZ(i, v.x * b, v.y * b, v.z * b);
    }
  }
  const cone = new THREE.ConeGeometry(1, 1, 10, 3);
  const cyl = new THREE.CylinderGeometry(1, 1, 1, 10, 1);
  const M = (px, py, pz, sx, sy, sz) => new THREE.Matrix4().compose(new THREE.Vector3(px, py, pz), new THREE.Quaternion(), new THREE.Vector3(sx, sy, sz));
  let seedN = 7;
  const rnd = () => {
    seedN = (seedN * 16807) % 2147483647;
    return seedN / 2147483647;
  };

  function roundTree(geo, x, y, z, h = 3.4, r = 1.3) {
    geo.add(cyl, M(x, y + h * 0.3, z, 0.11, h * 0.6, 0.11), FIN.WOOD);
    for (let i = 0; i < 6; i++) {
      const a = rnd() * Math.PI * 2;
      const rr = i === 0 ? 0 : r * 0.55;
      const s = r * (0.62 + rnd() * 0.3);
      geo.add(ico, M(x + Math.cos(a) * rr, y + h * 0.72 + (rnd() - 0.4) * r * 0.7, z + Math.sin(a) * rr, s, s * 0.9, s), FIN.FOLIAGE);
    }
    solid([x - 0.14, y, z - 0.14], [x + 0.14, y + h, z + 0.14]);
  }
  function cypress(geo, x, y, z, h = 4.6, r = 0.55) {
    geo.add(cyl, M(x, y + 0.3, z, 0.09, 0.6, 0.09), FIN.WOOD);
    geo.add(cone, M(x, y + 0.5 + h / 2, z, r, h, r), FIN.FOLIAGE);
    geo.add(ico, M(x, y + 1.3, z, r * 0.95, 1.1, r * 0.95), FIN.FOLIAGE);
    solid([x - 0.3, y, z - 0.3], [x + 0.3, y + h * 0.7, z + 0.3]);
  }
  function hedge(geo, min, max) {
    geo.box(min, max, FIN.FOLIAGE);
    solid(min, max);
  }
  function pot(geo, x, y, z, s = 1) {
    geo.add(new THREE.CylinderGeometry(0.3 * s, 0.2 * s, 0.5 * s, 10), M(x, y + 0.25 * s, z, 1, 1, 1), FIN.STONE);
    geo.add(ico, M(x, y + 0.78 * s, z, 0.36 * s, 0.34 * s, 0.36 * s), FIN.FOLIAGE);
    solid([x - 0.25 * s, y, z - 0.25 * s], [x + 0.25 * s, y + 0.9 * s, z + 0.25 * s]);
  }
  function bench(geo, x, y, z, alongX = true) {
    const hx = alongX ? 0.8 : 0.24;
    const hz = alongX ? 0.24 : 0.8;
    geo.box([x - hx, y + 0.4, z - hz], [x + hx, y + 0.48, z + hz], FIN.STONE);
    const lx = alongX ? 0.6 : 0;
    const lz = alongX ? 0 : 0.6;
    geo.box([x - lx - 0.08, y, z - lz - 0.08 - (alongX ? 0.1 : 0)], [x - lx + 0.08, y + 0.4, z - lz + 0.08 + (alongX ? 0.1 : 0)], FIN.STONE);
    geo.box([x + lx - 0.08, y, z + lz - 0.08 - (alongX ? 0.1 : 0)], [x + lx + 0.08, y + 0.4, z + lz + 0.08 + (alongX ? 0.1 : 0)], FIN.STONE);
    solid([x - hx, y, z - hz], [x + hx, y + 0.48, z + hz]);
  }
  function table(geo, x, y, z, w = 1.6, d = 1.0, h = 0.78) {
    geo.box([x - w / 2, y + h - 0.06, z - d / 2], [x + w / 2, y + h, z + d / 2], FIN.WOOD);
    for (const sx of [-1, 1])
      for (const sz of [-1, 1]) {
        const cx = x + sx * (w / 2 - 0.1);
        const cz = z + sz * (d / 2 - 0.1);
        geo.box([cx - 0.04, y, cz - 0.04], [cx + 0.04, y + h - 0.06, cz + 0.04], FIN.WOOD);
      }
    solid([x - w / 2, y, z - d / 2], [x + w / 2, y + h, z + d / 2]);
  }
  function column(geo, x, y0, y1, z, r = 0.2) {
    geo.add(new THREE.CylinderGeometry(r * 0.86, r, y1 - y0 - 0.5, 14), M(x, (y0 + y1) / 2, z, 1, 1, 1), FIN.STONE);
    geo.box([x - r * 1.5, y0, z - r * 1.5], [x + r * 1.5, y0 + 0.25, z + r * 1.5], FIN.STONE);
    geo.box([x - r * 1.5, y1 - 0.25, z - r * 1.5], [x + r * 1.5, y1, z + r * 1.5], FIN.STONE);
    solid([x - r, y0, z - r], [x + r, y1, z + r]);
  }

  const figure = (f) => {
    W.figures.push({
      ...f,
      up: AX(f.up),
      path: f.path ? f.path.map(P) : undefined,
      pos: f.pos ? P(f.pos) : undefined,
      face: f.face ? P(f.face) : undefined,
    });
  };

  const setK = (kk) => {
    k = kk;
    for (const g of allGeos()) g.setPerm(k);
  };
  const bars = tribarPieces(0.78);
  const PIECE_OF = [0, 2, 1]; // which bar each floor's room holds

  // =========================================================================
  for (let kk = 0; kk < 3; kk++) {
    setK(kk);
    const G = W.geo;
    const ceil = G.ceil[k];

    // ---- shell ------------------------------------------------------------
    block(G.shell, [-T, -T, -T], [L + T, 0, L + T], FIN.FLOOR);

    // Far wall x = L. It carries this walker's garden arch and overlook door,
    // plus the study door of the walker whose gallery runs along it.
    {
      const holes = [
        { u0: 0, u1: 3.2, v0: 12.8, v1: 15.2 }, // garden arch (u = y, v = z)
        { u0: 7, u1: 9.2, v0: 18.0, v1: 19.4 }, // overlook door
        { u0: 13.0, u1: 14.4, v0: 7, v1: 9.2 }, // next walker's study door
        { u0: 0, u1: 2.8, v0: 3.2, v1: 4.8 }, // the marked door to this floor's strange room
      ];
      // the way out, under the first walker's gallery
      if (k === 2) holes.push({ u0: 13.0, u1: 15.0, v0: 0, v1: 3.0 });
      for (const r of rectMinus({ u0: -T, u1: L + T, v0: -T, v1: L + T }, holes)) {
        block(ceil, [L, r.u0, r.v0], [L + T, r.u1, r.v1], FIN.SHELL);
      }
      archTop(ceil, { uAx: 2, vAx: 1, u0: 12.8, u1: 15.2, vs: 2.0, tAx: 0, t0: L, t1: L + T, fin: FIN.SHELL });
      // a moulding around the garden arch
      ceil.box([L - 0.12, 0, 12.5], [L, 2.0, 12.8], FIN.STONE);
      ceil.box([L - 0.12, 0, 15.2], [L, 2.0, 15.5], FIN.STONE);
      solid([L - 0.12, 0, 12.5], [L, 2.0, 12.8]);
      solid([L - 0.12, 0, 15.2], [L, 2.0, 15.5]);
      ceil.box([L - 0.16, 2.0, 12.44], [L, 2.14, 12.86], FIN.STONE);
      ceil.box([L - 0.16, 2.0, 15.14], [L, 2.14, 15.56], FIN.STONE);

      // the marked door: arch, jambs, and over it a tablet showing which bar
      // of the triangle lies beyond
      archTop(ceil, { uAx: 2, vAx: 1, u0: 3.2, u1: 4.8, vs: 2.0, tAx: 0, t0: L, t1: L + T, fin: FIN.SHELL });
      for (const z of [2.98, 4.8]) {
        ceil.box([L - 0.1, 0, z], [L, 2.0, z + 0.22], FIN.STONE);
        solid([L - 0.1, 0, z], [L, 2.0, z + 0.22]);
        ceil.box([L - 0.14, 2.0, z - 0.05], [L, 2.12, z + 0.27], FIN.STONE);
      }
      ceil.box([L - 0.07, 3.05, 3.38], [L, 4.12, 4.62], FIN.STONE);
      ceil.box([L - 0.1, 2.99, 3.32], [L, 3.05, 4.68], FIN.STONE);
      const face = basisFrom([0, 0, 1], [0, 1, 0], [-1, 0, 0]).setPosition(L - 0.08, 3.5, 4.0);
      bars.forEach((pts, i) => ceil.add(plateGeometry(pts, 0.024, i === PIECE_OF[k] ? FIN.FIGURE_DARK : FIN.PLASTER), face, i === PIECE_OF[k] ? FIN.FIGURE_DARK : FIN.PLASTER));
    }

    // ---- the knot: three chevron stairs meeting in a cube corner -----------
    block(G.inner, [3.5, 3.5, 3.5], [6, 4, 6], FIN.FLOOR);
    stairs(G.inner, { U: 1, D: 0, sign: 1, d0: 6, u0: 4, n: 16, Wd: 2, w0: 4, w1: 6, th: 0.5, uMin: 0, rails: { lo: {}, hi: { gap: 4 } } });
    stairs(G.inner, { U: 1, D: 2, sign: 1, d0: 6, u0: 4, n: 16, Wd: 0, w0: 4, w1: 6, th: 0.5, uMin: 0, rails: { lo: {}, hi: { gap: 4 } } });
    seam({ type: 'concave', A: 1, a0: 4, B: 0, b0: 4, C: 2, c0: 4.1, c1: 5.9, name: 'knot' });
    carpet([4, 4, 4.6], [5.7, 4.012, 5.4]);
    carpet([4, 4, 4.6], [4.012, 5.7, 5.4]);

    // fins: a wall beside each stair foot whose face is the other walker's balcony
    block(G.inner, [9.7, 0, 6], [10, 3, 8], FIN.STONE);
    block(G.inner, [9.6, 2.9, 5.9], [10.9, 3.06, 8.1], FIN.STONE);
    block(G.inner, [10, 0, 7.9], [10.9, 2.9, 8.0], FIN.STONE);
    // the carpet keeps to the far half, so the half by the stair stays an
    // ordinary balcony from which the other walker can board the flight
    seam({ type: 'concave', A: 1, a0: 0, B: 0, b0: 10, C: 2, c0: 6.85, c1: 7.85, name: 'finA' });
    carpet([10, 0, 6.95], [12.4, 0.012, 7.75]);
    carpet([10, 0, 6.95], [10.012, 2.5, 7.75]);

    block(G.inner, [6, 0, 9.7], [8, 3, 10], FIN.STONE);
    block(G.inner, [5.9, 2.9, 9.6], [8.1, 3.06, 10.9], FIN.STONE);
    block(G.inner, [7.9, 0, 10], [8.0, 2.9, 10.9], FIN.STONE);
    seam({ type: 'concave', A: 1, a0: 0, B: 2, b0: 10, C: 0, c0: 6.85, c1: 7.85, name: 'finB' });
    carpet([6.95, 0, 10], [7.75, 0.012, 12.4]);
    carpet([6.95, 0, 10], [7.75, 2.5, 10.012]);

    // ---- where the great floors meet ---------------------------------------
    seam({ type: 'concave', A: 1, a0: 0, B: 0, b0: 0, C: 2, c0: 12.3, c1: 15.7, name: 'base' });
    carpet([0, 0, 13.4], [3.4, 0.012, 14.6]);
    carpet([0, 0, 13.4], [0.012, 3.4, 14.6]);
    // skirting blocks flank the crossing so it reads as a threshold
    block(G.inner, [0, 0, 12.0], [0.45, 0.45, 12.3], FIN.STONE);
    block(G.inner, [0, 0, 15.7], [0.45, 0.45, 16.0], FIN.STONE);

    // ---- tower: its walls are roads, its roof a belvedere ------------------
    {
      const x0 = 12.4, x1 = 15.4, z0 = 5, z1 = 8, top = 13;
      block(G.inner, [x0, 0, z0], [x1, top, z1], FIN.FLOOR);
      seam({ type: 'concave', A: 1, a0: 0, B: 0, b0: x1, C: 2, c0: z0 + 0.3, c1: z1 - 0.3, name: 'towerBaseX' });
      seam({ type: 'concave', A: 1, a0: 0, B: 2, b0: z1, C: 0, c0: x0 + 0.3, c1: x1 - 0.3, name: 'towerBaseZ' });
      seam({ type: 'convex', A: 1, a0: top, B: 0, b0: x1, C: 2, c0: z0 + 0.3, c1: z1 - 0.3, name: 'towerTopX' });
      seam({ type: 'convex', A: 1, a0: top, B: 2, b0: z1, C: 0, c0: x0 + 0.3, c1: x1 - 0.3, name: 'towerTopZ' });
      carpet([x1, 0, 6], [x1 + 2.6, 0.012, 7]);
      carpet([x1, 0, 6], [x1 + 0.012, top, 7]);
      carpet([x1 - 1.8, top, 6], [x1, top + 0.012, 7]);
      carpet([x0 + 1, 0, z1], [x0 + 2, 0.012, z1 + 2.6]);
      carpet([x0 + 1, 0, z1], [x0 + 2, top, z1 + 0.012]);
      carpet([x0 + 1, top, z1 - 1.8], [x0 + 2, top + 0.012, z1]);
      block(G.inner, [x0, top, z0], [x0 + 0.14, top + 0.95, z1], FIN.STONE);
      block(G.inner, [x0 + 0.14, top, z0], [x1, top + 0.95, z0 + 0.14], FIN.STONE);
      // the belvedere's finial
      block(G.inner, [x0 + 0.3, top, z0 + 0.3], [x0 + 0.9, top + 0.5, z0 + 0.9], FIN.STONE);
      G.inner.add(new THREE.OctahedronGeometry(0.36, 0), M(x0 + 0.6, top + 1.05, z0 + 0.6, 1, 1.5, 1), FIN.CURIO);
      W.belvederes.push({ min: P([x0 + 0.1, top - 0.1, z0 + 0.1]), max: P([x1, top + 1, z1]), up: AX(1), k });
    }

    // ---- gallery along the far wall z = L ----------------------------------
    block(G.inner, [8, 6.7, 17.6], [20, 7, 20], FIN.FLOOR);
    stairs(G.inner, { U: 1, D: 0, sign: -1, d0: 8, u0: 7, n: 28, Wd: 2, w0: 18.4, w1: 20, th: 0.6, uMin: 0, rails: { lo: {} } });
    balustrade(G.inner, { axis: 0, from: 8.0, to: 20, at: [0, 7, 17.66] });
    balustrade(G.inner, { axis: 2, from: 17.6, to: 18.4, at: [8.06, 7, 0] });
    for (const cx of [9.5, 12.5, 15.5, 18.5]) column(G.inner, cx, 0, 6.7, 17.9, 0.21);
    for (const [a, b] of [
      [9.5, 12.5],
      [12.5, 15.5],
      [15.5, 18.5],
    ]) {
      archTop(G.inner, { uAx: 0, vAx: 1, u0: a + 0.2, u1: b - 0.2, vs: 5.25, tAx: 2, t0: 17.75, t1: 18.05, fin: FIN.PLASTER });
      G.inner.box([a + 0.2, 6.55, 17.75], [b - 0.2, 6.7, 18.05], FIN.PLASTER);
    }
    // overlook balcony outside the far wall x = L
    block(G.high, [20.6, 6.7, 17.2], [23, 7, 20.2], FIN.STONE);
    balustrade(G.high, { axis: 2, from: 17.2, to: 20.2, at: [22.94, 7, 0] });
    balustrade(G.high, { axis: 0, from: 20.6, to: 23, at: [0, 7, 17.26] });
    balustrade(G.high, { axis: 0, from: 20.6, to: 23, at: [0, 7, 20.14] });
    G.high.box([20.6, 6.2, 17.6], [20.9, 6.7, 17.9], FIN.STONE);
    G.high.box([20.6, 6.2, 19.5], [20.9, 6.7, 19.8], FIN.STONE);

    // study behind the far wall z = L
    {
      const x0 = 11.5, x1 = 16, y0 = 7, y1 = 10, z0 = 20.6, z1 = 25;
      block(G.high, [x0 - 0.3, y0 - 0.3, z0], [x1 + 0.3, y0, z1 + 0.3], FIN.WOOD);
      block(G.high, [x0 - 0.3, y1, z0], [x1 + 0.3, y1 + 0.3, z1 + 0.3], FIN.PLASTER);
      block(G.high, [x0 - 0.3, y0, z0], [x0, y1, z1 + 0.3], FIN.PLASTER);
      block(G.high, [x1, y0, z0], [x1 + 0.3, y1, z1 + 0.3], FIN.PLASTER);
      const win = { u0: 13.0, u1: 14.5, v0: 8.0, v1: 9.45 };
      for (const r of rectMinus({ u0: x0, u1: x1, v0: y0, v1: y1 }, [win])) {
        block(G.high, [r.u0, r.v0, z1], [r.u1, r.v1, z1 + 0.3], FIN.PLASTER);
      }
      archTop(G.high, { uAx: 0, vAx: 1, u0: 13.0, u1: 14.5, vs: 8.7, tAx: 2, t0: z1, t1: z1 + 0.3, fin: FIN.PLASTER });
      solid([13.0, 8.0, z1 + 0.1], [14.5, 9.45, z1 + 0.2]);
      G.high.box([12.9, 7.9, z1 - 0.1], [14.6, 8.0, z1 + 0.4], FIN.STONE);
      table(G.high, 13.75, y0, 23.4, 1.7, 0.9);
      // shelves with books
      block(G.high, [x0, y0, 21.4], [x0 + 0.35, y0 + 2.1, 24.2], FIN.WOOD);
      for (let i = 0; i < 4; i++) {
        let z = 21.5;
        while (z < 24.0) {
          const w = 0.06 + rnd() * 0.1;
          const h = 0.26 + rnd() * 0.14;
          G.high.box([x0 + 0.35, y0 + 0.12 + i * 0.5, z], [x0 + 0.42, y0 + 0.12 + i * 0.5 + h, z + w], rnd() > 0.5 ? FIN.PLASTER : FIN.FIGURE_DARK);
          z += w + 0.012;
        }
      }
      // a stool
      block(G.high, [14.9, y0, 22.0], [15.3, y0 + 0.45, 22.4], FIN.WOOD);
      W.curios.push({ pos: P([13.75, y0 + 1.2, 23.4]), up: AX(1), kind: 3 + k, where: 'study' });
    }

    // ---- garden beyond the arch in the far wall x = L -----------------------
    {
      block(G.out, [20.6, -T, 8.5], [31, 0, 19.5], FIN.GROUND);
      block(G.out, [30.6, 0, 8.5], [31, 1.0, 19.5], FIN.STONE);
      block(G.out, [20.6, 0, 8.5], [30.6, 1.0, 8.9], FIN.STONE);
      block(G.out, [20.6, 0, 19.1], [30.6, 1.0, 19.5], FIN.STONE);
      G.out.box([30.55, 1.0, 8.45], [31.05, 1.08, 19.55], FIN.STONE);
      G.out.box([20.6, 1.0, 8.45], [30.6, 1.08, 8.95], FIN.STONE);
      G.out.box([20.6, 1.0, 19.05], [30.6, 1.08, 19.55], FIN.STONE);
      // unseen fence so nobody strolls over the parapet
      solid([30.7, 1.0, 8.5], [31, 6, 19.5]);
      solid([20.6, 1.0, 8.5], [31, 6, 8.8]);
      solid([20.6, 1.0, 19.2], [31, 6, 19.5]);
      // paved walk and plinth
      G.out.box([20.6, 0, 13.1], [27.0, 0.02, 14.9], FIN.STONE);
      block(G.out, [27.2, 0, 13.6], [28.0, 1.0, 14.4], FIN.STONE);
      G.out.box([27.1, 1.0, 13.5], [28.1, 1.08, 14.5], FIN.STONE);
      W.curios.push({ pos: P([27.6, 1.75, 14]), up: AX(1), kind: k, where: 'garden' });
      // terraces falling away beyond the parapet
      // (they stop at z = 8.5: the ground beside each garden belongs to a room)
      G.out.box([31, -3.2, 8.5], [38, -2.6, 23], FIN.GROUND);
      G.out.box([38, -6.2, 8.5], [46, -5.6, 26], FIN.GROUND);
      G.out.box([20.6, -3.2, 19.5], [38, -2.6, 23], FIN.GROUND);
      const far = (x, z, y) => (rnd() > 0.5 ? cypressNoCollide(G.out, x, y, z) : roundNoCollide(G.out, x, y, z));
      for (let i = 0; i < 6; i++) far(32.5 + rnd() * 4.5, 10 + rnd() * 12, -2.6);
      for (let i = 0; i < 6; i++) far(39 + rnd() * 6, 10 + rnd() * 15, -5.6);

      if (k === 0) {
        // orchard
        roundTree(G.out, 23.2, 0, 10.6);
        roundTree(G.out, 26.2, 0, 10.4, 3.9, 1.5);
        roundTree(G.out, 29.0, 0, 11.2, 3.2, 1.2);
        roundTree(G.out, 24.0, 0, 17.4, 3.6, 1.4);
        roundTree(G.out, 29.2, 0, 17.0, 4.0, 1.5);
        hedge(G.out, [22.0, 0, 15.6], [26.0, 0.8, 16.1]);
        hedge(G.out, [22.0, 0, 11.9], [26.0, 0.8, 12.4]);
        bench(G.out, 27.0, 0, 16.6);
        pot(G.out, 21.2, 0, 12.3);
        pot(G.out, 21.2, 0, 15.7);
        figure({ kind: 'sit', up: 1, pos: [27.0, 0.48, 16.6], face: [0, 0, -1], prop: 'book' });
      } else if (k === 1) {
        // cypress court
        for (const z of [10.2, 12.0, 16.0, 17.8]) cypress(G.out, 29.6, 0, z);
        for (const x of [23.0, 25.6]) {
          cypress(G.out, x, 0, 9.8, 4.0, 0.5);
          cypress(G.out, x, 0, 18.2, 4.0, 0.5);
        }
        hedge(G.out, [22.2, 0, 10.8], [22.7, 1.1, 12.6]);
        hedge(G.out, [22.2, 0, 15.4], [22.7, 1.1, 17.2]);
        hedge(G.out, [24.6, 0, 11.6], [28.4, 0.7, 12.0]);
        hedge(G.out, [24.6, 0, 16.0], [28.4, 0.7, 16.4]);
        pot(G.out, 29.9, 0, 14.0, 1.3);
        figure({ kind: 'walk', up: 1, path: [[22.0, 0, 13.6], [26.4, 0, 13.6], [26.4, 0, 15.2], [29.2, 0, 15.2], [26.4, 0, 15.2], [26.4, 0, 13.6]], speed: 0.8, prop: 'tray' });
      } else {
        // dining terrace
        roundTree(G.out, 29.0, 0, 10.4, 4.2, 1.7);
        roundTree(G.out, 23.4, 0, 17.6, 3.6, 1.4);
        cypress(G.out, 29.8, 0, 17.8);
        table(G.out, 24.6, 0, 10.9, 1.5, 1.0, 0.74);
        bench(G.out, 24.6, 0, 9.9);
        bench(G.out, 24.6, 0, 11.9);
        figure({ kind: 'sit', up: 1, pos: [24.25, 0.48, 9.9], face: [0, 0, 1], prop: 'cup' });
        figure({ kind: 'sit', up: 1, pos: [24.95, 0.48, 11.9], face: [0, 0, -1] });
        // crockery
        G.out.add(new THREE.CylinderGeometry(0.16, 0.1, 0.05, 12), M(24.3, 0.765, 10.8, 1, 1, 1), FIN.PLASTER);
        G.out.add(new THREE.CylinderGeometry(0.07, 0.09, 0.26, 10), M(24.8, 0.87, 10.95, 1, 1, 1), FIN.FIGURE_DARK);
        pot(G.out, 21.3, 0, 12.2);
        pot(G.out, 21.3, 0, 15.8);
        hedge(G.out, [26.4, 0, 16.6], [28.6, 0.9, 17.1]);
      }
    }

    // ---- people ---------------------------------------------------------------
    // Two walkers share one flight: one treads on what the other calls risers.
    // Both turn back short of the knot, whose landings overlap in space.
    figure({ kind: 'walk', up: 1, path: [[12.6, 0, 4.6], [9.92, 0, 4.6], [7.82, 2.1, 4.6]], pingpong: true, speed: 0.95, prop: k === 0 ? 'sack' : null, dark: k === 2 });
    figure({ kind: 'walk', up: 0, path: [[9.3, 0.62, 5.45], [6.6, 3.32, 5.45]], speed: 0.8, pingpong: true, prop: k === 1 ? 'tray' : null, dark: k === 0 });
    // Someone forever strolling up the side of the tower.
    // (turning back above head height, clear of whoever is on the floor below)
    figure({ kind: 'walk', up: 0, path: [[15.4, 2.4, 7.4], [15.4, 12.4, 7.4]], speed: 0.9, pingpong: true, prop: k === 2 ? 'sack' : null });
    // Gallery idler, leaning on the rail.
    figure({ kind: 'lean', up: 1, pos: [11.0 + k * 2.2, 7, 17.98], face: [0, 0, -1] });
    // Gallery walker.
    figure({ kind: 'walk', up: 1, path: [[9, 7, 19.0], [19, 7, 19.0]], speed: 0.7, pingpong: true, prop: k === 0 ? 'tray' : null, dark: k === 1 });
  }

  function roundNoCollide(geo, x, y, z) {
    const h = 3 + rnd() * 1.5;
    const r = 1.2 + rnd() * 0.6;
    geo.add(cyl, M(x, y + h * 0.3, z, 0.12, h * 0.6, 0.12), FIN.WOOD);
    for (let i = 0; i < 4; i++) {
      const a = rnd() * 6.283;
      const rr = i === 0 ? 0 : r * 0.5;
      const s = r * (0.65 + rnd() * 0.3);
      geo.add(ico, M(x + Math.cos(a) * rr, y + h * 0.75 + (rnd() - 0.4) * r * 0.6, z + Math.sin(a) * rr, s, s * 0.9, s), FIN.FOLIAGE);
    }
  }
  function cypressNoCollide(geo, x, y, z) {
    const h = 4 + rnd() * 2.5;
    geo.add(cone, M(x, y + 0.3 + h / 2, z, 0.6, h, 0.6), FIN.FOLIAGE);
    geo.add(ico, M(x, y + 1.2, z, 0.58, 1.1, 0.58), FIN.FOLIAGE);
  }

  buildRooms({ W, THREE, L, T, S, setK, P: (p) => P(p), AX: (a) => AX(a), k: () => k, solid, block, stairs, balustrade, archTop, carpet, column, figure, M, rnd, roundNoCollide, cypressNoCollide, roundTree, cypress, pot, bars, PIECE_OF });

  W.bounds = { min: [-12, -12, -16], max: [46, 36, 36] };
  return W;
}
