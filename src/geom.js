import * as THREE from 'three';

// Surface finishes. The hatch shader picks albedo and pattern from these ids.
export const FIN = {
  PLASTER: 0,
  FLOOR: 1, // faces whose normal is +X/+Y/+Z get that gravity's paving
  STONE: 2,
  BRICK: 3,
  FOLIAGE: 4,
  FIGURE: 5,
  FIGURE_DARK: 6,
  WOOD: 7,
  GROUND: 8,
  RUNNER: 9,
  CURIO: 10,
  SHELL: 11, // plaster inside, brick on faces that look outward
  WATER: 12, // 12..15: flowing along +u, -u, +v, -v of the surface; +0.25 = falling
};

// Finish id for water on a face whose normal is along world axis `n`,
// flowing along world axis `f` in direction `sign`.
export function waterFin(n, f, sign, falling = false) {
  const u = (n + 1) % 3; // the shader's first surface coordinate for this face
  return FIN.WATER + (f === u ? 0 : 2) + (sign > 0 ? 0 : 1) + (falling ? 0.25 : 0);
}

const _v = new THREE.Vector3();
const _n = new THREE.Vector3();
const _nm = new THREE.Matrix3();

// The world is symmetric under the rotation (x,y,z) -> (z,x,y), which carries
// the "up = +Y" architecture to "up = +Z" and then "up = +X". Everything is
// authored once for up = +Y and stamped through `perm` = 0, 1, 2.
export function permPoint(p, k) {
  const out = [0, 0, 0];
  for (let i = 0; i < 3; i++) out[(i + k) % 3] = p[i];
  return out;
}

export function permMatrix(k) {
  const m = new THREE.Matrix4();
  const e = [0, 0, 0, 0, 0, 0, 0, 0, 0];
  // column i is the unit vector of axis (i + k) % 3
  for (let i = 0; i < 3; i++) e[i * 3 + ((i + k) % 3)] = 1;
  m.set(e[0], e[3], e[6], 0, e[1], e[4], e[7], 0, e[2], e[5], e[8], 0, 0, 0, 0, 1);
  return m;
}

export class Geo {
  constructor() {
    this.p = [];
    this.n = [];
    this.f = [];
    this.perm = 0;
    this._pm = permMatrix(0);
  }

  setPerm(k) {
    this.perm = k;
    this._pm = permMatrix(k);
  }

  _tri(a, b, c, n, fin) {
    this.p.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
    this.n.push(n[0], n[1], n[2], n[0], n[1], n[2], n[0], n[1], n[2]);
    this.f.push(fin, fin, fin);
  }

  // Axis-aligned box given in canonical (pre-permutation) coordinates.
  box(min, max, fin, skip = 0) {
    const a = permPoint(min, this.perm);
    const b = permPoint(max, this.perm);
    for (let ax = 0; ax < 3; ax++) {
      const u = (ax + 1) % 3;
      const v = (ax + 2) % 3;
      for (let s = 0; s < 2; s++) {
        if (skip & (1 << (ax * 2 + s))) continue;
        const n = [0, 0, 0];
        n[ax] = s ? 1 : -1;
        const c = s ? b[ax] : a[ax];
        const q = (uu, vv) => {
          const r = [0, 0, 0];
          r[ax] = c;
          r[u] = uu;
          r[v] = vv;
          return r;
        };
        const p00 = q(a[u], a[v]);
        const p10 = q(b[u], a[v]);
        const p11 = q(b[u], b[v]);
        const p01 = q(a[u], b[v]);
        if (s) {
          this._tri(p00, p10, p11, n, fin);
          this._tri(p00, p11, p01, n, fin);
        } else {
          this._tri(p00, p11, p10, n, fin);
          this._tri(p00, p01, p11, n, fin);
        }
      }
    }
  }

  // Flat quad a-b-c-d (counter-clockwise seen from its front), canonical coords.
  quad(a, b, c, d, fin) {
    const A = permPoint(a, this.perm);
    const B = permPoint(b, this.perm);
    const C = permPoint(c, this.perm);
    const D = permPoint(d, this.perm);
    const u = [B[0] - A[0], B[1] - A[1], B[2] - A[2]];
    const v = [D[0] - A[0], D[1] - A[1], D[2] - A[2]];
    const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    const l = Math.hypot(n[0], n[1], n[2]) || 1;
    n[0] /= l;
    n[1] /= l;
    n[2] /= l;
    this._tri(A, B, C, n, fin);
    this._tri(A, C, D, n, fin);
  }

  // Any three.js geometry, placed with `matrix` in canonical space.
  add(geometry, matrix, fin) {
    const g = geometry.index ? geometry.toNonIndexed() : geometry;
    const m = new THREE.Matrix4().multiplyMatrices(this._pm, matrix || new THREE.Matrix4());
    _nm.getNormalMatrix(m);
    const pos = g.attributes.position;
    const nor = g.attributes.normal;
    for (let i = 0; i < pos.count; i++) {
      _v.fromBufferAttribute(pos, i).applyMatrix4(m);
      _n.fromBufferAttribute(nor, i).applyMatrix3(_nm).normalize();
      this.p.push(_v.x, _v.y, _v.z);
      this.n.push(_n.x, _n.y, _n.z);
      this.f.push(fin);
    }
    if (g !== geometry) g.dispose();
  }

  // Box with arbitrary orientation: `basis` columns are its local axes.
  obox(center, half, basis, fin) {
    const g = new THREE.BoxGeometry(half[0] * 2, half[1] * 2, half[2] * 2);
    const m = new THREE.Matrix4().copy(basis).setPosition(center[0], center[1], center[2]);
    this.add(g, m, fin);
    g.dispose();
  }

  build() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
    g.setAttribute('aFinish', new THREE.Float32BufferAttribute(this.f, 1));
    g.computeBoundingSphere();
    g.computeBoundingBox();
    return g;
  }

  get triangles() {
    return this.p.length / 9;
  }
}

// ---------------------------------------------------------------------------
// The Penrose triangle, cut into its three L-shaped bars. Points are on a
// 60-degree lattice [a, b] -> (a + b / 2, b * sqrt(3) / 2); the outer triangle
// has side 9, the bars are 2 wide, the corners are cut by 1. Each bar is the
// previous one turned by a third of a turn, which is the whole trick.
// ---------------------------------------------------------------------------
export function tribarPieces(size = 1) {
  const N = 9;
  const A = [[1, 0], [8, 0], [8, 1], [2, 1], [2, 5], [1, 6]];
  const rho = ([a, b]) => [N - a - b, a];
  const lattice = [A, A.map(rho), A.map(rho).map(rho)];
  const k = size / N;
  const cx = 3 + 3 / 2;
  const cy = (3 * Math.sqrt(3)) / 2;
  return lattice.map((poly) => poly.map(([a, b]) => [(a + b / 2 - cx) * k, ((b * Math.sqrt(3)) / 2 - cy) * k]));
}

// Extruded plate for one bar (or any polygon), finish attribute included.
export function plateGeometry(points, depth, fin) {
  const shape = new THREE.Shape(points.map((p) => new THREE.Vector2(p[0], p[1])));
  const g = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false });
  g.translate(0, 0, -depth / 2);
  return withFinish(g, fin);
}

// Decorate a stock geometry with a constant finish attribute.
export function withFinish(geometry, fin) {
  const g = geometry.index ? geometry.toNonIndexed() : geometry;
  const n = g.attributes.position.count;
  g.setAttribute('aFinish', new THREE.Float32BufferAttribute(new Float32Array(n).fill(fin), 1));
  return g;
}

// Basis whose columns are the given vectors.
export function basisFrom(x, y, z) {
  return new THREE.Matrix4().set(x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0, 0, 0, 0, 1);
}

// Solid of an arch spandrel pair: fills the corners between a rectangular
// opening's top and a semicircular arch. Opening spans u in [u0,u1], spring
// line at v = vs, through thickness t in [t0,t1]. Returned in a local frame
// (u, v, t) = (x, y, z); callers place it with a basis matrix.
export function archSpandrelGeometry(u0, u1, vs, t0, t1, segs = 14) {
  const r = (u1 - u0) / 2;
  const cu = (u0 + u1) / 2;
  const top = vs + r;
  const pos = [];
  const nor = [];
  const tri = (a, b, c, n) => {
    pos.push(...a, ...b, ...c);
    nor.push(...n, ...n, ...n);
  };
  const triS = (a, b, c, na, nb, nc) => {
    pos.push(...a, ...b, ...c);
    nor.push(...na, ...nb, ...nc);
  };
  for (let side = 0; side < 2; side++) {
    // side 0: left spandrel (angles 180 -> 90), side 1: right (0 -> 90)
    const corner = side === 0 ? [u0, top] : [u1, top];
    for (let i = 0; i < segs; i++) {
      const a0 = side === 0 ? Math.PI - (i / segs) * (Math.PI / 2) : (i / segs) * (Math.PI / 2);
      const a1 = side === 0 ? Math.PI - ((i + 1) / segs) * (Math.PI / 2) : ((i + 1) / segs) * (Math.PI / 2);
      const p0 = [cu + r * Math.cos(a0), vs + r * Math.sin(a0)];
      const p1 = [cu + r * Math.cos(a1), vs + r * Math.sin(a1)];
      // front (t1, normal +t) and back (t0, normal -t) caps
      const f0 = [p0[0], p0[1], t1];
      const f1 = [p1[0], p1[1], t1];
      const fc = [corner[0], corner[1], t1];
      const b0 = [p0[0], p0[1], t0];
      const b1 = [p1[0], p1[1], t0];
      const bc = [corner[0], corner[1], t0];
      if (side === 0) {
        tri(fc, f0, f1, [0, 0, 1]);
        tri(bc, b1, b0, [0, 0, -1]);
      } else {
        tri(fc, f1, f0, [0, 0, 1]);
        tri(bc, b0, b1, [0, 0, -1]);
      }
      // intrados, normals pointing to the arch centre
      const n0 = [-Math.cos(a0), -Math.sin(a0), 0];
      const n1 = [-Math.cos(a1), -Math.sin(a1), 0];
      if (side === 0) {
        triS(b0, b1, f1, n0, n1, n1);
        triS(b0, f1, f0, n0, n1, n0);
      } else {
        triS(b0, f1, b1, n0, n1, n1);
        triS(b0, f0, f1, n0, n0, n1);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  return g;
}

// Subtract rectangular holes from a rectangle; returns the remaining rects.
export function rectMinus(rect, holes) {
  let rects = [rect];
  for (const h of holes) {
    const next = [];
    for (const r of rects) {
      if (h.u1 <= r.u0 || h.u0 >= r.u1 || h.v1 <= r.v0 || h.v0 >= r.v1) {
        next.push(r);
        continue;
      }
      if (h.u0 > r.u0) next.push({ u0: r.u0, u1: h.u0, v0: r.v0, v1: r.v1 });
      if (h.u1 < r.u1) next.push({ u0: h.u1, u1: r.u1, v0: r.v0, v1: r.v1 });
      const cu0 = Math.max(r.u0, h.u0);
      const cu1 = Math.min(r.u1, h.u1);
      if (h.v0 > r.v0) next.push({ u0: cu0, u1: cu1, v0: r.v0, v1: h.v0 });
      if (h.v1 < r.v1) next.push({ u0: cu0, u1: cu1, v0: h.v1, v1: r.v1 });
    }
    rects = next;
  }
  return rects;
}
