import * as THREE from 'three';
import { Geo, FIN, basisFrom, rectMinus, plateGeometry, waterFin, permPoint } from './geom.js';
import { curioGeometry } from './figures.js';

// ---------------------------------------------------------------------------
// Three rooms, each built around a different way of lying to the eye, and
// the way out.
//
//   Waterfall (first floor)   Water runs downhill round a court, through a
//       mill tower, and arrives two storeys above where it started. So does
//       anyone who walks beside it. Inside the tower the path bends twice;
//       between the bends the walker is moved, unseen, to an identical room
//       higher up.
//   Ascending and Descending (second floor)   A square stair that only ever
//       climbs. It is one turn of a spiral drawn three times; whoever
//       finishes a turn is set back one turn, where everything is the same.
//   The crooked room (third floor)   A room that looks square from its
//       doorway and is nothing of the kind: an Ames room, a perspective
//       transformation of a plain one about the eye of someone at the door.
//
// A trick only counts if nothing gives it away, so the copies really are
// identical: they are the same geometry, and their pen strokes are anchored
// to the geometry rather than the world (see materials.js).
// ---------------------------------------------------------------------------

export const WATERFALL_LIFT = 6.5;
export const STAIR_PERIOD = 6;
export const AMES = { depth: 5.2, skew: 0.13 };

export function buildRooms(kit) {
  wayOut(kit);
  waterfall(kit);
  endlessStair(kit);
  crookedRoom(kit);
}

function boxOf(kit, min, max) {
  const a = kit.P(min);
  const b = kit.P(max);
  return { min: a.map((v, i) => Math.min(v, b[i])), max: a.map((v, i) => Math.max(v, b[i])) };
}

// ===========================================================================
// The way out: a locked door under the first gallery, and beyond it the
// margin of the print, where there is nothing drawn to stand on.
// ===========================================================================
function wayOut(kit) {
  const { W, L, solid, block, bars } = kit;
  kit.setK(0);
  const wall = W.geo.ceil[2]; // the far wall z = L, hidden with it in the print view
  // frame
  block(wall, [12.78, 0, L - 0.14], [13.0, 3.0, L], FIN.STONE);
  block(wall, [15.0, 0, L - 0.14], [15.22, 3.0, L], FIN.STONE);
  wall.box([12.72, 3.0, L - 0.18], [15.28, 3.22, L], FIN.STONE);
  // the plaque with the triangle's three empty beds
  wall.box([13.1, 3.34, L - 0.1], [14.9, 4.98, L], FIN.STONE);
  wall.box([13.04, 3.28, L - 0.13], [14.96, 3.34, L], FIN.STONE);
  const size = 1.3;
  const centre = [14, 4.06, L - 0.105];
  const face = basisFrom([-1, 0, 0], [0, 1, 0], [0, 0, -1]).setPosition(centre[0], centre[1], centre[2]);
  const k = size / 0.78;
  bars.forEach((pts) => wall.add(plateGeometry(pts.map((p) => [p[0] * k, p[1] * k]), 0.014, FIN.FIGURE_DARK), face, FIN.FIGURE_DARK));

  const collider = { min: [13, 0, L + 0.22], max: [15, 3.0, L + 0.38], mask: 7 };
  W.colliders.push(collider);

  // the margin: an unseen floor, fenced so nobody walks off the paper
  solid([11.9, -0.6, L + 0.6], [16.1, 0, L + 9]);
  solid([11.6, 0, L + 0.6], [11.9, 4, L + 9]);
  solid([16.1, 0, L + 0.6], [16.4, 4, L + 9]);
  solid([11.9, 0, L + 8.7], [16.1, 4, L + 9]);
  const m = W.geo.margin;
  m.box([12.8, -0.12, L + 0.6], [15.2, 0, L + 1.5], FIN.STONE);
  // paving that was begun and not finished
  for (const [x, z, w] of [
    [13.0, 1.6, 0.9],
    [14.1, 1.6, 0.9],
    [13.55, 2.6, 0.9],
  ]) {
    const z0 = L + z;
    m.box([x, 0, z0], [x + w, 0.012, z0 + 0.03], FIN.FIGURE_DARK);
    m.box([x, 0, z0 + w - 0.03], [x + w, 0.012, z0 + w], FIN.FIGURE_DARK);
    m.box([x, 0, z0], [x + 0.03, 0.012, z0 + w], FIN.FIGURE_DARK);
    m.box([x + w - 0.03, 0, z0], [x + w, 0.012, z0 + w], FIN.FIGURE_DARK);
  }
  // the draughtsman's guide lines, running to a vanishing point nobody inked
  const V = [14, 0.006, L + 70];
  for (const x of [11.2, 12.6, 13.3, 14, 14.7, 15.4, 16.8]) {
    const a = [x, 0.006, L + 1.5];
    const d = [V[0] - a[0], 0, V[2] - a[2]];
    const len = Math.hypot(d[0], d[2]);
    const e1 = [d[0] / len, 0, d[2] / len];
    const e3 = [-e1[2], 0, e1[0]];
    m.obox([(a[0] + V[0]) / 2, 0.006, (a[2] + V[2]) / 2], [len / 2, 0.003, 0.006], basisFrom(e1, [0, 1, 0], e3), FIN.FIGURE_DARK);
  }
  for (const z of [3.2, 5.6, 9.5, 16]) m.box([11.4, 0.003, L + z], [24, 0.009, L + z + 0.012], FIN.FIGURE_DARK);

  W.exit = {
    collider,
    hinges: [
      [13.0, 0, L + 0.3],
      [15.0, 0, L + 0.3],
    ],
    leaf: { w: 1.0, h: 3.0, t: 0.08 },
    emblem: { centre, size, x: [-1, 0, 0], y: [0, 1, 0], z: [0, 0, -1] },
    near: { min: [12.3, -0.1, L - 2.6], max: [15.7, 2, L + 0.2] },
    beyond: { min: [11.9, -0.1, L + 6.2], max: [16.1, 2, L + 9] },
  };
  W.marks.margin = { min: [11.9, -0.5, L + 0.55], max: [16.1, 3, L + 9] };
}

// ===========================================================================
// Waterfall
// ===========================================================================
function waterfall(kit) {
  const { W, L, T, THREE: _T, solid, block, archTop, M, rnd, bars } = kit;
  kit.setK(0);
  const C = W.geo.court;
  const Wa = W.geo.water;
  const D = WATERFALL_LIFT;
  const FLOOR = -6.5;
  const Y = kit.AX(1);

  const stone = (min, max, collide = true) => block(C, min, max, FIN.STONE, collide);
  const brick = (min, max, collide = true) => block(C, min, max, FIN.BRICK, collide);

  // ---- way in from the hall ------------------------------------------------
  const I = W.geo.indoor;
  block(I, [L + T, -0.3, 3.0], [23, 0, 5.0], FIN.STONE);
  block(I, [L + T, 0, 3.0], [23, 2.9, 3.2], FIN.PLASTER);
  block(I, [L + T, 0, 4.8], [23, 2.9, 5.0], FIN.PLASTER);
  block(I, [L + T, 2.9, 3.0], [23, 3.1, 5.0], FIN.PLASTER);

  // ---- decks ---------------------------------------------------------------
  // Lower half of the ring: north side, then east side, stepping down.
  // Upper half: south side, then west side, stepping down, back over the start.
  const slab = (x0, z0, x1, z1, top, th = 0.4) => stone([x0, top - th, z0], [x1, top, z1]);
  slab(23, 2.5, 30.0, 5.6, 0, 0.9); // start, under the fall
  slab(30.0, 2.5, 30.25, 5.6, -0.25, 0.65);
  slab(30.25, 2.5, 39, 5.6, -0.5); // rest of the north side and the corner
  slab(35.9, -0.5, 39, 2.5, -0.5, 0.9);
  slab(35.9, -0.75, 39, -0.5, -0.75, 0.65);
  slab(35.9, -4.0, 39, -0.75, -1.0);
  slab(33.5, -10.4, 35.9, -7.3, 5.5, 0.9); // out of the tower, two storeys up
  slab(33.25, -10.4, 33.5, -7.3, 5.25, 0.65);
  slab(23, -10.4, 33.25, -7.3, 5.0);
  slab(23, -7.3, 26.1, -6.0, 5.0, 0.9);
  slab(23, -6.0, 26.1, -5.75, 4.75, 0.65);
  slab(23, -5.75, 26.1, 2.5, 4.5);
  stone([23, 4.1, 2.5], [26.1, 4.5, 5.6]); // the head of the fall, over the start
  stone([26.1, 4.3, 2.6], [26.5, 4.5, 3.6], false); // spout

  // ---- parapets ------------------------------------------------------------
  const wall = (x0, z0, x1, z1, base, h = 1.0) => {
    brick([x0, base, z0], [x1, base + h, z1]);
    C.box([x0 - 0.03, base + h, z0 - 0.03], [x1 + 0.03, base + h + 0.07, z1 + 0.03], FIN.STONE);
  };
  // lower, outer
  wall(26.1, 5.45, 30.0, 5.6, 0);
  wall(30.0, 5.45, 39, 5.6, -0.5, 1.5);
  wall(38.85, 2.5, 39, 5.45, -0.5);
  wall(38.85, -0.5, 39, 2.5, -0.5);
  wall(38.85, -4.0, 39, -0.5, -1.0, 1.5);
  // upper, outer
  wall(33.25, -10.4, 35.9, -10.25, 5.5);
  wall(23, -10.4, 33.25, -10.25, 5.0, 1.5);
  wall(23, -10.25, 23.15, -6.0, 5.0);
  wall(23, -6.0, 23.15, 5.6, 4.5, 1.5);
  wall(23.15, 5.45, 26.1, 5.6, 4.5);
  wall(25.95, 5.3, 26.1, 5.45, 4.5); // the drop is left open south of this stub
  // the start: a mill house open to the east
  brick([23, 0, 2.5], [23.15, 4.1, 3.2]);
  brick([23, 0, 4.8], [23.15, 4.1, 5.6]);
  brick([23, 2.9, 3.2], [23.15, 4.1, 4.8]);
  brick([23.15, 0, 5.45], [26.1, 4.1, 5.6]);
  wall(23.15, 2.5, 25.8, 2.65, 0);
  stone([25.8, 0, 2.5], [26.1, 4.1, 2.8]);
  stone([25.8, 0, 5.3], [26.1, 4.1, 5.6]);

  // ---- the channel -----------------------------------------------------------
  // Water height is a straight fall along each half of the ring.
  const lower = { h0: 0.3, h1: -0.6, len: 17.5 };
  const upper = { h0: D - 0.6, h1: 4.62, len: 22.35 };
  const run = (half, s) => half.h0 + ((half.h1 - half.h0) * s) / half.len;

  // One straight reach. axis: 0 or 2; a, b: its ends in flow order; c0 < c1:
  // the water's edges across; s0: distance already travelled; sides: which
  // walls to build ([low side, high side], each null or [from, to]).
  function reach(half, axis, a, b, c0, c1, s0, sides, base) {
    const sign = b > a ? 1 : -1;
    const other = 2 - axis;
    const n = Math.max(1, Math.round(Math.abs(b - a) / 1.1));
    const fin = waterFin(Y, kit.AX(axis), sign);
    const pt = (t, c, y) => {
      const p = [0, y, 0];
      p[axis] = t;
      p[other] = c;
      return p;
    };
    for (let i = 0; i < n; i++) {
      const t0 = a + ((b - a) * i) / n;
      const t1 = a + ((b - a) * (i + 1)) / n;
      const y0 = run(half, s0 + Math.abs(t0 - a));
      const y1 = run(half, s0 + Math.abs(t1 - a));
      const lo = Math.min(t0, t1);
      const hi = Math.max(t0, t1);
      const yl = lo === t0 ? y0 : y1;
      const yh = lo === t0 ? y1 : y0;
      // counter-clockwise seen from above
      if (axis === 0) Wa.quad(pt(lo, c0, yl), pt(lo, c1, yl), pt(hi, c1, yh), pt(hi, c0, yh), fin);
      else Wa.quad(pt(lo, c0, yl), pt(hi, c0, yh), pt(hi, c1, yh), pt(lo, c1, yl), fin);
      const top = Math.max(y0, y1) + 0.25;
      sides.forEach((side, j) => {
        if (!side) return;
        const w0 = Math.max(lo, Math.min(side[0], side[1]));
        const w1 = Math.min(hi, Math.max(side[0], side[1]));
        if (w1 <= w0) return;
        const ca = j === 0 ? c0 - 0.15 : c1;
        C.box(pt(w0, ca, base(lo, hi) - 0.02), pt(w1, ca + 0.15, top), FIN.BRICK);
      });
    }
    // nobody wades
    const lo = Math.min(a, b);
    const hi = Math.max(a, b);
    solid(pt(lo, c0 - 0.15, base(lo, hi) - 0.3), pt(hi, c1 + 0.15, base(lo, hi) + 1.9));
  }
  const deckLowerN = (lo) => (lo < 30.1 ? 0 : -0.5);
  const deckLowerE = (lo) => (lo >= -0.6 ? -0.5 : -1.0);
  const deckUpperS = (lo) => (lo >= 33.3 ? 5.5 : 5.0);
  const deckUpperW = (lo) => (lo < -5.9 ? 5.0 : 4.5);
  const minOf = (f) => (lo, hi) => Math.min(f(lo), f(hi - 0.01));
  // lower: east along the north side, then south to the tower
  reach(lower, 0, 26.1, 36.05, 2.65, 3.55, 0, [[26.1, 36.05], [26.1, 37.1]], minOf(deckLowerN));
  reach(lower, 2, 3.55, -4.0, 36.05, 36.95, 9.95, [[2.5, -4.0], [3.7, -4.0]], minOf(deckLowerE));
  // upper: west along the south side, north along the west side, and out over the edge
  reach(upper, 0, 35.9, 25.95, -8.35, -7.45, 0, [[35.9, 24.9], [35.9, 25.95]], minOf(deckUpperS));
  reach(upper, 2, -8.35, 2.65, 25.05, 25.95, 9.95, [[-8.5, 3.7], [-7.3, 2.5]], minOf(deckUpperW));
  reach(upper, 0, 25.05, 26.5, 2.65, 3.55, 20.95, [[25.95, 26.5], [24.9, 26.5]], () => 4.5);
  C.box([26.0, -0.02, 2.5], [26.1, 0.62, 3.7], FIN.BRICK); // head wall of the lower channel
  // the walls round the outside of each bend
  const rim = (h) => h + 0.25;
  C.box([35.9, -0.52, 2.5], [36.05, rim(run(lower, 9.95)), 2.65], FIN.BRICK);
  C.box([36.05, -0.52, 3.55], [37.1, rim(run(lower, 9.95)), 3.7], FIN.BRICK);
  C.box([36.95, -0.52, 3.4], [37.1, rim(run(lower, 9.95)), 3.55], FIN.BRICK);
  C.box([24.9, 4.98, -8.5], [25.95, rim(run(upper, 9.95)), -8.35], FIN.BRICK);
  C.box([24.9, 4.48, 2.65], [25.05, rim(run(upper, 20.95)), 3.7], FIN.BRICK);
  solid([35.9, -0.8, 2.5], [37.1, 1.4, 3.7]);
  solid([24.9, 4.7, -8.5], [26.1, 6.9, -7.3]);
  solid([24.9, 4.2, 2.5], [25.05, 6.4, 3.7]);
  // dark mouths where the channel passes through the tower wall
  C.box([36.05, -1.0, -4.12], [36.95, -0.2, -4.1], FIN.FIGURE_DARK);
  C.box([35.99, 5.5, -8.35], [36.01, 6.3, -7.45], FIN.FIGURE_DARK);

  // the fall itself: a sheet leaving the spout and bending onto the wheel,
  // and what the wheel lets go of into the channel below
  {
    const sheet = (prof, za, zb) => {
      const f = waterFin(kit.AX(0), Y, -1, true);
      const g = waterFin(kit.AX(2), Y, -1, true);
      for (let i = 0; i < prof.length - 1; i++) {
        const [xa, ya] = prof[i];
        const [xb, yb] = prof[i + 1];
        Wa.quad([xa, ya, za], [xa, ya, zb], [xb, yb, zb], [xb, yb, za], f); // seen from the east
        Wa.quad([xa - 0.05, ya, zb], [xa - 0.05, ya, za], [xb - 0.05, yb, za], [xb - 0.05, yb, zb], f); // from the west
        Wa.quad([xa - 0.05, ya, zb], [xb - 0.05, yb, zb], [xb, yb, zb], [xa, ya, zb], g);
        Wa.quad([xa, ya, za], [xb, yb, za], [xb - 0.05, yb, za], [xa - 0.05, ya, za], g);
      }
    };
    // three ribbons, the middle one a little ahead, with daylight between
    const ribbon = (dx, za, zb) =>
      sheet(
        [
          [26.5 + dx, 4.64],
          [26.6 + dx * 2, 4.42],
          [26.7 + dx * 3, 3.9],
          [26.76 + dx * 3, 3.3],
          [26.8 + dx * 3, 2.86],
        ],
        za,
        zb,
      );
    ribbon(0, 2.72, 2.93);
    ribbon(0.012, 2.98, 3.22);
    ribbon(-0.008, 3.27, 3.48);
    sheet(
      [
        [26.42, 1.2],
        [26.44, 0.3],
      ],
      2.8,
      3.4,
    );
    sheet(
      [
        [27.2, 0.34],
        [27.22, 0.28],
      ],
      2.8,
      3.4,
    );
  }
  // unseen fences: whoever steps off the head of the fall comes down on the
  // deck below it, not on the wheel and not in the court
  solid([26.1, -0.3, 2.5], [31, 6.6, 3.7]);
  solid([26.1, 1.0, 5.45], [31, 6.6, 5.6]);
  // wheel: turned in main.js; here only its bearings
  stone([27.55, 0, 3.55], [28.05, 1.75, 3.86]);
  stone([27.55, -0.3, 2.34], [28.05, 1.75, 2.65], false);
  W.wheel = { pos: [27.8, 1.72, 3.1], axis: 2, r: 1.5, w: 0.66, spin: 0.8 };
  W.fall = { pos: [26.8, 1.5, 3.1] };

  // ---- what holds it up ------------------------------------------------------
  // piers and arches under a run of deck; axis as above
  function arcade(axis, a, b, c0, c1, top, bays) {
    const other = 2 - axis;
    const span = (b - a) / bays;
    const pw = 0.7;
    const mk = (t, c, y) => {
      const p = [0, y, 0];
      p[axis] = t;
      p[other] = c;
      return p;
    };
    const r = (span - pw) / 2;
    const vs = top - 0.25 - r;
    for (let i = 0; i <= bays; i++) {
      const t = a + span * i;
      C.box(mk(t - pw / 2, c0 + 0.12, FLOOR), mk(t + pw / 2, c1 - 0.12, vs + 0.02), FIN.BRICK);
      C.box(mk(t - pw / 2 - 0.06, c0 + 0.06, vs - 0.14), mk(t + pw / 2 + 0.06, c1 - 0.06, vs), FIN.STONE);
      if (i < bays) {
        archTop(C, { uAx: axis, vAx: 1, u0: t + pw / 2, u1: t + span - pw / 2, vs, tAx: other, t0: c0 + 0.12, t1: c1 - 0.12, fin: FIN.BRICK });
        C.box(mk(t + pw / 2, c0 + 0.12, vs + r), mk(t + span - pw / 2, c1 - 0.12, top), FIN.BRICK);
      }
      C.box(mk(t - pw / 2, c0 + 0.12, vs), mk(t + pw / 2, c1 - 0.12, top), FIN.BRICK);
    }
  }
  arcade(0, 26.45, 35.55, 2.5, 5.6, -0.9, 3);
  arcade(2, -3.65, 2.15, 35.9, 39, -1.4, 2);
  arcade(0, 26.45, 35.55, -10.4, -7.3, 4.6, 3);
  arcade(2, -6.95, 2.15, 23, 26.1, 4.1, 3);
  // corner blocks
  brick([23, FLOOR, 2.5], [26.1, -0.4, 5.6]);
  brick([35.9, FLOOR, 2.5], [39, -0.9, 5.6]);
  brick([23, FLOOR, -10.4], [26.1, 4.6, -7.3]);
  // the passage from the house rides on a half arch
  brick([L + T, FLOOR, 3.0], [23, -0.3, 5.0]);

  // corner pavilions
  const stell = curioGeometry(0);
  const cubes = curioGeometry(4);
  function pavilion(x0, z0, base, solidGeo, scale, posts) {
    for (const [px, pz] of posts) stone([px, base, pz], [px + 0.25, base + 2.7, pz + 0.25]);
    stone([x0 - 0.1, base + 2.7, z0 - 0.1], [x0 + 3.2, base + 2.95, z0 + 3.2], false);
    C.box([x0 + 0.5, base + 2.95, z0 + 0.5], [x0 + 2.6, base + 3.25, z0 + 2.6], FIN.STONE);
    C.box([x0 + 1.15, base + 3.25, z0 + 1.15], [x0 + 1.95, base + 3.6, z0 + 1.95], FIN.STONE);
    C.add(solidGeo, M(x0 + 1.55, base + 3.6 + 0.36 * scale, z0 + 1.55, scale, scale, scale), FIN.PLASTER);
  }
  pavilion(35.9, 2.5, -0.5, stell, 2.3, [
    [38.6, 5.2],
    [36.9, 3.5],
    [35.9, 5.2],
    [38.6, 2.5],
  ]);
  pavilion(23, -10.4, 5.0, cubes, 2.1, [
    [23.15, -10.25],
    [24.85, -8.55],
    [25.85, -10.25],
    [23.15, -7.55],
  ]);

  // ---- the mill tower --------------------------------------------------------
  {
    const x0 = 35.9, x1 = 41.0, z0 = -10.4, z1 = -4.0;
    const top = 8.7;
    brick([x0, FLOOR, z0], [x1, -1.2, z1]);
    // shell
    const shell = (pieceMin, pieceMax) => brick(pieceMin, pieceMax);
    for (const r of rectMinus({ u0: x0, u1: x1, v0: -1.2, v1: top }, [
      { u0: 37.4, u1: 38.5, v0: -1.0, v1: 1.55 },
      { u0: 36.05, u1: 36.95, v0: -1.0, v1: -0.2 },
    ]))
      shell([r.u0, r.v0, z1 - 0.15], [r.u1, r.v1, z1]);
    archTop(C, { uAx: 0, vAx: 1, u0: 37.4, u1: 38.5, vs: 1.0, tAx: 2, t0: z1 - 0.15, t1: z1, fin: FIN.BRICK });
    shell([x1 - 0.15, -1.2, z0], [x1, top, z1 - 0.15]);
    shell([x0, -1.2, z0], [x1 - 0.15, top, z0 + 0.55]);
    for (const r of rectMinus({ u0: z0 + 0.55, u1: z1 - 0.15, v0: -1.2, v1: top }, [
      { u0: -9.65, u1: -8.55, v0: 5.5, v1: 7.7 },
      { u0: -8.35, u1: -7.45, v0: 5.5, v1: 6.3 },
    ]))
      shell([x0, r.v0, r.u0], [x0 + 1.05, r.v1, r.u1]);
    // string courses hide where one storey's strokes meet the next
    for (const y of [-1.2, 1.85, 5.25, 8.4]) C.box([x0 - 0.06, y, z0 - 0.06], [x1 + 0.06, y + 0.16, z1 + 0.06], FIN.STONE);
    stone([x0 - 0.2, top, z0 - 0.2], [x1 + 0.2, top + 0.3, z1 + 0.2], false);
    C.box([x0 + 0.6, top + 0.3, z0 + 0.6], [x1 - 0.6, top + 0.75, z1 - 0.6], FIN.STONE);
    C.box([x0 + 1.5, top + 0.75, z0 + 1.9], [x1 - 1.5, top + 1.2, z1 - 1.9], FIN.STONE);
    C.add(cubes, M((x0 + x1) / 2, top + 1.2 + 0.95, (z0 + z1) / 2, 3.2, 3.2, 3.2), FIN.PLASTER);
    // sills
    C.box([37.4, -1.0, z1 - 0.2], [38.5, -0.98, z1 + 0.05], FIN.STONE);
    C.box([x0 - 0.05, 5.5, -9.65], [x0 + 1.1, 5.52, -8.55], FIN.STONE);

    // The room inside, built twice from the same drawing. `geo` takes the
    // drawing where the lower room stands; dy says where its walls are solid.
    const room = (geo, dy, openN, openW) => {
      const y0 = -1.0;
      const H = 2.7;
      const put = (min, max, fin = FIN.PLASTER) => {
        geo.box(min, max, fin);
        solid([min[0], min[1] + dy, min[2]], [max[0], max[1] + dy, max[2]]);
      };
      put([36.95, y0 - 0.2, -9.85], [40.85, y0, -4.15], FIN.STONE);
      put([36.95, y0 + H, -9.85], [40.85, y0 + H + 0.2, -4.15]);
      put([37.1, y0, -8.5], [39.5, y0 + H, -5.5]); // the pier the path goes round
      put([36.95, y0, -5.5], [37.1, y0 + H, -4.3]);
      put([40.7, y0, -9.7], [40.85, y0 + H, -4.3]);
      put([37.1, y0, -9.85], [40.7, y0 + H, -9.7]);
      for (const r of rectMinus({ u0: 37.1, u1: 40.7, v0: y0, v1: y0 + H }, openN ? [{ u0: 37.4, u1: 38.5, v0: y0, v1: y0 + 2.55 }] : [])) put([r.u0, r.v0, -4.3], [r.u1, r.v1, -4.15]);
      for (const r of rectMinus({ u0: -9.7, u1: -8.5, v0: y0, v1: y0 + H }, openW ? [{ u0: -9.65, u1: -8.55, v0: y0, v1: y0 + 2.2 }] : [])) put([36.95, r.v0, r.u0], [37.1, r.v1, r.u1]);
      // fittings, the same in both: skirting, a rail, beams, a shelf of jars
      for (const [ya, yb] of [
        [0, 0.12],
        [1.0, 1.05],
      ]) {
        geo.box([39.5, y0 + ya, -8.5], [39.53, y0 + yb, -5.5], FIN.WOOD);
        geo.box([40.67, y0 + ya, -9.7], [40.7, y0 + yb, -4.3], FIN.WOOD);
        geo.box([37.1, y0 + ya, -9.7], [40.7, y0 + yb, -9.67], FIN.WOOD);
        geo.box([37.1, y0 + ya, -8.53], [39.5, y0 + yb, -8.5], FIN.WOOD);
        geo.box([37.1, y0 + ya, -5.5], [39.5, y0 + yb, -5.47], FIN.WOOD);
      }
      for (const z of [-9.1, -7.9, -6.7, -5.5, -4.9]) geo.box([39.5, y0 + H - 0.16, z - 0.07], [40.7, y0 + H, z + 0.07], FIN.WOOD);
      for (const x of [37.7, 38.6]) {
        geo.box([x - 0.07, y0 + H - 0.16, -9.7], [x + 0.07, y0 + H, -8.5], FIN.WOOD);
        geo.box([x - 0.07, y0 + H - 0.16, -5.5], [x + 0.07, y0 + H, -4.3], FIN.WOOD);
      }
      // a shuttered hatch at the end of each leg, so no turn faces a bare wall
      const hatch = (min, max, across, depth) => {
        const d = depth > 0 ? 0.05 : -0.05;
        const lo = min.slice();
        const hi = max.slice();
        const mk = (a0, a1, yA, yB, t) => {
          const p = lo.slice();
          const q = hi.slice();
          p[across] = a0;
          q[across] = a1;
          p[1] = yA;
          q[1] = yB;
          const n = 2 - across;
          p[n] = Math.min(lo[n], lo[n] + d * t);
          q[n] = Math.max(lo[n], lo[n] + d * t);
          return [p, q];
        };
        const a0 = lo[across];
        const a1 = hi[across];
        geo.box(...mk(a0, a1, lo[1], hi[1], 0.4), FIN.FIGURE_DARK);
        for (const [u0, u1, v0, v1] of [
          [a0 - 0.07, a1 + 0.07, lo[1] - 0.07, lo[1]],
          [a0 - 0.07, a1 + 0.07, hi[1], hi[1] + 0.07],
          [a0 - 0.07, a0, lo[1], hi[1]],
          [a1, a1 + 0.07, lo[1], hi[1]],
          [(a0 + a1) / 2 - 0.025, (a0 + a1) / 2 + 0.025, lo[1], hi[1]],
        ])
          geo.box(...mk(u0, u1, v0, v1, 1), FIN.WOOD);
        for (let i = 1; i < 6; i++) geo.box(...mk(a0, a1, lo[1] + ((hi[1] - lo[1]) * i) / 6 - 0.012, lo[1] + ((hi[1] - lo[1]) * i) / 6 + 0.012, 0.7), FIN.WOOD);
      };
      hatch([39.65, y0 + 0.95, -9.7], [40.55, y0 + 2.15, -9.7], 0, 1);
      hatch([39.65, y0 + 0.95, -4.3], [40.55, y0 + 2.15, -4.3], 0, -1);
      geo.box([40.56, y0 + 1.5, -8.7], [40.7, y0 + 1.54, -5.3], FIN.WOOD);
      for (let i = 0; i < 9; i++) {
        const z = -8.5 + i * 0.38;
        const h = 0.14 + 0.08 * ((i * 7) % 3);
        geo.add(new THREE.CylinderGeometry(0.055, 0.045, h, 8), kit.M(40.63, y0 + 1.54 + h / 2, z, 1, 1, 1), i % 3 === 1 ? FIN.FIGURE_DARK : FIN.STONE);
      }
    };
    room(I, 0, true, false);
    room(W.geo.towerUp, D, false, true);
    archTop(I, { uAx: 0, vAx: 1, u0: 37.4, u1: 38.5, vs: 1.0, tAx: 2, t0: -4.3, t1: -4.15, fin: FIN.PLASTER });

    // Between the two bends: south of this line the walker is upstairs.
    W.warps.push({ name: 'mill-up', min: [39.5, -1.3, -9.7], max: [40.7, 1.9, -7.0], delta: [0, D, 0] });
    W.warps.push({ name: 'mill-up', min: [37.1, -1.3, -9.7], max: [39.5, 1.9, -8.5], delta: [0, D, 0] });
    W.warps.push({ name: 'mill-down', min: [39.5, D - 1.3, -7.0], max: [40.7, D + 1.9, -4.3], delta: [0, -D, 0] });
    W.warps.push({ name: 'mill-down', min: [37.1, D - 1.3, -5.5], max: [39.5, D + 1.9, -4.3], delta: [0, -D, 0] });
    W.indoor.push({ min: [x0, -1.3, z0], max: [x1, top, z1] });
  }

  // ---- the court below ---------------------------------------------------------
  block(W.geo.out, [L + T, FLOOR - 0.5, -13.5], [43.5, FLOOR, 8.4], FIN.GROUND, false);
  const O = W.geo.out;
  for (const [x, z] of [
    [29, -1],
    [32.5, 0.5],
    [30.5, -4.5],
    [33.6, -3.2],
    [22.2, -3],
    [21.8, 0.8],
    [29, -12.2],
    [34, -12.4],
    [41.8, 0.5],
    [42, 4.5],
    [24, -12.3],
  ])
    (rnd() > 0.45 ? kit.roundNoCollide : kit.cypressNoCollide)(O, x, FLOOR, z);
  // terraced plots, as in the fields behind the mill
  for (let i = 0; i < 4; i++) O.box([27 + i * 0.2, FLOOR, -6.4 + i * 2.3], [35 - i * 0.2, FLOOR + 0.35 + i * 0.3, -6.1 + i * 2.3], FIN.STONE);
  // the house and its garden stand on retaining walls above the court
  O.box([L + T - 0.3, FLOOR, -T], [L + T, -T, 8.4], FIN.BRICK);
  O.box([L + T, FLOOR, 8.4], [31, -T, 8.7], FIN.BRICK);
  O.box([L + T - 0.36, -T - 0.2, -T - 0.06], [L + T + 0.06, -T, 8.4], FIN.STONE);

  // ---- the prize, at the head of the fall --------------------------------------
  stone([23.55, 4.5, 4.45], [24.15, 5.4, 5.05]);
  C.box([23.5, 5.4, 4.4], [24.2, 5.46, 5.1], FIN.STONE);
  W.pieces.push({ id: kit.PIECE_OF[0], pos: [23.85, 6.0, 4.75], up: 1, room: 'waterfall' });

  W.marks.waterfall = { min: [L + T, -1.5, -11], max: [42, 12, 6] };
  W.marks.millOut = { min: [33.6, 5.3, -10.3], max: [35.8, 7.5, -8.4] };
  W.marks.fallHead = { min: [23.1, 4.4, 2.6], max: [26.2, 6.5, 5.5] };
}

// ===========================================================================
// Ascending and Descending
// ===========================================================================
function endlessStair(kit) {
  const { W, L, T, solid, block, stairs } = kit;
  kit.setK(2);
  const I = W.geo.indoor;
  const G = W.geo.penrose;
  const Pd = STAIR_PERIOD;
  const up = kit.AX(1);

  // first step out of the hall, not repeated
  block(I, [L + T, -0.3, 3.0], [20.9, 0, 5.0], FIN.STONE);
  block(I, [L + T, 0, 3.0], [20.9, 2.4, 3.2], FIN.PLASTER);
  block(I, [L + T, 0, 4.8], [20.9, 2.4, 5.0], FIN.PLASTER);
  block(I, [L + T, 2.4, 3.0], [20.9, 2.6, 5.0], FIN.PLASTER);

  const first = W.colliders.length;
  const put = (min, max, fin = FIN.PLASTER) => block(G, min, max, fin);
  // the rest of the passage
  put([20.9, -0.3, 3.0], [22.7, 0, 5.0], FIN.STONE);
  put([20.9, 0, 3.0], [22.7, 2.4, 3.2]);
  put([20.9, 0, 4.8], [22.7, 2.4, 5.0]);
  put([20.9, 2.4, 3.0], [22.7, 2.6, 5.0]);
  // walls of one turn
  const y0 = -0.3;
  const y1 = y0 + Pd;
  for (const r of rectMinus({ u0: -0.5, u1: 5.2, v0: y0, v1: y1 }, [{ u0: 3.2, u1: 4.8, v0: 0, v1: 2.4 }])) put([22.7, r.v0, r.u0], [23, r.v1, r.u1]);
  put([28.1, y0, -0.5], [28.4, y1, 5.2]);
  put([23, y0, 4.9], [28.1, y1, 5.2]);
  put([23, y0, -0.5], [28.1, y1, -0.2]);
  put([24.8, y0, 1.6], [26.3, y1, 3.1]); // newel
  // landings (each runs a tread's depth under the foot of the next flight)
  put([23, -0.3, 3.1], [25.05, 0, 4.9], FIN.FLOOR);
  put([26.3, 1.2, 2.85], [28.1, 1.5, 4.9], FIN.FLOOR);
  put([26.05, 2.7, -0.2], [28.1, 3.0, 1.6], FIN.FLOOR);
  put([23, 4.2, -0.2], [24.8, 4.5, 1.85], FIN.FLOOR);
  // four flights, all upward going round
  stairs(G, { U: 1, D: 0, sign: -1, d0: 26.3, u0: 1.5, n: 6, Wd: 2, w0: 3.1, w1: 4.9 });
  stairs(G, { U: 1, D: 2, sign: 1, d0: 1.6, u0: 3.0, n: 6, Wd: 0, w0: 26.3, w1: 28.1 });
  stairs(G, { U: 1, D: 0, sign: 1, d0: 24.8, u0: 4.5, n: 6, Wd: 2, w0: -0.2, w1: 1.6 });
  stairs(G, { U: 1, D: 2, sign: -1, d0: 3.1, u0: 6.0, n: 6, Wd: 0, w0: 23, w1: 24.8 });
  // ceilings: over each landing and the flight that arrives at it
  put([23, 2.7, 1.6], [24.8, 2.9, 4.9]);
  put([24.8, 2.7, 3.1], [25.05, 2.9, 4.9]);
  put([24.8, 4.2, 3.1], [28.1, 4.4, 4.9]);
  put([26.3, 4.2, 2.85], [28.1, 4.4, 3.1]);
  put([26.3, 5.7, -0.2], [28.1, 5.9, 3.1]);
  put([26.05, 5.7, -0.2], [26.3, 5.9, 1.6]);
  put([23, 7.2, -0.2], [26.3, 7.4, 1.6]);
  put([23, 7.2, 1.6], [24.8, 7.4, 1.85]);
  // bulkheads close the gap where one ceiling steps up to the next
  put([24.8, 2.9, 3.1], [25.05, 4.2, 4.9]);
  put([26.3, 4.4, 2.85], [28.1, 5.7, 3.1]);
  put([26.05, 5.9, -0.2], [26.3, 7.2, 1.6]);
  put([23, 7.4, 1.6], [24.8, 8.7, 1.85]);
  // what tells the landings apart: the door, a blind window, a plinth, an urn
  G.box([28.05, 2.2, 3.45], [28.1, 3.9, 4.55], FIN.FIGURE_DARK);
  G.box([28.03, 2.12, 3.37], [28.1, 2.2, 4.63], FIN.STONE);
  G.box([28.03, 3.9, 3.37], [28.1, 3.98, 4.63], FIN.STONE);
  G.box([28.03, 2.2, 3.37], [28.1, 3.9, 3.45], FIN.STONE);
  G.box([28.03, 2.2, 4.55], [28.1, 3.9, 4.63], FIN.STONE);
  G.box([28.03, 2.2, 3.97], [28.08, 3.9, 4.03], FIN.STONE);
  put([27.35, 3.0, -0.1], [27.95, 3.9, 0.5], FIN.STONE);
  G.box([27.3, 3.9, -0.15], [28.0, 3.96, 0.55], FIN.STONE);
  G.add(new THREE.CylinderGeometry(0.3, 0.18, 0.7, 12), kit.M(23.45, 4.85, 0.25, 1, 1, 1), FIN.STONE);
  G.add(new THREE.SphereGeometry(0.2, 10, 8), kit.M(23.45, 5.3, 0.25, 1, 1, 1), FIN.STONE);
  solid([23.15, 4.5, -0.05], [23.75, 5.3, 0.55]);
  // lintel over the door, inside
  G.box([22.94, 2.4, 3.1], [23, 2.52, 4.9], FIN.STONE);

  // the same turn above and below
  // (only as much of each copy as the walker can reach or lean on)
  const turn = W.colliders.slice(first);
  for (const s of [-1, 1])
    for (const c of turn) {
      const min = c.min.slice();
      const max = c.max.slice();
      min[up] += s * Pd;
      max[up] += s * Pd;
      if (min[up] > Pd + 3.2 || max[up] < -3.2) continue;
      W.colliders.push({ min, max, mask: c.mask });
    }
  // a copy's passage leads nowhere; it ends in shadow
  const ends = W.geo.penroseEnds;
  for (const s of [-1, 1]) ends.box([20.84, s * Pd, 3.2], [20.9, s * Pd + 2.4, 4.8], FIN.FIGURE_DARK);
  const lift = [0, 0, 0];
  lift[up] = Pd;
  const foot = boxOf(kit, [23.0, 5.999, -0.2], [28.1, 9.5, 4.9]);
  W.warps.push({ name: 'stair-round', ...foot, delta: lift.map((v) => -v) });
  const under = boxOf(kit, [23.0, -3.5, -0.2], [28.1, -0.01, 4.9]);
  W.warps.push({ name: 'stair-back', ...under, delta: lift });
  W.indoor.push(boxOf(kit, [L + T, -8, -0.6], [28.5, 14, 5.3]));
  W.stair = { period: Pd, up, offsets: [lift.map((v) => -v), lift] };
  W.marks.stair = boxOf(kit, [L + 0.2, -0.5, -0.2], [28.1, 6.5, 4.9]);

  // the walkers who never arrive
  // (they keep to the inside of the turn, by the newel)
  const path = [
    [24.35, 0, 3.55],
    [24.925, 0, 3.55],
    [26.425, 1.5, 3.55],
    [26.75, 1.5, 3.55],
    [26.75, 1.5, 2.975],
    [26.75, 3.0, 1.475],
    [26.75, 3.0, 1.15],
    [26.175, 3.0, 1.15],
    [24.675, 4.5, 1.15],
    [24.35, 4.5, 1.15],
    [24.35, 4.5, 1.725],
    [24.35, 6.0, 3.225],
    [24.35, 6.0, 3.55],
  ].map((p) => kit.P(p));
  let total = 0;
  for (let i = 0; i < path.length - 1; i++) total += Math.hypot(path[i + 1][0] - path[i][0], path[i + 1][1] - path[i][1], path[i + 1][2] - path[i][2]);
  for (let i = 0; i < 3; i++) {
    const leader = W.figures.length;
    W.figures.push({ kind: 'walk', up, path, wrap: true, speed: 0.72, dark: i !== 1, s0: (total * (i + 0.35)) / 3, copies: W.stair.offsets, room: 'stair', prop: i === 1 ? 'sack' : null });
    for (const o of W.stair.offsets) W.figures.push({ kind: 'walk', up, follow: leader, offset: o, dark: i !== 1, room: 'stair', prop: i === 1 ? 'sack' : null });
  }

  W.pieces.push({ id: kit.PIECE_OF[2], pos: kit.P([27.65, 4.5, 0.2]), up, room: 'stair' });
}

// ===========================================================================
// The crooked room
// ===========================================================================
function crookedRoom(kit) {
  const { W, L, T, solid, block } = kit;
  kit.setK(1);
  const I = W.geo.indoor;
  const up = kit.AX(1);
  const E = [23.0, 1.56, 4.0]; // the eye the room is drawn for
  const c = [0, 0, AMES.skew];
  const depth = AMES.depth;

  // passage and door frame: an ordinary doorway
  block(I, [L + T, -0.3, 3.0], [23.0, 0, 5.0], FIN.STONE);
  block(I, [L + T, 0, 3.0], [23.0, 2.8, 3.2], FIN.PLASTER);
  block(I, [L + T, 0, 4.8], [23.0, 2.8, 5.0], FIN.PLASTER);
  block(I, [L + T, 2.6, 3.2], [23.0, 2.8, 4.8], FIN.PLASTER);
  block(I, [22.85, 0, 3.2], [23.0, 2.6, 3.5], FIN.WOOD);
  block(I, [22.85, 0, 4.5], [23.0, 2.6, 4.8], FIN.WOOD);
  block(I, [22.85, 2.3, 3.5], [23.0, 2.6, 4.5], FIN.WOOD);

  // The room as the doorway sees it: 6 wide, 5.2 deep, 3 high, quite plain.
  const A = new Geo();
  A.setPerm(kit.k());
  const xb = E[0] + depth;
  A.box([23.0, -0.3, 1.0], [xb, 0, 7.0], FIN.FLOOR);
  A.box([23.0, 3.0, 1.0], [xb, 3.3, 7.0], FIN.PLASTER);
  for (const r of rectMinus({ u0: 0.7, u1: 7.3, v0: -0.3, v1: 3.3 }, [
    { u0: 1.9, u1: 3.1, v0: 1.0, v1: 2.3 },
    { u0: 4.9, u1: 6.1, v0: 1.0, v1: 2.3 },
  ]))
    A.box([xb, r.v0, r.u0], [xb + 0.3, r.v1, r.u1], FIN.PLASTER);
  A.box([23.0, -0.3, 0.7], [xb, 3.3, 1.0], FIN.PLASTER);
  A.box([23.0, -0.3, 7.0], [xb, 3.3, 7.3], FIN.PLASTER);
  for (const r of rectMinus({ u0: 1.0, u1: 7.0, v0: 0, v1: 3.0 }, [{ u0: 3.5, u1: 4.5, v0: 0, v1: 2.3 }])) A.box([23.0, r.v0, r.u0], [23.2, r.v1, r.u1], FIN.PLASTER);
  // skirting, a rail, window sills and a rug: straight lines for the eye to trust
  A.box([xb - 0.05, 0, 1.0], [xb, 0.14, 7.0], FIN.WOOD);
  A.box([23.2, 0, 1.0], [xb, 0.14, 1.05], FIN.WOOD);
  A.box([23.2, 0, 6.95], [xb, 0.14, 7.0], FIN.WOOD);
  A.box([xb - 0.03, 2.5, 1.0], [xb, 2.57, 7.0], FIN.WOOD);
  A.box([23.2, 2.5, 1.0], [xb, 2.57, 1.03], FIN.WOOD);
  A.box([23.2, 2.5, 6.97], [xb, 2.57, 7.0], FIN.WOOD);
  for (const z of [1.9, 4.9]) {
    A.box([xb - 0.1, 0.94, z - 0.08], [xb + 0.3, 1.0, z + 1.28], FIN.STONE);
    A.box([xb + 0.1, 1.0, z + 0.57], [xb + 0.16, 2.3, z + 0.63], FIN.WOOD);
    A.box([xb + 0.1, 1.62, z], [xb + 0.16, 1.68, z + 1.2], FIN.WOOD);
  }
  A.box([24.6, 0, 2.6], [26.9, 0.012, 5.4], FIN.RUNNER);

  // ...and as it is: every point pushed along its line of sight from the
  // doorway, further on the left and nearer on the right. Straight lines stay
  // straight and the view from E does not change at all.
  const Ew = kit.P(E);
  const cw = kit.P(c);
  const out = W.geo.ames;
  for (let i = 0; i < A.p.length; i += 3) {
    const q = [A.p[i] - Ew[0], A.p[i + 1] - Ew[1], A.p[i + 2] - Ew[2]];
    const s = 1 / (1 + cw[0] * q[0] + cw[1] * q[1] + cw[2] * q[2]);
    out.p.push(Ew[0] + q[0] * s, Ew[1] + q[1] * s, Ew[2] + q[2] * s);
  }
  out.n.push(...A.n); // lit as the room it pretends to be
  out.f.push(...A.f);
  W.ames = { E: Ew, c: cw, up };

  // what is solid: the true floor is a plane tilted sideways, the true back
  // wall runs away to the left. Both are built from thin slices.
  const truly = (ap) => {
    const q = [ap[0] - E[0], ap[1] - E[1], ap[2] - E[2]];
    const s = 1 / (1 + c[2] * q[2]);
    return [E[0] + q[0] * s, E[1] + q[1] * s, E[2] + q[2] * s];
  };
  const zl = truly([E[0], 0, 1.0])[2];
  const zr = truly([E[0], 0, 7.0])[2];
  const SL = 0.2;
  const sliceOf = (z) => Math.floor((z - zl) / SL);
  const floorAt = (z) => E[1] * c[2] * (zl + (sliceOf(z) + 0.5) * SL - E[2]);
  const backAt = (z) => E[0] + depth * (1 - c[2] * (z - E[2]));
  for (let i = 0; zl + i * SL < zr; i++) {
    const z0 = zl + i * SL;
    const zm = z0 + SL / 2;
    const top = floorAt(zm);
    const back = backAt(zm);
    solid([22.99, top - 0.6, z0], [back + 0.35, top, z0 + SL]);
    solid([back, top, z0], [back + 0.35, top + 4.4, z0 + SL]);
  }
  solid([23, -1.4, zl - 0.35], [backAt(zl) + 0.4, 4.4, zl]);
  solid([23, -0.4, zr], [backAt(zr) + 0.4, 3.6, zr + 0.35]);
  solid([22.95, -1.4, zl], [23.2, 4.4, 3.5]);
  solid([22.95, -0.4, 4.5], [23.2, 3.6, zr]);
  W.indoor.push(boxOf(kit, [L + T, -1.6, zl - 0.4], [backAt(zl) + 0.5, 4.5, zr + 0.4]));
  W.marks.crookedDoor = boxOf(kit, [21.6, -0.2, 3.2], [23.25, 2, 4.8]);
  W.marks.crookedIn = boxOf(kit, [25.2, -1.5, zl], [backAt(zl), 3, zr]);

  // inhabitants, all the same height: one looks a giant, one a child, and a
  // third changes size as it crosses the room
  const stand = (ap, face) => {
    const p = truly(ap);
    p[1] = floorAt(p[2]);
    W.figures.push({ kind: 'stand', up, pos: kit.P(p), face: kit.P(face), room: 'crooked', sway: true, dark: false });
  };
  stand([E[0] + 4.5, 0, 6.3], [-1, 0, -0.35]);
  stand([E[0] + 4.5, 0, 1.9], [-1, 0, 0.35]);
  const a = truly([E[0] + 3.9, 0, 2.7]);
  const b = truly([E[0] + 3.9, 0, 5.7]);
  a[1] = floorAt(a[2]);
  b[1] = floorAt(b[2]);
  W.figures.push({ kind: 'walk', up, path: [kit.P(a), kit.P(b)], pingpong: true, speed: 0.55, dark: true, room: 'crooked', prop: 'tray' });

  // the prize stands in the far corner, which is much further than it looks
  const pp = truly([E[0] + 4.75, 0, 1.45]);
  pp[1] = floorAt(pp[2]);
  block(I, [pp[0] - 0.28, pp[1] - 0.2, pp[2] - 0.28], [pp[0] + 0.28, pp[1] + 0.9, pp[2] + 0.28], FIN.STONE);
  I.box([pp[0] - 0.33, pp[1] + 0.9, pp[2] - 0.33], [pp[0] + 0.33, pp[1] + 0.96, pp[2] + 0.33], FIN.STONE);
  W.pieces.push({ id: kit.PIECE_OF[1], pos: kit.P([pp[0], pp[1] + 1.5, pp[2]]), up, room: 'crooked' });
}
