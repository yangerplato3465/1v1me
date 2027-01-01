// Review sheet for the spell effects: see vfx.html for the query parameters.
import {
  ACESFilmicToneMapping, AnimationMixer, Color, DirectionalLight, HemisphereLight, MathUtils, Mesh, MeshBasicMaterial,
  MeshStandardMaterial, PCFShadowMap, PerspectiveCamera, PlaneGeometry, Quaternion, RingGeometry, Scene, SRGBColorSpace, Vector3, WebGLRenderer,
} from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { Vfx } from '/src/client/three/vfx.ts';
import { MissileView } from '/src/client/three/missiles.ts';
import { RITE_CHEST } from '/src/client/three/ults.ts';

const q = new URLSearchParams(location.search);
const loop = q.get('loop');
const cells = (q.get('cells') ?? 'sonic:0.2,sonic:0.32,sonic:0.6,resonate:0.15').split(',').map((c) => {
  const [effect, t, zoom, focus] = c.split(':');
  return { effect, t: Number(t), zoom: Number(zoom ?? 0.6), focus };
});
const cols = loop ? 1 : Number(q.get('cols') ?? Math.min(cells.length, 4));
const size = Number(q.get('size') ?? 360);
const rows = loop ? 1 : Math.ceil(cells.length / cols);

const renderer = new WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(1);
renderer.setSize(cols * size * (loop ? 2 : 1), rows * size);
renderer.outputColorSpace = SRGBColorSpace;
renderer.toneMapping = ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = PCFShadowMap;
renderer.setScissorTest(true);
document.body.appendChild(renderer.domElement);

// The match's light and ground, in world units.
const scene = new Scene();
scene.background = new Color(0x0d1a12);
scene.add(new HemisphereLight(0xcfe3ff, 0x2a3a2a, 1.4));
const sun = new DirectionalLight(0xfff1d6, 2.6);
sun.position.set(-700, 2600, -1500);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -1200, right: 1200, top: 1200, bottom: -1200, near: 100, far: 6000 });
sun.shadow.bias = -0.0005;
sun.shadow.normalBias = 2;
scene.add(sun, sun.target);
const ground = new Mesh(new PlaneGeometry(6000, 6000), new MeshStandardMaterial({ color: 0x3d5a34, roughness: 1 }));
ground.rotation.x = -Math.PI / 2;
ground.receiveShadow = true;
scene.add(ground);

// An artillery shot's landing ring, as the match paints it on the floor.
const ring = new Mesh(new RingGeometry(197.5, 202.5, 96).rotateX(-Math.PI / 2), new MeshBasicMaterial({ color: 0xff5a33, transparent: true, opacity: 0.95 }));
ring.visible = false;
scene.add(ring);

const FILE_HEIGHT = { wayfinder: 1.8, exiledblade: 1.85, ascendant: 1.96, veiledfist: 1.94 };
const HEIGHT = 170;
const SLUMP = new Quaternion();
const RADIUS = 65;
const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
async function champion(id, team) {
  const gltf = await loader.loadAsync(`/models/${id}.glb`);
  const root = gltf.scene;
  root.scale.setScalar(HEIGHT / FILE_HEIGHT[id]);
  root.traverse((o) => {
    if (!o.isMesh) return;
    o.castShadow = true;
    const mats = Array.isArray(o.material) ? o.material : [o.material];
    for (const m of mats) if (/^(Cape|Scarf|Sash|Band)$/.test(m.name)) m.color.setHex(team === 'red' ? 0xd8423a : 0x3a7bd5);
  });
  scene.add(root);
  const mixer = new AnimationMixer(root);
  const clips = Object.fromEntries(gltf.animations.map((a) => [a.name, a]));
  return {
    root,
    pose(clip, t) {
      mixer.stopAllAction();
      const a = mixer.clipAction(clips[clip] ?? clips.Idle);
      a.reset().play();
      a.time = Math.min(t, a.getClip().duration - 1e-4);
      mixer.update(0);
    },
    place(p, facing) {
      root.position.set(p.x, 0, p.y);
      root.rotation.set(0, Math.atan2(facing.x - p.x, facing.y - p.y), 0);
    },
    hide(v) {
      root.visible = !v;
    },
  };
}
const models = Object.fromEntries(await Promise.all(Object.keys(FILE_HEIGHT).map(async (id) => [id, await champion(id, id === 'wayfinder' || id === 'veiledfist' ? 'blue' : 'red')])));

// Caster on the left, target on the right, a lane-length apart.
const C = { x: -360, y: 60 };
const T = { x: 200, y: -40 };
const CHEST = HEIGHT * 0.55;
const none = { stunned: false, slowed: false, burning: false, exhausted: false, sonicMarked: false, flux: 0 };
const dirTo = (a, b) => {
  const d = Math.hypot(b.x - a.x, b.y - a.y);
  return { x: (b.x - a.x) / d, y: (b.y - a.y) / d };
};

/**
 * Each effect as a little script: who stands where, which clip they hold, what fires when,
 * and what lasting state the target shows. step(t, dt) runs once a frame from t = 0.
 */
function scenario(effect, vfx) {
  let missile = null;
  let missileAt = null;
  const fly = (look, from, to, speed, h, width, onHit) => {
    const dir = dirTo(from, to);
    const p = { kind: 'skillshot', width, speed, pos: { ...from } };
    missile = new MissileView(look, p, { main: 0x3a7bd5, light: 0x8fc2ff });
    scene.add(missile.root);
    missileAt = { from, dir, speed, h, look, travelled: 0, reach: Math.hypot(to.x - from.x, to.y - from.y) - RADIUS, onHit };
  };
  const stepMissile = (dt) => {
    if (!missileAt) return;
    missileAt.travelled += missileAt.speed * dt;
    const m = missileAt;
    const at = { x: m.from.x + m.dir.x * m.travelled, y: m.from.y + m.dir.y * m.travelled };
    if (m.travelled >= m.reach) {
      missile.dispose();
      missileAt = null;
      m.onHit();
      return;
    }
    const heading = Math.atan2(m.dir.y, m.dir.x);
    missile.update(at.x, at.y, m.h, heading, dt);
    vfx.trail(m.look, at, m.h, heading, dt, 0x8fc2ff);
  };
  const cast = { caster: 'veiledfist', target: 'exiledblade', casterClip: ['Idle', 0], targetClip: ['Idle', 0] };
  let marked = -1;
  let state = { ...none };
  let casterState = null;
  let lift = 0;
  let casterLift = 0;
  let slump = false;
  let zones = [];
  let walls = [];
  const aim = dirTo(C, T);
  const facing = Math.atan2(aim.y, aim.x);
  const at = (t, when, fn) => {
    if (t >= when && !fired.has(when)) {
      fired.add(when);
      fn();
    }
  };
  const fired = new Set();
  let step;
  switch (effect) {
    case 'sonic':
      cast.casterClip = ['Attack', 0.3];
      step = (t, dt) => {
        at(t, 0, () => fly('sonic', C, T, 1800, 50, 120, () => {
          vfx.sonicHit(T, CHEST, RADIUS);
          marked = t;
        }));
        stepMissile(dt);
        state = { ...none, sonicMarked: marked >= 0 && t - marked < 3 };
      };
      break;
    case 'resonate':
      cast.casterClip = ['Dash', 0.4];
      step = (t) => {
        at(t, 0.05, () => vfx.resonate(T, CHEST, RADIUS));
        state = { ...none, sonicMarked: t < 0.05 };
      };
      break;
    case 'shift': {
      cast.caster = 'wayfinder';
      cast.target = 'ascendant';
      const land = { x: C.x + 260, y: C.y - 160 };
      step = (t, dt) => {
        at(t, 0.05, () => {
          vfx.blink(C, land, CHEST, false);
          fly('bolt', land, T, 2000, CHEST, 80, () => vfx.impact(T, CHEST, 0x6fe3ff));
        });
        cast.casterAt = t >= 0.05 ? land : C;
        stepMissile(dt);
      };
      break;
    }
    case 'flux': {
      // Rune Orb flies and marks; at 1.2 s a Mystic Shot hits and detonates the mark.
      cast.caster = 'wayfinder';
      cast.target = 'ascendant';
      cast.casterClip = ['Cast', 0.27];
      let detonated = -1;
      step = (t, dt) => {
        at(t, 0, () => fly('orb', C, T, 1700, 90, 160, () => {
          vfx.fluxHit(T, HEIGHT * 0.6, RADIUS);
          marked = t;
        }));
        at(t, 1.2, () => fly('skillshot', C, T, 2000, 50, 60, () => {
          vfx.impact(T, CHEST, 0x6fe3ff);
          vfx.fluxBurst(T, CHEST, RADIUS);
          detonated = t;
        }));
        stepMissile(dt);
        const left = marked >= 0 && detonated < 0 ? 4 - (t - marked) : 0;
        state = { ...none, flux: Math.max(0, left) };
      };
      break;
    }
    case 'flash': {
      cast.caster = 'wayfinder';
      const land = { x: C.x + 300, y: C.y - 120 };
      step = (t) => {
        at(t, 0.05, () => vfx.blink(C, land, CHEST, true));
        cast.casterAt = t >= 0.05 ? land : C;
      };
      break;
    }
    case 'mystic':
      // Arcane Bolt: the cast flash, the gold comet, the hit.
      cast.caster = 'wayfinder';
      cast.target = 'ascendant';
      cast.casterClip = ['Cast', 0.27];
      step = (t, dt) => {
        at(t, 0, () => {
          vfx.muzzle(C, aim, CHEST, 0xffbf3f, 1);
          fly('arcane', C, T, 2000, 50, 120, () => vfx.arcaneHit(T, CHEST));
        });
        stepMissile(dt);
      };
      break;
    case 'thrust': {
      // Steel Tempest's thrust from just in range.
      cast.caster = 'exiledblade';
      cast.target = 'veiledfist';
      cast.casterClip = ['Cast', 0.2];
      const from = { x: T.x - aim.x * 420, y: T.y - aim.y * 420 };
      cast.casterAt = from;
      step = (t) => {
        at(t, 0, () => vfx.thrust(from, aim, 450, 80, HEIGHT * 0.5));
        at(t, 0.04, () => vfx.windHit(T, CHEST));
      };
      break;
    }
    case 'q3ready':
      // Two stacks: the whirlwind is ready and wraps round him.
      cast.caster = 'exiledblade';
      cast.target = 'veiledfist';
      step = (t) => {
        casterState = { ...none, stormReady: 6 - t, facing };
      };
      break;
    case 'tornado':
      cast.caster = 'exiledblade';
      cast.target = 'veiledfist';
      cast.casterClip = ['Cast', 0.3];
      step = (t, dt) => {
        at(t, 0, () => {
          vfx.gust(C, HEIGHT);
          fly('tornado', C, T, 1200, 0, 180, () => {
            vfx.windHit(T, CHEST);
            marked = t;
          });
        });
        stepMissile(dt);
        const up = marked >= 0 ? (t - marked) / 0.9 : -1;
        lift = up >= 0 && up <= 1 ? 120 * Math.sin(Math.PI * up) : 0;
        state = { ...none, airborne: up >= 0 && up <= 1 };
      };
      break;
    case 'wall': {
      // A wind wall between them; a bolt from the far side breaks on it.
      cast.caster = 'exiledblade';
      cast.target = 'wayfinder';
      const wallAt = { x: C.x + aim.x * 300, y: C.y + aim.y * 300 };
      const back = { x: -aim.x, y: -aim.y };
      step = (t, dt) => {
        walls = t < 4 ? [{ id: 1, pos: wallAt, dir: aim, width: 460, remaining: 4 - t, total: 4 }] : [];
        at(t, 0.5, () => {
          const d = Math.hypot(wallAt.x - T.x, wallAt.y - T.y);
          missile = new MissileView('arcane', { kind: 'skillshot', width: 120, speed: 2000, pos: { ...T } }, { main: 0xd5423a, light: 0xff9a8f });
          scene.add(missile.root);
          missileAt = { from: T, dir: back, speed: 2000, h: 50, look: 'arcane', travelled: 0, reach: d, onHit: () => vfx.windBlock(wallAt, 80) };
        });
        stepMissile(dt);
      };
      break;
    }
    case 'pulse':
      // Arcanopulse: charge 1 s, let go, the beam fires half a second later.
      cast.caster = 'ascendant';
      cast.target = 'wayfinder';
      cast.casterClip = ['Cast', 0.2];
      step = (t) => {
        const charge = t < 1 ? Math.max(0.05, t / 1.5) : 0;
        const release = t >= 1 && t < 1.5 ? Math.max(0.02, (t - 1) / 0.5) : 0;
        casterState = { ...none, charge, release, facing };
        at(t, 1.5, () => {
          vfx.beam(C, aim, 1100, 145, HEIGHT * 0.62);
          vfx.arcZap(T, CHEST);
        });
      };
      break;
    case 'eye':
      // Eye of Destruction on the target: half a second of warning, then the blast.
      cast.caster = 'ascendant';
      cast.target = 'wayfinder';
      cast.casterClip = ['Cast', 0.25];
      step = (t) => {
        zones = t < 0.5 ? [{ id: 7, pos: T, radius: 250, centerRadius: 100, k: t / 0.5 }] : [];
        at(t, 0.5, () => {
          vfx.eyeBurst(T, 250, 100);
          vfx.arcZap(T, CHEST, 0.7);
          marked = t;
        });
        state = { ...none, slowed: marked >= 0 };
      };
      break;
    case 'barrage': {
      // Skyline Barrage: the bow is drawn over a second, then the crescent flies through the target.
      cast.caster = 'wayfinder';
      cast.target = 'ascendant';
      step = (t, dt) => {
        cast.casterClip = ['Cast', t < 1 ? (t * 8) / 30 : 8 / 30 + (t - 1)];
        vfx.ults.bow(1, C, CHEST, t < 1 ? { k: t, seconds: 1, dir: aim } : null, dt);
        at(t, 1, () => {
          vfx.ults.barrageRelease(1, C, aim, CHEST);
          fly('barrage', C, { x: C.x + aim.x * 5000, y: C.y + aim.y * 5000 }, 2000, 34, 320, () => {});
        });
        const reach = Math.hypot(T.x - C.x, T.y - C.y) - RADIUS - 160;
        at(t, 1 + reach / 2000, () => vfx.ults.barrageHit(T, CHEST, aim));
        stepMissile(dt);
      };
      break;
    }
    case 'gale': {
      // Final Gale: knocked up a moment before, then held for two seconds, cut three times and slammed.
      cast.caster = 'exiledblade';
      cast.target = 'wayfinder';
      cast.casterAt = { x: T.x + aim.x * 120, y: T.y + aim.y * 120 };
      step = (t, dt) => {
        at(t, 0.1, () => vfx.gales.start(1, 2, C, cast.casterAt, T, HEIGHT, HEIGHT, 100, 2));
        const pose = vfx.gales.pose(1);
        const held = t < 2.1;
        if (pose) vfx.gales.track(1, cast.casterAt, T, true, held, 2.1 - t);
        lift = vfx.gales.lift(2) ?? (held ? 100 : 0);
        casterLift = vfx.gales.lift(1) ?? 0;
        slump = vfx.gales.slump(2, SLUMP);
        cast.casterClip = pose ? ['Ult', pose.k < 1 ? pose.k * 2 : 1 + pose.k] : ['Idle', 0];
        state = { ...none, airborne: held && !pose };
      };
      break;
    }
    case 'rite':
      // Rite of Ascension: the channel opens, then shots leave at 0.6 s and 1.3 s and fly 0.627 s each.
      cast.caster = 'ascendant';
      cast.target = 'wayfinder';
      cast.casterClip = ['Cast', 8 / 30];
      step = (t, dt) => {
        vfx.ults.channel(1, C, 0, HEIGHT, t < 2.4 ? t + 1e-3 : null, dt);
        const shots = [];
        [0.6, 1.3].forEach((from, i) => {
          at(t, from, () => vfx.ults.riteLaunch(C, HEIGHT * RITE_CHEST, aim));
          if (t >= from && t < from + 0.627) shots.push({ id: i, from: C, pos: T, h: HEIGHT * RITE_CHEST, k: (t - from) / 0.627, total: 0.627 });
          at(t, from + 0.627, () => {
            vfx.ults.riteBurst(T, 200);
            vfx.arcZap(T, CHEST, 0.7);
          });
        });
        vfx.ults.shots(shots, dt);
        ring.visible = shots.length > 0;
        ring.position.set(T.x, 3, T.y);
      };
      break;
    case 'stun':
      cast.caster = 'ascendant';
      step = (t, dt) => {
        at(t, 0, () => {
          vfx.muzzle(C, aim, CHEST, 0x5cc8ff, 1);
          fly('shock', C, T, 1400, 50, 120, () => {
            vfx.shockHit(T, CHEST, RADIUS);
            vfx.stunBurst(T, HEIGHT + 20);
            marked = t;
          });
        });
        stepMissile(dt);
        state = { ...none, stunned: marked >= 0 && t - marked < 1.5 };
      };
      break;
    case 'slow':
      cast.caster = 'ascendant';
      step = () => {
        state = { ...none, slowed: true };
      };
      break;
    case 'ignite':
      cast.caster = 'exiledblade';
      cast.target = 'veiledfist';
      step = (t) => {
        at(t, 0.05, () => vfx.ignite(C, T, CHEST));
        state = { ...none, burning: t >= 0.05 };
      };
      break;
    case 'exhaust':
      cast.caster = 'exiledblade';
      cast.target = 'veiledfist';
      step = (t) => {
        at(t, 0.05, () => vfx.exhaust(C, T, CHEST, HEIGHT, RADIUS));
        state = { ...none, exhausted: t >= 0.05, slowed: t >= 0.05 };
      };
      break;
    case 'heal':
      cast.caster = 'wayfinder';
      step = (t) => at(t, 0.05, () => vfx.heal(C, HEIGHT));
      break;
    case 'barrier':
      cast.caster = 'wayfinder';
      step = (t) => at(t, 0.05, () => vfx.barrier(C, HEIGHT));
      break;
    case 'burst':
      cast.caster = 'veiledfist';
      step = (t) => at(t, 0.05, () => vfx.burst(C, 350, 0xffb347));
      break;
    default:
      step = () => {};
  }
  return {
    cast,
    effect,
    step(t, dt) {
      step(t, dt);
      vfx.unit(2, T, lift, HEIGHT, RADIUS, state, dt);
      if (casterState) vfx.unit(1, cast.casterAt ?? C, 0, HEIGHT, RADIUS, casterState, dt);
      vfx.sweep();
      vfx.zones(zones, dt);
      vfx.walls(walls, dt);
    },
    get lift() {
      return lift;
    },
    get casterLift() {
      return casterLift;
    },
    get slump() {
      return slump;
    },
    dispose() {
      missile?.dispose();
    },
  };
}

// The game's camera: 56 degrees down, 40 degree lens, the view turned 45 degrees.
const camera = new PerspectiveCamera(40, (loop ? 2 : 1), 10, 20000);
const ROT = -Math.PI / 4;
const FORWARD = { x: -Math.sin(ROT), y: -Math.cos(ROT) };
function place(zoom, look) {
  const d = (1500 / (2 * Math.tan(MathUtils.degToRad(20)))) * zoom;
  const pitch = MathUtils.degToRad(56);
  const back = d * Math.cos(pitch);
  camera.position.set(look.x - FORWARD.x * back, d * Math.sin(pitch), look.y - FORWARD.y * back);
  camera.lookAt(look.x, 0, look.y);
  camera.updateProjectionMatrix();
}

function stage(sc) {
  if (sc.effect !== 'rite') ring.visible = false;
  for (const m of Object.values(models)) m.hide(true);
  const caster = models[sc.cast.caster];
  const target = models[sc.cast.target];
  caster.hide(false);
  target.hide(false);
  caster.place(sc.cast.casterAt ?? C, T);
  target.place(T, sc.cast.casterAt ?? C);
  target.root.position.y = sc.lift;
  caster.root.position.y = sc.casterLift;
  if (sc.slump) {
    target.root.quaternion.premultiply(SLUMP);
    const mid = new Vector3(0, HEIGHT * 0.5, 0);
    target.root.position.add(mid).sub(mid.clone().applyQuaternion(SLUMP));
  }
  caster.pose(...sc.cast.casterClip);
  target.pose(...sc.cast.targetClip);
}

const DT = 1 / 60;
const look = { x: (C.x + T.x) / 2, y: (C.y + T.y) / 2 };
if (loop) {
  // Live: replay one effect every 2.4 seconds.
  let vfx = null;
  let sc = null;
  let t = 0;
  let last = performance.now();
  const restart = () => {
    if (vfx) scene.remove(vfx.root);
    sc?.dispose();
    vfx = new Vfx();
    scene.add(vfx.root);
    sc = scenario(loop, vfx);
    t = 0;
  };
  restart();
  const frame = (now) => {
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    t += dt;
    if (t > 2.4) restart();
    sc.step(t, dt);
    stage(sc);
    vfx.update(dt, camera, size);
    place(0.6, look);
    renderer.setViewport(0, 0, size * 2, size);
    renderer.setScissor(0, 0, size * 2, size);
    renderer.render(scene, camera);
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
  window.done = true;
} else {
  const labels = document.getElementById('labels');
  cells.forEach((cell, i) => {
    const vfx = new Vfx();
    scene.add(vfx.root);
    const sc = scenario(cell.effect, vfx);
    for (let t = 0; t <= cell.t + 1e-6; t += DT) {
      sc.step(t, DT);
      vfx.update(DT, camera, size);
    }
    stage(sc);
    place(cell.zoom, cell.focus === 'c' ? sc.cast.casterAt ?? C : cell.focus === 't' ? T : look);
    const cx = (i % cols) * size;
    const glY = (rows - 1 - Math.floor(i / cols)) * size;
    renderer.setViewport(cx, glY, size, size);
    renderer.setScissor(cx, glY, size, size);
    renderer.render(scene, camera);
    scene.remove(vfx.root);
    sc.dispose();
    const d = document.createElement('div');
    d.style.left = cx + 'px';
    d.style.top = Math.floor(i / cols) * size + 'px';
    d.textContent = `${cell.effect} ${cell.t.toFixed(2)}s`;
    labels.appendChild(d);
  });
  window.done = true;
}
