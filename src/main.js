import * as THREE from 'three';
import { buildWorld, L } from './world.js';
import { Geo, FIN, basisFrom, tribarPieces, plateGeometry } from './geom.js';
import { WATERFALL_LIFT } from './rooms.js';
import { makeHatchMaterial, hatchUniforms, setHatchTier } from './materials.js';
import { Printer } from './post.js';
import { Player, BODY, frameForUp } from './player.js';
import { Figure, makeCurio, CURIO_NAMES } from './figures.js';
import { Sound } from './audio.js';

const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(location.search);
const canvas = $('view');

// ---------------------------------------------------------------------------
// renderer
// ---------------------------------------------------------------------------
let renderer;
try {
  renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false, stencil: false, powerPreference: 'high-performance' });
  if (!renderer.capabilities.isWebGL2) throw new Error('no webgl2');
} catch (e) {
  $('title').classList.add('hidden');
  $('fail').classList.remove('hidden');
  throw e;
}
renderer.setPixelRatio(1);
renderer.shadowMap.enabled = params.get('shadows') !== '0';
renderer.shadowMap.autoUpdate = false;

// Quality. Real GPUs get the full treatment and only step down if drawing
// itself is slow. Software rasterisers (SwiftShader, llvmpipe) start at the
// bottom: a small buffer, steady strokes, one-tap static shadows.
const glName = (() => {
  const gl = renderer.getContext();
  const ext = gl.getExtension('WEBGL_debug_renderer_info');
  return ext ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)) : '';
})();
const software = /swiftshader|llvmpipe|software|basic render/i.test(glName);
const wantLow = params.has('q') ? params.get('q') === 'low' : software;
const quality = {
  scale: params.has('scale') ? parseFloat(params.get('scale')) : 1,
  targetH: !params.has('scale') && !params.has('adapt') && wantLow ? (/llvmpipe/i.test(glName) ? 450 : 300) : 0,
  low: wantLow,
  dynamicShadows: params.has('shadows') ? params.get('shadows') === 'live' : !wantLow,
  locked: params.has('scale') || params.has('lock'),
  rung: 0,
  displayMs: 0, // frame interval the display itself imposes, once known
};

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(74, 1, 0.08, 170);
const printer = new Printer(renderer);

// ---------------------------------------------------------------------------
// world
// ---------------------------------------------------------------------------
const world = buildWorld();
const matWorld = makeHatchMaterial();
const matFigure = makeHatchMaterial({ objSpace: true });
const matCurio = makeHatchMaterial({ objSpace: true });
matCurio.side = THREE.DoubleSide;
// interiors the sun does not reach; the object-space one draws every copy of
// a repeated room with the same strokes
const matIndoor = makeHatchMaterial({ indoor: true });
const matIndoorObj = makeHatchMaterial({ objSpace: true, indoor: true });
const matAmes = makeHatchMaterial({ indoor: true, ames: world.ames });

function addMesh(geo, cast, receive, material = matWorld, offset = null) {
  const m = new THREE.Mesh(geo.isBufferGeometry ? geo : geo.build(), material);
  m.castShadow = cast;
  m.receiveShadow = receive;
  m.matrixAutoUpdate = false;
  m.frustumCulled = false;
  if (offset) {
    m.position.fromArray(offset);
    m.updateMatrix();
  }
  scene.add(m);
  return m;
}
const meshes = {
  inner: addMesh(world.geo.inner, true, true),
  shell: addMesh(world.geo.shell, false, true),
  out: addMesh(world.geo.out, true, true),
  high: addMesh(world.geo.high, false, true),
  decal: addMesh(world.geo.decal, false, true),
  fine: addMesh(world.geo.fine, false, true),
  ceil: world.geo.ceil.map((g) => addMesh(g, false, true)),
  court: addMesh(world.geo.court, true, true),
  water: addMesh(world.geo.water, false, true),
  margin: addMesh(world.geo.margin, false, false),
};
// rooms that are hidden when the house is seen from outside
const stairGeo = world.geo.penrose.build();
// the turns of the endless stair above and below the real one are only drawn
// while the walker is on it: seen from anywhere else they would give it away
const stairCopies = [...world.stair.offsets.map((o) => addMesh(stairGeo, false, false, matIndoorObj, o)), addMesh(world.geo.penroseEnds, false, false, matIndoor)];
const inside = [
  addMesh(world.geo.indoor, false, false, matIndoor),
  addMesh(world.geo.towerUp, false, false, matIndoorObj, [0, WATERFALL_LIFT, 0]),
  addMesh(stairGeo, false, false, matIndoorObj),
  addMesh(world.geo.ames, false, false, matAmes),
];

const sun = new THREE.DirectionalLight(0xffffff, Math.PI);
{
  const c = new THREE.Vector3(15, 7, 10);
  sun.position.copy(c).addScaledVector(hatchUniforms.uLightDir.value, 90);
  sun.target.position.copy(c);
  sun.castShadow = true;
  const sc = sun.shadow.camera;
  sc.left = -42;
  sc.right = 42;
  sc.top = 42;
  sc.bottom = -42;
  sc.near = 20;
  sc.far = 165;
  sun.shadow.bias = -0.0005;
  sun.shadow.normalBias = 0.04;
  scene.add(sun, sun.target);
}

const figures = world.figures.map((spec) => {
  const f = new Figure(spec, spec.room ? matIndoorObj : matFigure, world);
  scene.add(f.root);
  return f;
});
figures.forEach((f) => {
  if (f.spec.follow !== undefined) f.leader = figures[f.spec.follow];
});

const curios = world.curios.map((c, i) => {
  const mesh = makeCurio(c.kind, matCurio);
  const holder = new THREE.Group();
  holder.position.set(c.pos[0], c.pos[1], c.pos[2]);
  holder.quaternion.copy(frameForUp(c.up));
  holder.add(mesh);
  scene.add(holder);
  return { ...c, mesh, holder, found: false, t: i * 1.7, shrink: 1 };
});

// ---- the three bars of the triangle ----------------------------------------
const BAR_NAMES = ['the pale bar', 'the grey bar', 'the dark bar'];
const barShapes = tribarPieces(1);
const bars = world.pieces
  .slice()
  .sort((a, b) => a.id - b.id)
  .map((p) => {
    const pts = barShapes[p.id];
    const cx = pts.reduce((s, q) => s + q[0], 0) / pts.length;
    const cy = pts.reduce((s, q) => s + q[1], 0) / pts.length;
    const g = plateGeometry(pts.map((q) => [(q[0] - cx) * 0.62, (q[1] - cy) * 0.62]), 0.07, FIN.CURIO);
    const mesh = new THREE.Mesh(g, p.room === 'waterfall' ? matCurio : matIndoorObj);
    mesh.castShadow = p.room === 'waterfall';
    const holder = new THREE.Group();
    holder.position.fromArray(p.pos);
    holder.quaternion.copy(frameForUp(p.up));
    holder.add(mesh);
    scene.add(holder);
    return { ...p, mesh, holder, found: false, t: p.id * 2.1, take: 0 };
  });

// ---- the way out --------------------------------------------------------------
const door = {
  state: 'locked', // locked | opening | open
  t: 0,
  open: 0,
  rattle: 0,
  wasNear: false,
  leaves: [],
  set: [],
  group: new THREE.Group(),
};
{
  const { hinges, leaf, emblem } = world.exit;
  hinges.forEach((h, i) => {
    const dir = i === 0 ? 1 : -1;
    const g = new Geo();
    const x0 = Math.min(0, dir * leaf.w);
    const x1 = Math.max(0, dir * leaf.w);
    g.box([x0, 0, -leaf.t / 2], [x1, leaf.h, leaf.t / 2], FIN.WOOD);
    for (const [ya, yb] of [
      [0.25, 1.2],
      [1.45, 2.75],
    ]) {
      g.box([x0 + 0.14, ya, -leaf.t / 2 - 0.025], [x1 - 0.14, yb, -leaf.t / 2], FIN.WOOD);
      g.box([x0 + 0.22, ya + 0.08, -leaf.t / 2 - 0.04], [x1 - 0.22, yb - 0.08, -leaf.t / 2 - 0.025], FIN.PLASTER);
    }
    const hx = dir * (leaf.w - 0.1);
    g.box([hx - 0.03, 1.28, -leaf.t / 2 - 0.09], [hx + 0.03, 1.4, -leaf.t / 2], FIN.FIGURE_DARK);
    const mesh = new THREE.Mesh(g.build(), matFigure);
    mesh.receiveShadow = true;
    const pivot = new THREE.Group();
    pivot.position.fromArray(h);
    pivot.add(mesh);
    door.group.add(pivot);
    door.leaves.push({ pivot, dir });
  });
  const face = basisFrom(emblem.x, emblem.y, emblem.z);
  tribarPieces(emblem.size).forEach((pts, i) => {
    const mesh = new THREE.Mesh(plateGeometry(pts, 0.05, FIN.CURIO), matCurio);
    mesh.applyMatrix4(face);
    mesh.position.set(emblem.centre[0] + emblem.z[0] * 0.03, emblem.centre[1] + emblem.z[1] * 0.03, emblem.centre[2] + emblem.z[2] * 0.03);
    mesh.visible = false;
    door.group.add(mesh);
    door.set.push({ mesh, t: -1 });
  });
  scene.add(door.group);
}

// ---- the mill wheel ---------------------------------------------------------
let wheel = null;
if (world.wheel) {
  const { r, w, pos } = world.wheel;
  const g = new Geo();
  const N = 24;
  for (let i = 0; i < N; i++) {
    const a = (i / N) * Math.PI * 2;
    const rad = [Math.cos(a), Math.sin(a), 0];
    const tan = [-Math.sin(a), Math.cos(a), 0];
    for (const z of [-w / 2, w / 2]) g.obox([rad[0] * r, rad[1] * r, z], [(r * Math.PI) / N + 0.02, 0.055, 0.035], basisFrom(tan, rad, [0, 0, -1]), FIN.WOOD);
    if (i % 2 === 0) g.obox([rad[0] * (r - 0.17), rad[1] * (r - 0.17), 0], [0.2, 0.018, w / 2 - 0.03], basisFrom(rad, tan, [0, 0, 1]), FIN.WOOD);
    if (i % 4 === 0) for (const z of [-w / 2, w / 2]) g.obox([(rad[0] * r) / 2, (rad[1] * r) / 2, z], [r / 2, 0.04, 0.03], basisFrom(rad, tan, [0, 0, 1]), FIN.WOOD);
  }
  g.add(new THREE.CylinderGeometry(0.09, 0.09, 1.56, 10), new THREE.Matrix4().makeRotationX(Math.PI / 2), FIN.WOOD);
  g.add(new THREE.CylinderGeometry(0.22, 0.22, w + 0.1, 12), new THREE.Matrix4().makeRotationX(Math.PI / 2), FIN.WOOD);
  wheel = new THREE.Mesh(g.build(), matFigure);
  wheel.position.fromArray(pos);
  wheel.receiveShadow = true;
  scene.add(wheel);
}

const player = new Player(world);
const avatar = new Figure({ kind: 'stand', up: 1, pos: [0, 0, 0], face: [0, 0, 1], dark: true }, matFigure, world);
avatar.root.visible = false;
scene.add(avatar.root);

const sound = new Sound();

// ---------------------------------------------------------------------------
// state
// ---------------------------------------------------------------------------
const game = {
  state: 'title', // title | play | pause | ending
  stepBack: true, // exterior "print" view
  fade: 0,
  fadeDir: 0,
  fadeThen: null,
  time: 0,
  played: 0, // seconds actually walking
  visited: [false, false, false],
  flips: 0,
  towers: [false, false, false],
  found: 0,
  have: 0, // bars of the triangle
  lastBarAt: 0,
  hintStage: 0,
  escaped: false,
  inBeyond: false,
  said: {},
  dragLook: false,
  touch: false,
};

const input = { moveX: 0, moveY: 0, run: false, lookX: 0, lookY: 0 };
const keys = new Set();
let scripted = null; // test harness can drive the walker

// ---------------------------------------------------------------------------
// HUD
// ---------------------------------------------------------------------------
const rh = [$('rh-x'), $('rh-y'), $('rh-z')];
const towerEls = [...$('towers').children];
const barEls = [0, 1, 2].map((i) => $('bar-' + i));
tribarPieces(64).forEach((pts, i) => barEls[i].setAttribute('points', pts.map((p) => `${p[0].toFixed(2)},${(-p[1]).toFixed(2)}`).join(' ')));
let captionTimer = 0;
let captionAge = 0;
const captionQueue = [];
function say(text, secs = 5) {
  captionQueue.push({ text, secs });
}
// say something once only
function once(key, text, secs = 5) {
  if (game.said[key]) return false;
  game.said[key] = true;
  say(text, secs);
  return true;
}
function updateCaption(dt) {
  const el = $('caption');
  if (captionTimer > 0) {
    captionTimer -= dt;
    captionAge += dt;
    // do not let a line that has been read hold up the next one
    if (captionQueue.length && captionAge > 3.2) captionTimer = Math.min(captionTimer, 0);
    if (captionTimer <= 0) el.classList.remove('show');
    return;
  }
  if (captionTimer > -0.7) {
    captionTimer -= dt; // let the old line fade
    return;
  }
  const next = captionQueue.shift();
  if (next) {
    el.textContent = next.text;
    el.classList.add('show');
    captionTimer = next.secs;
    captionAge = 0;
  }
}
function updateHud() {
  rh.forEach((el, i) => el.classList.toggle('down', i === (player.trans ? player.trans.to : player.up)));
  towerEls.forEach((el, i) => el.classList.toggle('on', game.towers[i]));
  bars.forEach((b) => barEls[b.id].classList.toggle('on', b.found));
  $('curios').textContent = game.found ? `${game.found} of ${curios.length} curios` : '';
}
function goalLine() {
  if (door.state !== 'locked') return game.escaped ? 'The door is open. You have been outside.' : 'The door under the gallery is open. Walk out.';
  if (game.have === 3) return 'You carry all three bars. Take them to the locked door under the gallery.';
  return `Bars of the triangle: ${game.have} of 3. Each floor has one low door marked with a bar.`;
}
function statsLine() {
  const floors = game.visited.filter(Boolean).length;
  const towers = game.towers.filter(Boolean).length;
  return `${floors} of 3 floors stood on · ${towers} of 3 belvederes · ${game.found} of ${curios.length} curios`;
}
const clock = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

let shadowsDirty = true;

// ---------------------------------------------------------------------------
// sizing and quality
// ---------------------------------------------------------------------------
let bufW = 0;
let bufH = 0;
function resize() {
  const w = Math.max(1, window.innerWidth);
  const h = Math.max(1, window.innerHeight);
  const base = Math.min(window.devicePixelRatio || 1, 2);
  if (quality.targetH) quality.scale = Math.min(1, quality.targetH / (h * base));
  // keep the buffer within a pixel budget; hi-dpi panels gain little past it
  const budget = quality.locked ? Infinity : 2.6e6;
  const fit = Math.min(1, Math.sqrt(budget / (w * h * base * base)));
  const dpr = base * quality.scale * fit;
  bufW = Math.max(2, Math.round(w * dpr));
  bufH = Math.max(2, Math.round(h * dpr));
  renderer.setSize(bufW, bufH, false);
  const px = Math.max(1, bufH / 1000);
  printer.setSize(bufW, bufH, px);
  hatchUniforms.uSpacing.value = (quality.low ? 4.4 : 5.0) * px;
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
}
window.addEventListener('resize', resize);

function applyTier() {
  setHatchTier(quality.low);
  printer.setTier(quality.low);
  renderer.shadowMap.type = quality.low ? THREE.BasicShadowMap : THREE.PCFSoftShadowMap;
  const size = Math.min(quality.low ? 2048 : 4096, renderer.capabilities.maxTextureSize);
  if (sun.shadow.map) {
    sun.shadow.map.dispose();
    sun.shadow.map = null;
  }
  sun.shadow.mapSize.set(size, size);
  applyShadowMode();
  resize();
}
function applyShadowMode() {
  // frozen shadows of moving things would be worse than none
  const live = quality.dynamicShadows;
  for (const f of figures) f.root.traverse((o) => o.isMesh && (o.castShadow = live && !f.spec.room));
  avatar.root.traverse((o) => o.isMesh && (o.castShadow = live));
  if (wheel) wheel.castShadow = live;
  shadowsDirty = true;
}

const ladder = [
  () => {
    quality.dynamicShadows = false;
    applyShadowMode();
  },
  () => (quality.scale = 0.8),
  () => (quality.scale = 0.65),
  () => {
    quality.low = true;
    applyTier();
  },
  () => (quality.scale = 0.5),
  () => (quality.scale = 0.4),
  () => (quality.scale = 0.3),
];
let emaMs = 16;
let slowFrames = 0;
// How long one frame really takes to draw, measured by making the GPU finish.
function drawCost() {
  const gl = renderer.getContext();
  const px = new Uint8Array(4);
  const finish = () => gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
  render();
  finish();
  const t0 = performance.now();
  for (let i = 0; i < 2; i++) {
    render();
    finish();
  }
  return (performance.now() - t0) / 2;
}
function adapt(rawMs) {
  if (quality.locked || game.state !== 'play' || quality.targetH) return;
  emaMs += (Math.min(rawMs, 100) - emaMs) * 0.05;
  quality.frameMs = emaMs;
  if (emaMs > Math.max(23, quality.displayMs * 1.35)) slowFrames++;
  else slowFrames = Math.max(0, slowFrames - 2);
  if (slowFrames > 75 && quality.rung < ladder.length) {
    slowFrames = 0;
    // Long frames do not prove slow drawing: a 30 Hz display, a throttled tab
    // or a power-saving mode pace frames too. If drawing takes well under the
    // frame interval, the display sets the pace and quality stays where it is.
    const cost = drawCost();
    quality.drawMs = cost;
    if (cost < emaMs * 0.6) {
      quality.displayMs = emaMs;
      return;
    }
    emaMs = 16;
    ladder[quality.rung++]();
    resize();
  }
}

// ---------------------------------------------------------------------------
// views
// ---------------------------------------------------------------------------
const extCenter = new THREE.Vector3(15.5, 4.6, 4.2);
const TITLE = { x: -0.082, y: -0.03, w: 0.357, h: 0.24 };
function exteriorCamera(t) {
  const sway = Math.sin(t * 0.11) * 0.16;
  const lift = Math.sin(t * 0.073 + 1.3) * 0.05;
  const dir = new THREE.Vector3(1, 0.86 + lift, 1).normalize();
  dir.applyAxisAngle(new THREE.Vector3(0, 1, 0), sway);
  const aspect = camera.aspect;
  camera.near = 30;
  camera.far = 280;
  camera.position.copy(extCenter).addScaledVector(dir, 118);
  camera.up.set(0, 1, 0);
  camera.lookAt(extCenter);
  if (game.state === 'title') {
    // The title page is composed round its own middle: the building from the
    // foot of its gardens to partway up the tall one, full width, with a little
    // paper at the sides. TITLE is that box as this camera sees it, in units of
    // distance: its middle, and half its width and height.
    camera.translateX(TITLE.x * 118);
    camera.translateY(TITLE.y * 118);
    camera.fov = 2 * THREE.MathUtils.radToDeg(Math.atan(Math.max(TITLE.h, TITLE.w / aspect) / 0.94));
  } else {
    camera.fov = aspect > 1.3 ? 25 : 25 * Math.min(2.4, 1.3 / aspect);
  }
  camera.updateProjectionMatrix();
}
function interiorCamera() {
  if (camera.fov !== 74) {
    camera.fov = 74;
    camera.near = 0.08;
    camera.far = 170;
    camera.updateProjectionMatrix();
  }
  player.applyTo(camera);
}
function setStepBack(on) {
  game.stepBack = on;
  meshes.ceil.forEach((m) => (m.visible = !on));
  meshes.high.visible = !on;
  inside.forEach((m) => (m.visible = !on));
  door.group.visible = !on;
  // From out here the margin's guide lines are a fraction of a pixel wide and
  // would only flicker; they belong to the walk past the door.
  meshes.margin.visible = !on;
  bars.forEach((b) => (b.holder.visible = !b.found && (!on || b.room === 'waterfall')));
  hatchUniforms.uAerial.value = on ? 0 : 1;
  printer.material.uniforms.uAerial.value = on ? 0 : 1;
  avatar.root.visible = on && game.state !== 'title';
  shadowsDirty = true;
}
function pageTurn(then) {
  game.fadeDir = 1;
  game.fadeThen = then;
}

// ---------------------------------------------------------------------------
// game flow
// ---------------------------------------------------------------------------
function enter() {
  sound.start();
  sound.setKey(player.up);
  $('title').classList.add('fading');
  setTimeout(() => $('title').classList.add('hidden'), 750);
  pageTurn(() => {
    setStepBack(false);
    game.state = 'play';
    $('hud').classList.remove('hidden');
    game.visited[player.up] = true;
    say('The way out is in front of you, and locked. The triangle over it wants its three bars.', 6.5);
    say(game.touch ? 'Left thumb walks. Right thumb looks.' : 'W A S D to walk  ·  mouse to look  ·  Shift to hurry', 5);
  });
  if (!game.touch && !params.has('auto')) lock();
}

function lock() {
  if (game.touch) return;
  try {
    const p = canvas.requestPointerLock();
    if (p && p.catch) p.catch(() => (game.dragLook = true));
  } catch (e) {
    game.dragLook = true;
  }
}

function pause() {
  if (game.state !== 'play') return;
  game.state = 'pause';
  $('pause-goal').textContent = goalLine();
  $('pause-stats').textContent = statsLine();
  $('pause').classList.remove('hidden');
  sound.suspend(true);
  keys.clear();
}
function resume() {
  if (game.state !== 'pause') return;
  $('pause').classList.add('hidden');
  game.state = 'play';
  sound.suspend(false);
  lock();
}

function escape() {
  game.escaped = true;
  game.state = 'ending';
  if (document.pointerLockElement) document.exitPointerLock();
  sound.bell();
  pageTurn(() => {
    setStepBack(true);
    const towers = game.towers.filter(Boolean).length;
    $('ending-stats').textContent = `Out in ${clock(game.played)}, after the room turned over ${game.flips} time${game.flips === 1 ? '' : 's'}. Left behind: ${3 - towers} of 3 belvederes and ${curios.length - game.found} of ${curios.length} curios.`;
    $('ending').classList.remove('hidden');
    $('hud').classList.add('hidden');
  });
}
function backIn() {
  if (game.state !== 'ending') return;
  $('ending').classList.add('hidden');
  pageTurn(() => {
    setStepBack(false);
    game.state = 'play';
    $('hud').classList.remove('hidden');
  });
  lock();
}

function toggleStepBack() {
  if (game.state !== 'play' || game.fadeDir !== 0) return;
  const on = !game.stepBack;
  pageTurn(() => {
    setStepBack(on);
    if (on) once('view', 'The dark figure is you. Press V to step back in.', 5);
  });
}

$('enter').addEventListener('click', enter);
$('resume').addEventListener('click', resume);
$('back-in').addEventListener('click', backIn);
$('again').addEventListener('click', () => location.reload());
$('t-view').addEventListener('click', toggleStepBack);

document.addEventListener('pointerlockchange', () => {
  const locked = document.pointerLockElement === canvas;
  if (!locked && game.state === 'play' && !game.dragLook && !game.touch && !params.has('auto')) pause();
});
document.addEventListener('pointerlockerror', () => {
  game.dragLook = true;
});
canvas.addEventListener('click', () => {
  if (game.state === 'play' && !document.pointerLockElement && !game.touch && !params.has('auto')) lock();
});

window.addEventListener('keydown', (e) => {
  if (e.repeat) return;
  keys.add(e.code);
  if (e.code === 'KeyM') {
    sound.setMuted(!sound.muted);
    say(sound.muted ? 'Sound off' : 'Sound on', 1.5);
  } else if (e.code === 'KeyV') toggleStepBack();
  else if (e.code === 'KeyR' && game.state === 'play') {
    pageTurn(() => {
      player.teleport(world.spawn.pos, world.spawn.up, world.spawn.yaw);
      sound.setKey(player.up);
    });
  } else if ((e.code === 'Enter' || e.code === 'Space') && game.state === 'title') enter();
  else if (e.code === 'KeyP' && game.state === 'play') {
    pause();
    if (document.pointerLockElement) document.exitPointerLock();
  } else if (e.code === 'Escape' && game.state === 'play' && !document.pointerLockElement) pause();
  if (e.code === 'Tab' || e.code === 'Space' || e.code.startsWith('Arrow')) e.preventDefault();
});
window.addEventListener('keyup', (e) => keys.delete(e.code));
window.addEventListener('blur', () => keys.clear());

const SENS = 0.0023;
let dragging = false;
document.addEventListener('mousemove', (e) => {
  if (game.state !== 'play' || game.stepBack) return;
  if (document.pointerLockElement === canvas || dragging) {
    // some browsers report a wild first delta after locking
    const dx = Math.max(-120, Math.min(120, e.movementX || 0));
    const dy = Math.max(-120, Math.min(120, e.movementY || 0));
    input.lookX += dx * SENS;
    input.lookY += dy * SENS;
  }
});
canvas.addEventListener('mousedown', () => (dragging = true));
window.addEventListener('mouseup', () => (dragging = false));

// touch: left half is a walking stick, right half looks around
const touches = { move: null, look: null };
const stickEl = $('stick');
const nubEl = $('nub');
function setNub(x, y) {
  nubEl.style.transform = `translate(${x * 42}px, ${y * 42}px)`;
}
window.addEventListener(
  'touchstart',
  (e) => {
    if (!game.touch) {
      game.touch = true;
      $('touch').classList.remove('hidden');
    }
    if (game.state !== 'play') return;
    for (const t of e.changedTouches) {
      if (t.target.tagName === 'BUTTON') continue;
      if (t.clientX < window.innerWidth * 0.45 && !touches.move) {
        touches.move = { id: t.identifier, x: t.clientX, y: t.clientY, dx: 0, dy: 0 };
        stickEl.style.left = t.clientX - 60 + 'px';
        stickEl.style.top = t.clientY - 60 + 'px';
        stickEl.style.bottom = 'auto';
      } else if (!touches.look) {
        touches.look = { id: t.identifier, x: t.clientX, y: t.clientY };
      }
    }
  },
  { passive: true },
);
window.addEventListener(
  'touchmove',
  (e) => {
    for (const t of e.changedTouches) {
      if (touches.move && t.identifier === touches.move.id) {
        const dx = (t.clientX - touches.move.x) / 55;
        const dy = (t.clientY - touches.move.y) / 55;
        const l = Math.hypot(dx, dy);
        const k = l > 1 ? 1 / l : 1;
        touches.move.dx = dx * k;
        touches.move.dy = dy * k;
        setNub(dx * k, dy * k);
      } else if (touches.look && t.identifier === touches.look.id) {
        if (game.state === 'play' && !game.stepBack) {
          input.lookX += (t.clientX - touches.look.x) * 0.0052;
          input.lookY += (t.clientY - touches.look.y) * 0.0052;
        }
        touches.look.x = t.clientX;
        touches.look.y = t.clientY;
      }
    }
  },
  { passive: true },
);
const touchEnd = (e) => {
  for (const t of e.changedTouches) {
    if (touches.move && t.identifier === touches.move.id) {
      touches.move = null;
      setNub(0, 0);
    }
    if (touches.look && t.identifier === touches.look.id) touches.look = null;
  }
};
window.addEventListener('touchend', touchEnd);
window.addEventListener('touchcancel', touchEnd);

function readInput() {
  if (scripted) {
    input.moveX = scripted.moveX || 0;
    input.moveY = scripted.moveY || 0;
    input.run = !!scripted.run;
    input.lookX += scripted.lookX || 0;
    input.lookY += scripted.lookY || 0;
    return;
  }
  let mx = 0;
  let my = 0;
  if (keys.has('KeyW') || keys.has('ArrowUp')) my += 1;
  if (keys.has('KeyS') || keys.has('ArrowDown')) my -= 1;
  if (keys.has('KeyD') || keys.has('ArrowRight')) mx += 1;
  if (keys.has('KeyA') || keys.has('ArrowLeft')) mx -= 1;
  if (touches.move) {
    mx += touches.move.dx;
    my -= touches.move.dy;
  }
  input.moveX = mx;
  input.moveY = my;
  input.run = keys.has('ShiftLeft') || keys.has('ShiftRight') || (touches.move && Math.hypot(touches.move.dx, touches.move.dy) > 0.96);
}

// ---------------------------------------------------------------------------
// simulation
// ---------------------------------------------------------------------------
const ROMAN = ['I', 'II', 'III'];
const _fwd = new THREE.Vector3();
const _right = new THREE.Vector3();

const inBox = (p, b) => p[0] >= b.min[0] && p[0] < b.max[0] && p[1] >= b.min[1] && p[1] < b.max[1] && p[2] >= b.min[2] && p[2] < b.max[2];

function isOutdoors() {
  const p = player.pos;
  if (!(p[0] > L + 0.3 || p[1] > L + 0.3 || p[2] > L + 0.3)) return false;
  for (const b of world.indoor) if (inBox(p, b)) return false;
  return true;
}

// Closest points of two segments a0-a1 and b0-b1 (arrays), written to ca, cb.
function closestOnSegments(a0, a1, b0, b1, ca, cb) {
  const d1 = [a1[0] - a0[0], a1[1] - a0[1], a1[2] - a0[2]];
  const d2 = [b1[0] - b0[0], b1[1] - b0[1], b1[2] - b0[2]];
  const r = [a0[0] - b0[0], a0[1] - b0[1], a0[2] - b0[2]];
  const a = d1[0] * d1[0] + d1[1] * d1[1] + d1[2] * d1[2];
  const e = d2[0] * d2[0] + d2[1] * d2[1] + d2[2] * d2[2];
  const f = d2[0] * r[0] + d2[1] * r[1] + d2[2] * r[2];
  const c = d1[0] * r[0] + d1[1] * r[1] + d1[2] * r[2];
  const b = d1[0] * d2[0] + d1[1] * d2[1] + d1[2] * d2[2];
  const den = a * e - b * b;
  let s = den > 1e-9 ? Math.max(0, Math.min(1, (b * f - c * e) / den)) : 0.5;
  let t = (b * s + f) / e;
  if (t < 0) {
    t = 0;
    s = Math.max(0, Math.min(1, -c / a));
  } else if (t > 1) {
    t = 1;
    s = Math.max(0, Math.min(1, (b - c) / a));
  }
  for (let i = 0; i < 3; i++) {
    ca[i] = a0[i] + d1[i] * s;
    cb[i] = b0[i] + d2[i] * t;
  }
}

// The inhabitants are solid, whichever way up they are: the walker is nudged
// sideways off the nearest point of each one's body. (They in turn give way:
// see Figure.update.)
const _ca = [0, 0, 0];
const _cb = [0, 0, 0];
function avoidFigures() {
  if (player.trans) return;
  const u = player.up;
  const a0 = player.pos.slice();
  const a1 = player.pos.slice();
  a0[u] += 0.15;
  a1[u] += 1.7;
  let gathered = false;
  const R = 0.42;
  for (const fig of figures) {
    const f = fig;
    const r = f.root.position;
    if (Math.abs(r.x - a0[0]) > 3 || Math.abs(r.y - a0[1]) > 3 || Math.abs(r.z - a0[2]) > 3) continue;
    const b0 = [r.x, r.y, r.z];
    const b1 = [r.x, r.y, r.z];
    b0[f.up] += 0.1;
    b1[f.up] += f.spec.kind === 'sit' ? 0.95 : 1.7;
    closestOnSegments(a0, a1, b0, b1, _ca, _cb);
    const d = [_ca[0] - _cb[0], _ca[1] - _cb[1], _ca[2] - _cb[2]];
    const dist = Math.hypot(d[0], d[1], d[2]);
    if (dist >= R) continue;
    d[u] = 0;
    let len = Math.hypot(d[0], d[1], d[2]);
    if (len < 1e-4) {
      // dead centre: step back the way the walker is facing away from
      player.basis(_fwd, _right);
      d[0] = -_fwd.x;
      d[1] = -_fwd.y;
      d[2] = -_fwd.z;
      d[u] = 0;
      len = Math.hypot(d[0], d[1], d[2]) || 1;
    }
    if (!gathered) {
      player._gather();
      gathered = true;
    }
    const push = (R - dist) / len;
    for (let i = 0; i < 3; i++) if (i !== u && d[i] !== 0) player._move(i, d[i] * push);
    // ...and eased round it, on the side they are already heading for, so
    // that walking straight at somebody does not stop you dead
    if (input.moveX || input.moveY) {
      const a = (u + 1) % 3;
      const b = (u + 2) % 3;
      const t = [0, 0, 0];
      t[a] = -d[b] / len;
      t[b] = d[a] / len;
      player.basis(_fwd, _right);
      const wish = [_fwd.x * input.moveY + _right.x * input.moveX, _fwd.y * input.moveY + _right.y * input.moveX, _fwd.z * input.moveY + _right.z * input.moveX];
      const lean = t[a] * wish[a] + t[b] * wish[b];
      // dead on, either side will do; remember which, and try the other if
      // there turns out to be a wall that way
      const side = Math.abs(lean) > 0.25 ? Math.sign(lean) : fig.side || 1;
      const slide = Math.max(R - dist, 0.012) * 0.5 * side;
      const before = [player.pos[a], player.pos[b]];
      player._move(a, t[a] * slide);
      player._move(b, t[b] * slide);
      const went = Math.hypot(player.pos[a] - before[0], player.pos[b] - before[1]);
      fig.side = went < Math.abs(slide) * 0.3 ? -side : side;
    }
  }
}

function takeBar(b) {
  b.found = true;
  b.take = 1;
  game.have++;
  game.lastBarAt = game.played;
  sound.chime(b.id * 2);
  $('bars').classList.remove('pulse');
  void $('bars').offsetWidth;
  $('bars').classList.add('pulse');
  say(`A bar of the triangle: ${BAR_NAMES[b.id]}.  (${game.have} of 3)`, 4.5);
  if (game.have === 3) say('Three bars. The locked door under the gallery will take them.', 6);
  else if (b.room === 'waterfall') say('Step off beside the spout, as the water does, or walk back the way you came.', 6);
}

function updateDoor(dt) {
  const p = player.pos;
  const near = player.up === 1 && inBox(p, world.exit.near);
  if (door.state === 'locked') {
    if (near && !door.wasNear) {
      if (game.have === 3) {
        door.state = 'opening';
        door.t = 0;
        say('The triangle is whole, which cannot be. The door opens.', 6);
      } else {
        door.rattle = 0.55;
        sound.knock();
        say(game.have === 0 ? 'Locked. The triangle over the door is missing all three of its bars.' : `Locked. The triangle still wants ${3 - game.have} more bar${game.have === 2 ? '' : 's'}.`, 5);
      }
    }
    door.wasNear = near;
    if (door.rattle > 0) {
      door.rattle = Math.max(0, door.rattle - dt);
      const a = Math.sin(door.rattle * 46) * 0.018 * (door.rattle / 0.55);
      door.leaves.forEach((l) => (l.pivot.rotation.y = -l.dir * Math.abs(a)));
    }
  } else if (door.state === 'opening') {
    door.t += dt;
    // the bars go home one at a time, then the leaves swing
    door.set.forEach((s, i) => {
      const at = 0.3 + i * 0.7;
      if (door.t >= at && s.t < 0) {
        s.t = 0;
        s.mesh.visible = true;
        sound.chime(i * 2);
      }
      if (s.t >= 0) {
        s.t = Math.min(1, s.t + dt * 2.2);
        s.mesh.scale.setScalar(1 + 0.35 * Math.sin(s.t * Math.PI) * (1 - s.t));
      }
    });
    if (door.t >= 2.6 && door.open === 0) {
      sound.bell();
      sound.creak(2.0);
      door.open = 1e-4;
    }
    if (door.open > 0) {
      door.open = Math.min(1, door.open + dt / 2.0);
      const e = door.open * door.open * (3 - 2 * door.open);
      door.leaves.forEach((l) => (l.pivot.rotation.y = -l.dir * e * 1.78));
      if (door.open > 0.45) world.exit.collider.mask = 0;
      if (door.open === 1) door.state = 'open';
    }
  }
  // outside: the further the walker goes, the less of anything is left
  game.blank = 0;
  if (door.state !== 'locked') {
    const out = inBox(p, world.marks.margin);
    if (out) {
      once('margin', 'Past the door nothing has been drawn yet.', 5);
      const far = (p[2] - world.marks.margin.min[2] - 1.2) / (world.exit.beyond.min[2] - world.marks.margin.min[2] - 1.2);
      game.blank = Math.max(0, Math.min(1, far)) * 0.9;
    }
    const beyond = inBox(p, world.exit.beyond);
    if (beyond && !game.inBeyond && game.fadeDir === 0) escape();
    game.inBeyond = beyond;
  }
}

function roomTalk() {
  const p = player.pos;
  const m = world.marks;
  if (inBox(p, m.waterfall)) {
    once('waterfall', 'Water only ever runs downhill. Walk with it.', 5.5);
    if (player.up === 1 && inBox(p, m.millOut)) once('millOut', 'You have not climbed one step, and the court is two storeys down.', 6);
    if (player.up === 1 && inBox(p, m.fallHead)) once('fallHead', 'The water has run downhill all the way to the top of its own fall.', 6);
  }
  if (player.up === world.ames.up) {
    if (inBox(p, m.crookedDoor)) once('crookedDoor', 'A plain square room: a giant, a child, and someone who cannot settle on a size.', 6);
    if (inBox(p, m.crookedIn)) once('crookedIn', 'The room was never square. Only the doorway believed it.', 6);
  }
}

function hints() {
  if (game.have === 3 || door.state !== 'locked') return;
  const waited = game.played - game.lastBarAt;
  if (waited < 110 + game.hintStage * 80) return;
  game.hintStage++;
  game.lastBarAt = game.played - 30;
  const missing = (room) => bars.some((b) => b.room === room && !b.found);
  if (missing('waterfall')) say('One bar is on the first floor: through the low arched door past the tower, the one with a triangle over it.', 7);
  else if (game.flips === 0) say('The other bars are on the other floors. A carpet that climbs a wall will take you to one.', 7);
  else say('Every floor has the same low door with a triangle over its arch, in the wall beyond its tower.', 7);
}

function simulate(dt) {
  readInput();
  if (game.stepBack || game.state !== 'play') {
    input.lookX = 0;
    input.lookY = 0;
  } else {
    game.played += dt;
    player.update(dt, input);
    input.lookX = 0;
    input.lookY = 0;
    avoidFigures();
    for (const ev of player.events) {
      if (ev.type === 'step') sound.footstep(isOutdoors(), input.run);
      else if (ev.type === 'land') sound.land(ev.hard);
      else if (ev.type === 'turn-start') sound.turn(ev.dur, ev.to);
      else if (ev.type === 'turn-end') {
        game.flips++;
        const first = !game.visited[ev.to];
        game.visited[ev.to] = true;
        const n = game.visited.filter(Boolean).length;
        if (game.flips === 1) say('Elsewhere is down.', 4);
        else if (first && n === 3) say('Three floors, and on each a low door with a triangle over it.', 6);
        else if (game.flips === 3) say('Every wall is somebody’s floor.', 4);
      } else if (ev.type === 'respawn') {
        game.fade = 1;
        game.fadeDir = -1;
      } else if (ev.type === 'warp') {
        if (ev.name === 'stair-round') once('stairUp', 'Four flights up, and this is the door you came in by.', 6);
        else if (ev.name === 'stair-back') once('stairDown', 'Four flights down, and you are back where you began.', 6);
      }
    }

    // belvederes
    if (player.grounded && !player.trans) {
      for (const b of world.belvederes) {
        if (game.towers[b.k] || b.up !== player.up) continue;
        if (inBox(player.pos, b)) {
          game.towers[b.k] = true;
          const n = game.towers.filter(Boolean).length;
          sound.bell();
          say(n === 3 ? 'Belvedere III of III. The house has no top, only three.' : `Belvedere ${ROMAN[n - 1]} of III`, 4);
        }
      }
    }

    // curios and bars are taken by coming close
    const eye = { x: player.pos[0], y: player.pos[1], z: player.pos[2] };
    eye['xyz'[player.up]] += BODY.EYE;
    for (const c of curios) {
      if (c.found) continue;
      const d = Math.hypot(eye.x - c.pos[0], eye.y - c.pos[1], eye.z - c.pos[2]);
      if (d < 2.0) {
        c.found = true;
        game.found++;
        sound.chime(c.kind);
        say(`Found: ${CURIO_NAMES[c.kind]}  (${game.found} of ${curios.length})`, 4);
      }
    }
    for (const b of bars) {
      if (b.found || player.trans) continue;
      const d = Math.hypot(eye.x - b.pos[0], eye.y - b.pos[1], eye.z - b.pos[2]);
      if (d < 1.55) takeBar(b);
    }

    updateDoor(dt);
    roomTalk();
    hints();

    // a nudge toward the first carpet
    if (game.flips === 0 && !game.said.seam && game.played > 14) {
      for (const s of world.seams) {
        if (s.type !== 'concave') continue;
        const own = player.up === s.A ? s.A : player.up === s.B ? s.B : -1;
        if (own < 0) continue;
        const other = own === s.A ? s.B : s.A;
        const b = player.pos[other] - (own === s.A ? s.b0 : s.a0);
        const c = player.pos[s.C];
        if (b > 0 && b < 4.5 && c > s.c0 - 1 && c < s.c1 + 1 && Math.abs(player.pos[own] - (own === s.A ? s.a0 : s.b0)) < 0.4) {
          once('seam', 'A carpet that climbs the wall is an invitation. Walk into it.', 6);
          break;
        }
      }
    }
  }

  const cam = [camera.position.x, camera.position.y, camera.position.z];
  const onStair = !game.stepBack && inBox(player.pos, world.marks.stair);
  for (const m of stairCopies) m.visible = onStair;
  for (const f of figures) {
    f.update(dt, player.pos, player.up);
    if (game.stepBack || (f.leader && !onStair)) {
      f.root.visible = !game.stepBack && false;
      if (game.stepBack) f.root.visible = !f.spec.room;
      continue;
    }
    // never let the camera sit inside somebody
    const fp = f.root.position;
    const q = [fp.x, fp.y, fp.z];
    q[f.up] += Math.max(0.1, Math.min(1.7, cam[f.up] - q[f.up]));
    f.root.visible = Math.hypot(cam[0] - q[0], cam[1] - q[1], cam[2] - q[2]) > 0.3;
  }
  for (const c of curios) {
    c.t += dt;
    // a found curio swells once, then comes to rest and only turns slowly
    if (c.found && c.shrink > 0) {
      c.shrink = Math.max(0, c.shrink - dt * 1.1);
      c.mesh.scale.setScalar(1 + 0.3 * Math.sin((1 - c.shrink) * Math.PI));
    }
    const live = c.found ? c.shrink : 1;
    c.spin = (c.spin || 0) + dt * (0.18 + 0.42 * live);
    c.mesh.rotation.set(Math.sin(c.t * 0.31) * 0.35 * live, c.spin, Math.cos(c.t * 0.23) * 0.25 * live);
    c.mesh.position.y = Math.sin(c.t * 0.9) * 0.05 * live - 0.12 * (1 - live);
  }
  for (const b of bars) {
    b.t += dt;
    if (b.found) {
      // a taken bar spins up, shrinks and is gone
      if (b.take > 0) {
        b.take = Math.max(0, b.take - dt * 1.6);
        b.mesh.scale.setScalar(b.take * (1 + 0.5 * Math.sin(b.take * Math.PI)));
        b.mesh.rotation.y += dt * (4 + 14 * (1 - b.take));
        b.mesh.position.y = 0.5 * (1 - b.take);
        if (b.take === 0) b.holder.visible = false;
      }
      continue;
    }
    b.mesh.rotation.y = b.t * 0.9;
    b.mesh.position.y = Math.sin(b.t * 1.1) * 0.06;
  }
  if (wheel) wheel.rotation.z += dt * world.wheel.spin;

  if (game.stepBack && game.state !== 'title') {
    avatar.up = player.up;
    avatar.root.position.set(player.pos[0], player.pos[1], player.pos[2]);
    player.basis(_fwd, _right);
    avatar._orient(_fwd);
    avatar.root.quaternion.copy(avatar.qTarget);
  }

  // the fall is heard from all over its court, loudest beside the wheel
  let fall = 0;
  if (!game.stepBack && game.state === 'play' && world.fall) {
    const f = world.fall.pos;
    const d = Math.hypot(player.pos[0] - f[0], player.pos[1] - f[1], player.pos[2] - f[2]);
    const open = inBox(player.pos, world.marks.waterfall) && isOutdoors() ? 1 : 0.25;
    fall = (open * 1.0) / (1 + (d * d) / 30);
    if (d > 45) fall = 0;
  }
  sound.update(isOutdoors(), fall);
  updateCaption(dt);
  updateHud();

  // page-turn fade
  if (game.fadeDir !== 0) {
    game.fade += game.fadeDir * dt * 3.2;
    if (game.fade >= 1) {
      game.fade = 1;
      game.fadeDir = -1;
      if (game.fadeThen) {
        game.fadeThen();
        game.fadeThen = null;
      }
    } else if (game.fade <= 0) {
      game.fade = 0;
      game.fadeDir = 0;
    }
  }
}

function render() {
  if (game.stepBack) exteriorCamera(game.time);
  else interiorCamera();
  hatchUniforms.uTime.value = game.time;
  const blank = game.stepBack ? 0 : game.blank || 0;
  printer.material.uniforms.uFade.value = Math.max(game.fade * game.fade * (3 - 2 * game.fade), blank * blank);
  if (renderer.shadowMap.enabled && (quality.dynamicShadows || shadowsDirty)) {
    renderer.shadowMap.needsUpdate = true;
    shadowsDirty = false;
  }
  printer.render(scene, camera, game.time);
}

let fpsEl = null;
let fpsAcc = 0;
let fpsN = 0;
if (params.has('fps')) {
  fpsEl = document.createElement('div');
  fpsEl.style.cssText = 'position:fixed;left:8px;top:6px;z-index:9;font:12px monospace;color:#1b1a18;background:rgba(239,232,217,.8);padding:2px 6px';
  document.body.appendChild(fpsEl);
}

let last = performance.now();
function frame(now) {
  const raw = now - last;
  last = now;
  if (fpsEl) {
    fpsAcc += raw;
    fpsN++;
    if (fpsAcc > 500) {
      fpsEl.textContent = `${(1000 / (fpsAcc / fpsN)).toFixed(0)} fps · ${bufW}x${bufH} · scale ${quality.scale.toFixed(2)} · ${quality.low ? 'low' : 'high'} · shadows ${quality.dynamicShadows ? 'live' : 'static'}${quality.displayMs ? ` · display ${quality.displayMs.toFixed(0)} ms` : ''} · ${glName.slice(0, 60)}`;
      fpsAcc = 0;
      fpsN = 0;
    }
  }
  const dt = Math.min(0.1, raw / 1000);
  if (game.state !== 'pause') {
    game.time += dt;
    simulate(dt);
    render();
    adapt(raw);
  }
  requestAnimationFrame(frame);
}

// ---------------------------------------------------------------------------
// boot
// ---------------------------------------------------------------------------
applyTier();
if (params.has('prepass')) printer.prepass = params.get('prepass') === '1';
setStepBack(true);
updateHud();

// A small harness for automated walks and frame capture.
window.__escher = {
  THREE,
  scene,
  printer,
  meshes,
  sun,
  world,
  player,
  game,
  camera,
  renderer,
  quality,
  figures,
  curios,
  bars,
  door,
  sound,
  setScript: (s) => (scripted = s),
  enter,
  toggleStepBack,
  setStepBack,
  tick(dt, draw = true) {
    game.time += dt;
    simulate(dt);
    if (draw) render();
  },
  render,
  resize,
};

if (params.has('auto')) {
  game.dragLook = true;
  $('title').classList.add('hidden');
  setStepBack(false);
  game.state = 'play';
  game.visited[player.up] = true;
  $('hud').classList.remove('hidden');
}
if (!params.has('manual')) requestAnimationFrame(frame);
else render();
