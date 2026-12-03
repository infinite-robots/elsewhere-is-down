import * as THREE from 'three';

// ---------------------------------------------------------------------------
// Lithograph surface shader.
//
// Lighting comes from three.js' Lambert material (so shadow maps work), but
// the colour is thrown away: only its luminance survives, and is redrawn as
// pen strokes that are anchored to the surface. Stroke spacing is chosen per
// pixel from screen-space derivatives so lines stay about the same distance
// apart on the "paper" at any range, cross-fading between octaves.
//
// Output (one RGBA8 target, no MRT):
//   R  ink coverage, 0 = bare paper, 1 = solid ink
//   GB world normal, octahedral
//   A  finish id / 16 (used by the outline pass to separate materials)
// ---------------------------------------------------------------------------

export const hatchUniforms = {
  uSpacing: { value: 6.0 }, // stroke spacing in device pixels
  uTime: { value: 0 },
  uLightDir: { value: new THREE.Vector3(0.6, 0.66, 0.46).normalize() },
  uAerial: { value: 1 }, // 0 when the whole house is viewed from outside
};

const VERT_PARS = /* glsl */ `
attribute float aFinish;
uniform float uObjSpace;
varying float vFinish;
varying vec3 vHPos;
varying vec3 vHNormal;
varying vec3 vWNormal;
varying vec3 vWPos;
`;

const VERT_MAIN = /* glsl */ `
{
  vec4 wp4 = modelMatrix * vec4(transformed, 1.0);
  vWPos = wp4.xyz;
  vWNormal = normalize(mat3(modelMatrix) * objectNormal);
  vHPos = mix(wp4.xyz, transformed, uObjSpace);
  vHNormal = mix(vWNormal, objectNormal, uObjSpace);
  vFinish = aFinish;
}
`;

const FRAG_PARS = /* glsl */ `
uniform float uSpacing;
uniform float uTime;
uniform float uFlat;
uniform float uAerial;
varying float vFinish;
varying vec3 vHPos;
varying vec3 vHNormal;
varying vec3 vWNormal;
varying vec3 vWPos;

float h11(float p) { p = fract(p * 0.1031); p *= p + 33.33; p *= p + p; return fract(p); }
float h21(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float vnoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(h21(i), h21(i + vec2(1, 0)), f.x), mix(h21(i + vec2(0, 1)), h21(i + vec2(1, 1)), f.x), f.y);
}

vec2 octEnc(vec3 n) {
  n /= (abs(n.x) + abs(n.y) + abs(n.z));
  vec2 o = n.z >= 0.0 ? n.xy : (1.0 - abs(n.yx)) * vec2(n.x >= 0.0 ? 1.0 : -1.0, n.y >= 0.0 ? 1.0 : -1.0);
  return o * 0.5 + 0.5;
}

// One family of parallel pen strokes. c: coordinate across the strokes,
// a: coordinate along them, fw: change of c per pixel, amt: 0..1 weight.
float strokes(float c, float a, float fw, float amt, float seed) {
  if (amt <= 0.001) return 0.0;
  const float BASE = 0.012;
  float lvl = log2(max(fw * uSpacing, 1e-7) / BASE);
  float n0 = floor(lvl);
  float f = lvl - n0;
  float sp = BASE * exp2(n0);
  float q = c / sp;
#ifdef HATCH_LOW
  // software renderers get steady, unwobbled strokes: a third of the cost
  float kline = floor(q + 0.5);
  float dpx = abs(q - kline) * sp / max(fw, 1e-7);
  float odd = mod(kline, 2.0);
  float keep = mix(1.0, 1.0 - f, odd);
  float lift = 1.0;
  float hw = amt * uSpacing * 0.2;
#else
  // hand wobble, cross-faded between the two octaves so it never pops
  float w0 = vnoise(vec2(a / (sp * 9.0) + seed, floor(q + 0.5) * 0.731)) - 0.5;
  float w1 = vnoise(vec2(a / (sp * 18.0) + seed, floor(q * 0.5 + 0.5) * 0.731)) - 0.5;
  q += mix(w0 * 0.34, w1 * 0.68, f);
  float kline = floor(q + 0.5);
  float dpx = abs(q - kline) * sp / max(fw, 1e-7);
  float odd = mod(kline, 2.0);
  float keep = mix(1.0, 1.0 - smoothstep(0.0, 1.0, f), odd);
  // pressure varies along each stroke; strokes lift off the paper now and then
  float lineId = kline * sp;
  float pr0 = vnoise(vec2(a / (sp * 26.0), lineId * 91.7 + seed));
  float pr1 = vnoise(vec2(a / (sp * 52.0), lineId * 91.7 + seed));
  float pr = mix(pr0, pr1, f);
  float lift = smoothstep(0.12, 0.3, pr + amt * 0.35);
  float hw = amt * (0.5 + 0.9 * pr) * uSpacing * 0.215;
#endif
  float alpha = clamp(hw / 0.45, 0.0, 1.0);
  float line = 1.0 - smoothstep(max(hw, 0.45) - 0.55, max(hw, 0.45) + 0.55, dpx);
  return line * alpha * keep * lift;
}

// Three stroke families on a plane with coordinates uv: along u, along v, diagonal.
float hatchPlane(vec2 uv, vec2 dx, vec2 dy, float dark, float seed, float swap) {
  vec2 p = mix(uv, uv.yx, swap);
  vec2 px = mix(dx, dx.yx, swap);
  vec2 py = mix(dy, dy.yx, swap);
  float a1 = smoothstep(0.05, 0.50, dark);
  float a2 = smoothstep(0.38, 0.78, dark);
  float a3 = smoothstep(0.66, 0.98, dark);
  float fwv = length(vec2(px.y, py.y));
  float fwu = length(vec2(px.x, py.x));
  float ink = strokes(p.y, p.x, fwv, a1, seed);
  ink = max(ink, strokes(p.x, p.y, fwu, a2, seed + 17.0) * 0.92);
  if (a3 > 0.001) {
    vec2 d = vec2(p.x + p.y, p.x - p.y) * 0.7071;
    vec2 ddx = vec2(px.x + px.y, px.x - px.y) * 0.7071;
    vec2 ddy = vec2(py.x + py.y, py.x - py.y) * 0.7071;
    ink = max(ink, strokes(d.x, d.y, length(vec2(ddx.x, ddy.x)), a3, seed + 41.0) * 0.9);
  }
  return ink;
}

float lineAA(float d, float fw, float halfWidthPx) {
  // d: distance to a line in world units, fw: world units per pixel
  float px = d / max(fw, 1e-6);
  return 1.0 - smoothstep(halfWidthPx - 0.6, halfWidthPx + 0.6, px);
}

// Joints of a rectangular grid, fading out when cells shrink to a few pixels.
float gridLines(vec2 uv, vec2 cell, vec2 fwuv, float wpx) {
  vec2 g = abs(fract(uv / cell + 0.5) - 0.5) * cell;
  float lx = lineAA(g.x, fwuv.x, wpx) * clamp(cell.x / fwuv.x / 7.0 - 0.6, 0.0, 1.0);
  float ly = lineAA(g.y, fwuv.y, wpx) * clamp(cell.y / fwuv.y / 7.0 - 0.6, 0.0, 1.0);
  return max(lx, ly);
}

float leafField(vec3 q) {
  return vnoise(q.xy + q.z * 0.71) * 0.6 + vnoise(q.yz * 1.9 + q.x * 0.53) * 0.4;
}

// Returns albedo in x, directly drawn ink (joints, ornament) in y and how
// much ordinary hatching the surface takes in z.
vec3 finishPattern(float fin, vec3 pos, vec3 N, vec3 dpx, vec3 dpy, float lit) {
  float hatchAmt = 1.0;
  vec3 an = abs(N);
  float albedo = 0.93;
  float ink = 0.0;
  vec2 uv; vec2 dx; vec2 dy; float axis; float sgn;
  if (an.x > an.y && an.x > an.z) { uv = pos.yz; dx = dpx.yz; dy = dpy.yz; axis = 0.0; sgn = N.x; }
  else if (an.y > an.z) { uv = pos.zx; dx = dpx.zx; dy = dpy.zx; axis = 1.0; sgn = N.y; }
  else { uv = pos.xy; dx = dpx.xy; dy = dpy.xy; axis = 2.0; sgn = N.z; }
  vec2 fwuv = vec2(length(vec2(dx.x, dy.x)), length(vec2(dx.y, dy.y)));
  float flat_ = step(0.985, max(an.x, max(an.y, an.z)));
#ifdef HATCH_LOW
  float mott = 0.5;
#else
  float mott = vnoise(uv * 0.55 + axis * 13.0) * 0.6 + vnoise(uv * 2.3 + 5.0) * 0.4;
#endif

  if (fin < 0.5) { // plaster
    albedo = 0.9 + 0.07 * mott;
  } else if (fin < 1.5 || fin > 10.5) { // floor / shell
    bool paved = fin < 1.5 && sgn > 0.0 && flat_ > 0.5;
    bool outer = fin > 10.5 && sgn > 0.0 && flat_ > 0.5;
    if (paved) {
      if (axis > 0.5 && axis < 1.5) {
        // +Y: square tiles, two tones
        vec2 c = floor(uv);
        float chk = mod(c.x + c.y, 2.0);
        albedo = mix(0.97, 0.80, chk) - 0.05 * h21(c);
        ink = gridLines(uv, vec2(1.0), fwuv, 0.6) * 0.55;
      } else if (axis < 0.5) {
        // +X: long boards with staggered butt joints
        float row = floor(uv.y / 0.32);
        float off = h11(row * 7.13) * 3.0;
        float bid = floor((uv.x + off) / 3.0);
        albedo = 0.80 + 0.14 * h21(vec2(row, bid));
        float jy = abs(fract(uv.y / 0.32 + 0.5) - 0.5) * 0.32;
        float jx = abs(fract((uv.x + off) / 3.0 + 0.5) - 0.5) * 3.0;
        float fade = clamp(0.32 / fwuv.y / 7.0 - 0.6, 0.0, 1.0);
        ink = max(lineAA(jy, fwuv.y, 0.55), lineAA(jx, fwuv.x, 0.55)) * 0.6 * fade;
      } else {
        // +Z: lozenge paving
        vec2 r = vec2(uv.x + uv.y, uv.x - uv.y) * 0.7071 / 0.8;
        vec2 c = floor(r);
        float chk = mod(c.x + c.y, 2.0);
        albedo = mix(0.96, 0.84, chk) - 0.04 * h21(c + 3.0);
        vec2 fwr = vec2(fwuv.x + fwuv.y) * 0.9;
        ink = gridLines(r, vec2(1.0), fwr, 0.6) * 0.5;
      }
      albedo -= 0.05 * mott;
    } else if (outer) {
      // brick courses on the outside of the house
      float row = floor(uv.y / 0.22);
      float sh = mod(row, 2.0) * 0.3;
      vec2 b = vec2(floor((uv.x + sh) / 0.6), row);
      albedo = 0.66 + 0.2 * h21(b);
      float jy = abs(fract(uv.y / 0.22 + 0.5) - 0.5) * 0.22;
      float jx = abs(fract((uv.x + sh) / 0.6 + 0.5) - 0.5) * 0.6;
      float fade = clamp(0.22 / fwuv.y / 7.0 - 0.6, 0.0, 1.0);
      ink = max(lineAA(jy, fwuv.y, 0.5), lineAA(jx, fwuv.x, 0.5)) * 0.5 * fade;
    } else {
      albedo = 0.9 + 0.07 * mott;
    }
  } else if (fin < 2.5) { // stone
    albedo = 0.86 + 0.08 * mott;
  } else if (fin < 3.5) { // brick
    float row = floor(uv.y / 0.22);
    float sh = mod(row, 2.0) * 0.3;
    vec2 b = vec2(floor((uv.x + sh) / 0.6), row);
    albedo = 0.62 + 0.22 * h21(b);
    float jy = abs(fract(uv.y / 0.22 + 0.5) - 0.5) * 0.22;
    float jx = abs(fract((uv.x + sh) / 0.6 + 0.5) - 0.5) * 0.6;
    float fade = clamp(0.22 / fwuv.y / 7.0 - 0.6, 0.0, 1.0);
    ink = max(lineAA(jy, fwuv.y, 0.5), lineAA(jx, fwuv.x, 0.5)) * 0.5 * fade;
  } else if (fin < 4.5) { // foliage: scalloped contour scribble instead of straight hatching
#ifdef HATCH_LOW
    albedo = 0.55;
    float D = clamp(1.0 - albedo * lit * (0.7 + 0.6 * lit), 0.0, 1.0);
    ink = step(1.0 - D * 0.9, h21(floor(pos.xy * 23.0 + pos.z * 17.0))) * 0.85;
#else
    const float FS = 8.5;
    float n = leafField(pos * FS);
    float nx = leafField((pos + dpx) * FS) - n;
    float ny = leafField((pos + dpy) * FS) - n;
    albedo = 0.55;
    float D = clamp(1.0 - albedo * lit * (0.7 + 0.6 * lit) - 0.25 * (n - 0.5), 0.0, 1.0);
    float m = mix(2.2, 7.0, D);
    float g = m * length(vec2(nx, ny));
    float c = abs(fract(n * m) - 0.5);
    float dpxl = c / max(g, 1e-5);
    float w = mix(0.45, 1.1, D);
    ink = (1.0 - smoothstep(w - 0.5, w + 0.6, dpxl)) * clamp(1.5 - g * 3.0, 0.0, 1.0);
    ink = max(ink * 0.95, smoothstep(0.62, 1.0, D) * 0.75);
#endif
    hatchAmt = 0.55;
    albedo = 0.86;
  } else if (fin < 5.5) { // figure, pale
    albedo = 0.95;
  } else if (fin < 6.5) { // figure, dark cloth
    albedo = 0.5;
  } else if (fin < 7.5) { // wood
    albedo = 0.58 + 0.1 * vnoise(uv * vec2(1.5, 14.0));
  } else if (fin < 8.5) { // garden ground
    albedo = 0.9 + 0.08 * mott;
    float st = h21(floor(uv * 55.0));
    ink = step(0.975, st) * 0.5 * clamp(1.0 / (fwuv.x * 55.0) - 0.4, 0.0, 1.0);
  } else if (fin < 9.5) { // carpet runner: the path that goes up walls
    // across coordinate is whichever is narrower, found from world position
    albedo = 0.44;
    vec2 d = vec2(uv.x + uv.y, uv.x - uv.y) * 0.7071 / 0.2;
    vec2 g = abs(fract(d) - 0.5);
    float diamond = smoothstep(0.30, 0.36, max(g.x, g.y));
    albedo = mix(0.42, 0.74, diamond);
  } else if (fin < 10.5) { // curio: almost untouched paper
    albedo = 1.12;
  }
  return vec3(albedo, ink, hatchAmt);
}
`;

const FRAG_OUT = /* glsl */ `
{
  vec3 N = normalize(vWNormal);
  vec3 HN = normalize(vHNormal);
  vec3 dpx = dFdx(vHPos);
  vec3 dpy = dFdy(vHPos);
  // Lambert from three (with shadows) arrives in outgoingLight.
  float direct = clamp(outgoingLight.r, 0.0, 1.0);
  // Ambient: each face direction has its own grey, so the three floors and
  // the three ceilings stay distinct even in shadow.
  vec3 w = N * N;
  vec3 pos_ = vec3(0.71, 0.75, 0.68);
  vec3 neg_ = vec3(0.65, 0.45, 0.70);
  float amb = dot(w, mix(neg_, pos_, step(0.0, N)));
  float lit = amb + direct * 0.40;
  vec3 pat = finishPattern(vFinish, vHPos, HN, dpx, dpy, lit);
  float tone = pat.x * lit;
#ifndef HATCH_LOW
  // a little unevenness, as if the stone was worked by hand
  tone *= 0.94 + 0.12 * vnoise(vHPos.xy * 0.35 + vHPos.z * 0.27);
#endif
  // aerial perspective
  float dist = length(vWPos - cameraPosition);
  tone = mix(tone, 1.0, 0.55 * uAerial * smoothstep(22.0, 75.0, dist));
  float dark = clamp(1.0 - tone, 0.0, 1.0);
  dark = mix(dark, 0.0, uFlat) * pat.z;

  // Triplanar hatching in the hatch space.
  vec3 an = abs(HN);
  float ink = 0.0;
#ifdef HATCH_LOW
  if (an.x > an.y && an.x > an.z) ink = hatchPlane(vHPos.yz, dpx.yz, dpy.yz, dark, 3.0, 0.0);
  else if (an.y > an.z) ink = hatchPlane(vHPos.zx, dpx.zx, dpy.zx, dark, 11.0, 0.0);
  else ink = hatchPlane(vHPos.xy, dpx.xy, dpy.xy, dark, 23.0, 0.0);
#else
  vec3 wts = pow(an, vec3(6.0));
  wts /= (wts.x + wts.y + wts.z);
  if (wts.x > 0.02) ink += wts.x * hatchPlane(vHPos.yz, dpx.yz, dpy.yz, dark, 3.0, 0.0);
  if (wts.y > 0.02) ink += wts.y * hatchPlane(vHPos.zx, dpx.zx, dpy.zx, dark, 11.0, 0.0);
  if (wts.z > 0.02) ink += wts.z * hatchPlane(vHPos.xy, dpx.xy, dpy.xy, dark, 23.0, 0.0);
#endif
  // a crayon wash under the strokes carries the deepest tones
  float wash = smoothstep(0.6, 1.0, dark);
  ink = max(ink, 0.0) * (0.86 + 0.14 * dark);
  ink = 1.0 - (1.0 - ink) * (1.0 - 0.62 * wash * wash);
  ink = max(ink, pat.y * mix(1.0, 0.5 + 0.5 * tone, pat.z));

  gl_FragColor = vec4(clamp(ink, 0.0, 1.0), octEnc(N), (vFinish + 0.5) / 16.0);
}
`;

const allMaterials = [];

// 'low' drops the stroke wobble, pressure noise and triplanar blending.
export function setHatchTier(low) {
  for (const m of allMaterials) {
    m.defines = low ? { HATCH_LOW: '' } : {};
    m.needsUpdate = true;
  }
}

function patch(material, objSpace) {
  allMaterials.push(material);
  material.defines = {};
  material.userData.uObjSpace = { value: objSpace ? 1 : 0 };
  material.userData.uFlat = { value: 0 };
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uSpacing = hatchUniforms.uSpacing;
    shader.uniforms.uTime = hatchUniforms.uTime;
    shader.uniforms.uAerial = hatchUniforms.uAerial;
    shader.uniforms.uObjSpace = material.userData.uObjSpace;
    shader.uniforms.uFlat = material.userData.uFlat;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\n' + VERT_PARS)
      .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\n' + VERT_MAIN);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\n' + FRAG_PARS)
      .replace('#include <opaque_fragment>', FRAG_OUT)
      .replace('#include <tonemapping_fragment>', '')
      .replace('#include <colorspace_fragment>', '')
      .replace('#include <fog_fragment>', '')
      .replace('#include <premultiplied_alpha_fragment>', '')
      .replace('#include <dithering_fragment>', '');
  };
  material.customProgramCacheKey = () => 'hatch';
  return material;
}

export function makeHatchMaterial({ objSpace = false } = {}) {
  const m = new THREE.MeshLambertMaterial({ color: 0xffffff });
  m.toneMapped = false;
  // drawn after a depth pre-pass; the nudge keeps LEQUAL robust across drivers
  m.polygonOffset = true;
  m.polygonOffsetFactor = 0;
  m.polygonOffsetUnits = -4;
  return patch(m, objSpace);
}
