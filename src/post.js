import * as THREE from 'three';

// ---------------------------------------------------------------------------
// The "printing" pass: takes the ink/normal buffer and the depth buffer and
// pulls a print from them. Contours come from depth and normal
// discontinuities, slightly wobbled; ink is broken up by a lithographic
// crayon grain; everything sits on warm, fibrous paper.
// ---------------------------------------------------------------------------

const FRAG = /* glsl */ `
precision highp float;
uniform sampler2D tScene;
uniform sampler2D tDepth;
uniform vec2 uRes;
uniform float uNear;
uniform float uFar;
uniform float uTime;
uniform float uFade;      // 0 = picture, 1 = blank paper
uniform float uPx;        // device pixel scale for line weights
uniform float uVignette;
uniform float uAerial;
in vec2 vUv;
out vec4 outColor;

float h21(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float vnoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(h21(i), h21(i + vec2(1, 0)), f.x), mix(h21(i + vec2(0, 1)), h21(i + vec2(1, 1)), f.x), f.y);
}
vec3 octDec(vec2 e) {
  e = e * 2.0 - 1.0;
  vec3 v = vec3(e.xy, 1.0 - abs(e.x) - abs(e.y));
  float t = max(-v.z, 0.0);
  v.x += v.x >= 0.0 ? -t : t;
  v.y += v.y >= 0.0 ? -t : t;
  return normalize(v);
}
float viewZ(vec2 uv) {
  float d = texture(tDepth, uv).x;
  float z = d * 2.0 - 1.0;
  return 2.0 * uNear * uFar / (uFar + uNear - z * (uFar - uNear));
}

void main() {
  vec2 px = 1.0 / uRes;
  vec2 fc = vUv * uRes;

#ifdef LOW
  vec2 uv = vUv;
#else
  // the pen never follows an edge perfectly
  vec2 wob = vec2(vnoise(fc / (38.0 * uPx)), vnoise(fc / (38.0 * uPx) + 71.3)) - 0.5;
  vec2 uv = vUv + wob * px * 1.5 * uPx;
#endif

  vec4 c = texture(tScene, uv);
  float zc = viewZ(uv);
  vec3 nc = octDec(c.yz);

  float r = 1.0 * uPx;
  vec2 o[4];
  o[0] = vec2(r, 0.0); o[1] = vec2(-r, 0.0); o[2] = vec2(0.0, r); o[3] = vec2(0.0, -r);
  float zsum = 0.0;
  float zmin = zc;
  float nEdge = 0.0;
  float idEdge = 0.0;
  for (int i = 0; i < 4; i++) {
    vec2 u2 = uv + o[i] * px;
    vec4 s = texture(tScene, u2);
    float z = viewZ(u2);
    zsum += z;
    zmin = min(zmin, z);
    vec3 n = octDec(s.yz);
    nEdge = max(nEdge, 1.0 - dot(n, nc));
    idEdge = max(idEdge, step(0.03, abs(s.a - c.a)));
  }
  // second difference of depth: zero on any flat plane, large at silhouettes
  float lap = abs(zsum - 4.0 * zc) / max(zmin, 0.05);
  float sil = smoothstep(0.012, 0.04, lap);
  float crease = smoothstep(0.08, 0.35, nEdge);
  float matEdge = idEdge * 0.55;
  float nearFade = 1.0 - 0.55 * uAerial * smoothstep(18.0, 70.0, zmin);
  float edge = max(max(sil, crease * 0.8), matEdge) * nearFade;
  // sky: nothing drawn there
  float sky = step(uFar * 0.98, zc);

  float ink = c.r * (1.0 - sky);

  // soft contact shading in corners: a coarse, cheap occlusion estimate
  float occ = 0.0;
#ifndef LOW
  if (sky < 0.5) {
    float rr = 9.0 * uPx;
    for (int i = 0; i < 6; i++) {
      float a = float(i) * 1.0472 + h21(fc) * 6.283;
      vec2 u2 = uv + vec2(cos(a), sin(a)) * px * rr * (1.0 + float(i & 1));
      float z = viewZ(u2);
      float dz = (zc - z) / zc;
      occ += smoothstep(0.004, 0.03, dz) * (1.0 - smoothstep(0.06, 0.2, dz));
    }
    occ = occ / 6.0;
  }
#endif
  ink = 1.0 - (1.0 - ink) * (1.0 - occ * 0.42);

  // lithographic grain: ink only sticks to the tooth of the stone
  float g1 = h21(floor(fc / uPx) + 0.5);
  float g2 = vnoise(fc / (2.6 * uPx));
  float grain = g1 * 0.55 + g2 * 0.45;
  float body = smoothstep(0.0, 1.0, ink * 1.18 + (grain - 0.5) * 0.42 * (1.0 - ink * 0.6));
  body = mix(ink, body, 0.85);

  float lineInk = edge * (0.82 + 0.18 * grain);
  float total = clamp(max(body, lineInk), 0.0, 1.0);

  // paper
#ifdef LOW
  float fib = 0.5;
  float blot = 0.5;
#else
  float fib = vnoise(fc / (uPx * vec2(90.0, 7.0))) * 0.5 + vnoise(fc / (uPx * vec2(5.0, 60.0))) * 0.5;
  float blot = vnoise(fc / (uPx * 240.0));
#endif
  vec3 paper = vec3(0.937, 0.910, 0.850) * (0.965 + 0.05 * fib) * (0.97 + 0.05 * blot);
  paper -= 0.02 * (g1 - 0.5);
  vec3 inkCol = vec3(0.105, 0.098, 0.094);

  vec2 q = vUv - 0.5;
  float vig = smoothstep(0.35, 0.95, length(q * vec2(1.0, 0.85)) * 1.25);
  paper *= 1.0 - 0.16 * vig * uVignette;

  total = mix(total, 0.0, uFade);
  vec3 col = mix(paper, inkCol, total * 0.94);
  outColor = vec4(col, 1.0);
}
`;

const VERT = /* glsl */ `
in vec3 position;
out vec2 vUv;
void main() {
  vUv = position.xy * 0.5 + 0.5;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

export class Printer {
  constructor(renderer) {
    this.renderer = renderer;
    this.target = null;
    this.depthOnly = new THREE.MeshBasicMaterial({ colorWrite: false });
    this.prepass = true;
    this.material = new THREE.RawShaderMaterial({
      defines: {},
      glslVersion: THREE.GLSL3,
      vertexShader: VERT,
      fragmentShader: FRAG,
      depthTest: false,
      depthWrite: false,
      uniforms: {
        tScene: { value: null },
        tDepth: { value: null },
        uRes: { value: new THREE.Vector2(1, 1) },
        uNear: { value: 0.1 },
        uFar: { value: 200 },
        uTime: { value: 0 },
        uFade: { value: 0 },
        uPx: { value: 1 },
        uVignette: { value: 1 },
        uAerial: { value: 1 },
      },
    });
    const tri = new THREE.BufferGeometry();
    tri.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
    this.quad = new THREE.Mesh(tri, this.material);
    this.quad.frustumCulled = false;
    this.scene = new THREE.Scene();
    this.scene.add(this.quad);
    this.cam = new THREE.Camera();
  }

  setTier(low) {
    // software rasterisers pay more for the extra geometry pass than they save
    this.prepass = !low;
    this.material.defines = low ? { LOW: '' } : {};
    this.material.needsUpdate = true;
  }

  setSize(w, h, pxScale) {
    if (this.target) {
      this.target.dispose();
      this.target.depthTexture.dispose();
    }
    const depth = new THREE.DepthTexture(w, h);
    depth.type = THREE.UnsignedIntType;
    depth.minFilter = depth.magFilter = THREE.NearestFilter;
    this.target = new THREE.WebGLRenderTarget(w, h, {
      minFilter: THREE.NearestFilter,
      magFilter: THREE.NearestFilter,
      type: THREE.UnsignedByteType,
      depthTexture: depth,
      depthBuffer: true,
      stencilBuffer: false,
    });
    const u = this.material.uniforms;
    u.tScene.value = this.target.texture;
    u.tDepth.value = depth;
    u.uRes.value.set(w, h);
    u.uPx.value = pxScale;
  }

  render(scene, camera, time) {
    const r = this.renderer;
    const u = this.material.uniforms;
    u.uNear.value = camera.near;
    u.uFar.value = camera.far;
    u.uTime.value = time;
    r.setRenderTarget(this.target);
    r.setClearColor(0x008080, 0); // ink 0, flat normal, id 0
    r.clear(true, true, false);
    // depth first, so the costly hatch shader runs once per pixel
    const auto = r.autoClear;
    r.autoClear = false;
    if (this.prepass) {
      scene.overrideMaterial = this.depthOnly;
      r.render(scene, camera);
      scene.overrideMaterial = null;
    }
    r.render(scene, camera);
    r.autoClear = auto;
    r.setRenderTarget(null);
    r.render(this.scene, this.cam);
  }
}
