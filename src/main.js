import * as THREE from 'three';
import { buildWorld, L } from './world.js';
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

// Quality. Real GPUs get the full treatment and only step down if frames
// run long. Software rasterisers (SwiftShader, llvmpipe) start at the bottom:
// a small buffer, steady strokes, one-tap static shadows.
const glName = (() => {
  const gl = renderer.getContext();
  const ext = gl.getExtension('WEBGL_debug_renderer_info');
  return ext ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)) : '';
})();
const software = /swiftshader|llvmpipe|software|basic render/i.test(glName);
const wantLow = params.has('q') ? params.get('q') === 'low' : software;
const quality = {
  scale: params.has('scale') ? parseFloat(params.get('scale')) : 1,
  targetH: !params.has('scale') && wantLow ? (/llvmpipe/i.test(glName) ? 450 : 300) : 0,
  low: wantLow,
  dynamicShadows: params.has('shadows') ? params.get('shadows') === 'live' : !wantLow,
  locked: params.has('scale') || params.has('lock'),
  rung: 0,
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

function addMesh(geo, cast, receive) {
  const m = new THREE.Mesh(geo.build(), matWorld);
  m.castShadow = cast;
  m.receiveShadow = receive;
  m.matrixAutoUpdate = false;
  m.frustumCulled = false;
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
};

const sun = new THREE.DirectionalLight(0xffffff, Math.PI);
{
  const c = new THREE.Vector3(13, 12, 13);
  sun.position.copy(c).addScaledVector(hatchUniforms.uLightDir.value, 70);
  sun.target.position.copy(c);
  sun.castShadow = true;
  const sc = sun.shadow.camera;
  sc.left = -36;
  sc.right = 36;
  sc.top = 36;
  sc.bottom = -36;
  sc.near = 10;
  sc.far = 140;
  sun.shadow.bias = -0.0005;
  sun.shadow.normalBias = 0.035;
  scene.add(sun, sun.target);
}

const figures = world.figures.map((spec) => {
  const f = new Figure(spec, matFigure);
  scene.add(f.root);
  return f;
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

const player = new Player(world);
const avatar = new Figure({ kind: 'stand', up: 1, pos: [0, 0, 0], face: [0, 0, 1], dark: true }, matFigure);
avatar.root.visible = false;
scene.add(avatar.root);

const sound = new Sound();

// ---------------------------------------------------------------------------
// state
// ---------------------------------------------------------------------------
const game = {
  state: 'title', // title | play | pause | finale
  stepBack: true, // exterior "print" view
  fade: 0,
  fadeDir: 0,
  fadeThen: null,
  time: 0,
  visited: [false, false, false],
  flips: 0,
  towers: [false, false, false],
  found: 0,
  finaleDone: false,
  finaleTimer: -1,
  hinted: {},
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
let captionTimer = 0;
const captionQueue = [];
function say(text, secs = 5) {
  captionQueue.push({ text, secs });
}
function updateCaption(dt) {
  const el = $('caption');
  if (captionTimer > 0) {
    captionTimer -= dt;
    if (captionTimer <= 0) el.classList.remove('show');
    return;
  }
  if (captionTimer > -0.9) {
    captionTimer -= dt; // let the old line fade
    return;
  }
  const next = captionQueue.shift();
  if (next) {
    el.textContent = next.text;
    el.classList.add('show');
    captionTimer = next.secs;
  }
}
function updateHud() {
  rh.forEach((el, i) => el.classList.toggle('down', i === (player.trans ? player.trans.to : player.up)));
  towerEls.forEach((el, i) => el.classList.toggle('on', game.towers[i]));
  $('curios').textContent = game.found ? `${game.found} of ${curios.length} curios` : '';
}
function statsLine() {
  const floors = game.visited.filter(Boolean).length;
  const towers = game.towers.filter(Boolean).length;
  return `${floors} of 3 floors stood on · ${towers} of 3 belvederes · ${game.found} of ${curios.length} curios`;
}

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
  // frozen shadows of walking figures would be worse than none
  for (const f of figures) f.root.traverse((o) => o.isMesh && (o.castShadow = quality.dynamicShadows));
  avatar.root.traverse((o) => o.isMesh && (o.castShadow = quality.dynamicShadows));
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
function adapt(rawMs) {
  if (quality.locked || game.state !== 'play' || quality.targetH) return;
  emaMs += (Math.min(rawMs, 100) - emaMs) * 0.05;
  if (emaMs > 23) slowFrames++;
  else slowFrames = Math.max(0, slowFrames - 2);
  if (slowFrames > 75 && quality.rung < ladder.length) {
    slowFrames = 0;
    emaMs = 16;
    ladder[quality.rung++]();
    resize();
  }
}

// ---------------------------------------------------------------------------
// views
// ---------------------------------------------------------------------------
const extCenter = new THREE.Vector3(8.6, 7.4, 8.6);
function exteriorCamera(t) {
  const sway = Math.sin(t * 0.11) * 0.16;
  const lift = Math.sin(t * 0.073 + 1.3) * 0.05;
  const dir = new THREE.Vector3(1, 0.86 + lift, 1).normalize();
  dir.applyAxisAngle(new THREE.Vector3(0, 1, 0), sway);
  const aspect = camera.aspect;
  camera.fov = aspect > 1.3 ? 19.5 : 19.5 * Math.min(2.4, 1.3 / aspect);
  camera.near = 30;
  camera.far = 260;
  camera.position.copy(extCenter).addScaledVector(dir, 104);
  camera.up.set(0, 1, 0);
  camera.lookAt(extCenter);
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
    say(game.touch ? 'Left thumb walks. Right thumb looks.' : 'W A S D to walk  ·  mouse to look  ·  Shift to hurry', 6);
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

function startFinale() {
  game.finaleDone = true;
  game.state = 'finale';
  if (document.pointerLockElement) document.exitPointerLock();
  sound.bell();
  pageTurn(() => {
    setStepBack(true);
    $('finale-stats').textContent = statsLine();
    $('finale').classList.remove('hidden');
    $('hud').classList.add('hidden');
  });
}
function endFinale() {
  $('finale').classList.add('hidden');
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
    if (on && !game.hinted.view) {
      game.hinted.view = true;
      say('The dark figure is you. Press V to step back in.', 5);
    }
  });
}

$('enter').addEventListener('click', enter);
$('resume').addEventListener('click', resume);
$('wander').addEventListener('click', endFinale);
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

function isOutdoors() {
  const p = player.pos;
  return p[0] > L + 0.3 || p[1] > L + 0.3 || p[2] > L + 0.3;
}

// The inhabitants are solid enough to walk around: the walker is nudged
// sideways off the nearest point of a figure's body axis.
function avoidFigures() {
  if (player.trans) return;
  const u = player.up;
  const m = player.pos.slice();
  m[u] += 0.9;
  let gathered = false;
  for (const f of figures) {
    // only walkers who share your gravity are solid to you; the others
    // pass like weather, as they do for each other in the print
    if (f.up !== u) continue;
    const r = f.root.position;
    const a = [r.x, r.y, r.z];
    a[f.up] += Math.max(0.1, Math.min(1.6, m[f.up] - a[f.up]));
    const d = [m[0] - a[0], m[1] - a[1], m[2] - a[2]];
    if (Math.abs(d[u]) > 1.0) continue;
    d[u] = 0;
    const len = Math.hypot(d[0], d[1], d[2]);
    const R = 0.42;
    if (len >= R || len < 1e-5) continue;
    if (!gathered) {
      player._gather();
      gathered = true;
    }
    const push = (R - len) / len;
    for (let i = 0; i < 3; i++) if (i !== u && d[i] !== 0) player._move(i, d[i] * push);
  }
}

function simulate(dt) {
  readInput();
  if (game.stepBack || game.state !== 'play') {
    input.lookX = 0;
    input.lookY = 0;
  } else {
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
        else if (first && n === 3) say('Three floors. Each has a tower whose sides are roads.', 6);
        else if (game.flips === 3) say('Every wall is somebody’s floor.', 4);
      } else if (ev.type === 'respawn') {
        game.fade = 1;
        game.fadeDir = -1;
      }
    }

    // belvederes
    if (player.grounded && !player.trans) {
      for (const b of world.belvederes) {
        if (game.towers[b.k] || b.up !== player.up) continue;
        const p = player.pos;
        if (p[0] > b.min[0] && p[0] < b.max[0] && p[1] > b.min[1] && p[1] < b.max[1] && p[2] > b.min[2] && p[2] < b.max[2]) {
          game.towers[b.k] = true;
          const n = game.towers.filter(Boolean).length;
          sound.bell();
          say(`Belvedere ${ROMAN[n - 1]} of III`, 4);
          if (n === 3 && !game.finaleDone) game.finaleTimer = 3.2;
        }
      }
    }

    // curios
    const eye = camera.position;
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

    // a nudge toward the first carpet
    if (game.flips === 0 && !game.hinted.seam && game.time > 14) {
      for (const s of world.seams) {
        if (s.type !== 'concave') continue;
        const own = player.up === s.A ? s.A : player.up === s.B ? s.B : -1;
        if (own < 0) continue;
        const other = own === s.A ? s.B : s.A;
        const b = player.pos[other] - (own === s.A ? s.b0 : s.a0);
        const c = player.pos[s.C];
        if (b > 0 && b < 4.5 && c > s.c0 - 1 && c < s.c1 + 1 && Math.abs(player.pos[own] - (own === s.A ? s.a0 : s.b0)) < 0.4) {
          game.hinted.seam = true;
          say('A carpet that climbs the wall is an invitation. Walk into it.', 6);
          break;
        }
      }
    }
    if (game.flips === 0 && !game.hinted.lost && game.time > 60) {
      game.hinted.lost = true;
      say('Look for a carpet that runs up a wall, and walk straight at it.', 7);
    }

    if (game.finaleTimer > 0) {
      game.finaleTimer -= dt;
      if (game.finaleTimer <= 0) startFinale();
    }
  }

  for (const f of figures) {
    f.update(dt, player.pos);
    // never let the camera sit inside somebody
    const fp = f.root.position;
    const q = [fp.x, fp.y, fp.z];
    const cam = [camera.position.x, camera.position.y, camera.position.z];
    q[f.up] += Math.max(0.1, Math.min(1.7, cam[f.up] - q[f.up]));
    f.root.visible = game.stepBack || Math.hypot(cam[0] - q[0], cam[1] - q[1], cam[2] - q[2]) > (f.up === player.up ? 0.3 : 0.55);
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

  if (game.stepBack && game.state !== 'title') {
    avatar.up = player.up;
    avatar.root.position.set(player.pos[0], player.pos[1], player.pos[2]);
    player.basis(_fwd, _right);
    avatar._orient(_fwd);
    avatar.root.quaternion.copy(avatar.qTarget);
  }

  sound.update(dt, isOutdoors());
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
  printer.material.uniforms.uFade.value = game.fade * game.fade * (3 - 2 * game.fade);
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
      fpsEl.textContent = `${(1000 / (fpsAcc / fpsN)).toFixed(0)} fps · ${bufW}x${bufH} · scale ${quality.scale.toFixed(2)} · ${quality.low ? 'low' : 'high'} · shadows ${quality.dynamicShadows ? 'live' : 'static'} · ${glName.slice(0, 60)}`;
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
