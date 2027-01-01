// Review sheet for the champion GLBs: see index.html for the query parameters.
import {
  ACESFilmicToneMapping, AnimationMixer, Box3, Color, DirectionalLight, HemisphereLight, AmbientLight,
  Mesh, MeshStandardMaterial, PCFShadowMap, PerspectiveCamera, PlaneGeometry, PointLight, Scene,
  SRGBColorSpace, Vector3, WebGLRenderer, MathUtils,
} from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';

const q = new URLSearchParams(location.search);
const model = q.get('model') ?? 'wayfinder';
const cells = (q.get('cells') ?? 'Idle:0:front,Idle:0:tq,Idle:0:side,Idle:0:back,Idle:0:game').split(',').map((c) => {
  const [clip, t, view] = c.split(':');
  return { clip, t: Number(t), view: view ?? 'front' };
});
const cols = Number(q.get('cols') ?? Math.min(cells.length, 5));
const size = Number(q.get('size') ?? 300);
const rows = Math.ceil(cells.length / cols);
const light = q.get('light') ?? 'game';
const team = q.get('team') === 'red' ? 0xd8423a : 0x3a7bd5;

const renderer = new WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(1);
renderer.setSize(cols * size, rows * size);
renderer.outputColorSpace = SRGBColorSpace;
renderer.toneMapping = ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = PCFShadowMap;
renderer.setScissorTest(true);
document.body.appendChild(renderer.domElement);

const scene = new Scene();
if (light === 'menu') {
  scene.background = new Color(0x0a1018);
  scene.add(new HemisphereLight(0x8fb4d8, 0x0a0f14, 0.55), new AmbientLight(0xffffff, 0.15));
  const key = new DirectionalLight(0xffe2b8, 2.6);
  key.position.set(-1.6, 2.6, 2.4);
  const rim = new DirectionalLight(0x3fd8ff, 3.2);
  rim.position.set(1.8, 1.6, -2.2);
  const under = new PointLight(0xc8aa6e, 1.2, 4);
  under.position.set(0, 0.1, 0.8);
  scene.add(key, rim, under);
} else {
  scene.background = new Color(0x0d1a12);
  scene.add(new HemisphereLight(0xcfe3ff, 0x2a3a2a, 1.4));
  // The match's sun: offset (-700, 2600, -1500) from what it lights, in world units.
  const sun = new DirectionalLight(0xfff1d6, 2.6);
  sun.position.set(-0.7, 2.6, -1.5);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -2, right: 2, top: 2, bottom: -2, near: 0.1, far: 8 });
  sun.shadow.bias = -0.0005;
  scene.add(sun, sun.target);
  const ground = new Mesh(new PlaneGeometry(8, 8), new MeshStandardMaterial({ color: 0x3a4a2e, roughness: 1 }));
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  scene.add(ground);
}

const gltf = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).loadAsync(`/models/${model}.glb`);
const root = gltf.scene;
root.traverse((o) => {
  if (o.isMesh) {
    o.castShadow = true;
    o.receiveShadow = true;
    const mats = Array.isArray(o.material) ? o.material : [o.material];
    for (const m of mats) if (/^(Cape|Scarf|Sash|Band)$/.test(m.name)) m.color.setHex(team);
  }
});
scene.add(root);
const mixer = new AnimationMixer(root);
const clips = Object.fromEntries(gltf.animations.map((a) => [a.name, a]));
const box = new Box3().setFromObject(root);
const height = box.max.y;

// The game's camera: 40 degree FOV, pitched 56 degrees down, view rotated 45 degrees.
const camera = new PerspectiveCamera(40, 1, 0.05, 50);
function place(view) {
  const c = new Vector3(0, height * 0.5, 0);
  let yaw = 0;
  let pitch = 6;
  let dist = height * 2.1;
  let fov = 32;
  if (view === 'tq') yaw = 35;
  if (view === 'side') yaw = 90;
  if (view === 'back') yaw = 180;
  if (view === 'top') { pitch = 89; dist = height * 2.4; }
  if (view.startsWith('bust') || view.startsWith('waist') || view.startsWith('feet')) {
    // up close: bust / waist / feet, then nothing (front), q (three-quarter), s (side), b (back)
    c.y = height * (view.startsWith('bust') ? 0.76 : view.startsWith('waist') ? 0.48 : 0.14);
    view = view.replace(/^(bust|waist|feet)/, 'bust');
    dist = height * 0.95;
    fov = 30;
    yaw = view === 'bustq' ? 35 : view === 'busts' ? 90 : view === 'bustb' ? 160 : 0;
    pitch = 8;
  }
  if (view === 'game' || view === 'close' || view === 'gameback') {
    // The champion faces down-screen and a little to the side, as when walking toward the camera.
    pitch = 56;
    fov = 40;
    yaw = view === 'gameback' ? 200 : 25;
    // In a match a 170-unit champion stands ~1/8 of a 1500-unit-high view; close is 3x that.
    dist = view === 'game' ? height * 6.3 : height * 2.5;
    c.y = height * 0.45;
  }
  camera.fov = fov;
  const p = MathUtils.degToRad(pitch);
  const y = MathUtils.degToRad(yaw);
  camera.position.set(c.x + Math.sin(y) * Math.cos(p) * dist, c.y + Math.sin(p) * dist, c.z + Math.cos(y) * Math.cos(p) * dist);
  camera.lookAt(c);
  camera.updateProjectionMatrix();
}

const labels = document.getElementById('labels');
cells.forEach((cell, i) => {
  const cx = (i % cols) * size;
  const cy = Math.floor(i / cols) * size;
  const glY = (rows - 1 - Math.floor(i / cols)) * size;
  mixer.stopAllAction();
  const clip = clips[cell.clip];
  if (clip) {
    const a = mixer.clipAction(clip);
    a.reset().play();
    a.time = Math.min(cell.t, clip.duration - 1e-4);
    mixer.update(0);
  }
  place(cell.view);
  renderer.setViewport(cx, glY, size, size);
  renderer.setScissor(cx, glY, size, size);
  renderer.render(scene, camera);
  const d = document.createElement('div');
  d.style.left = cx + 'px';
  d.style.top = cy + 'px';
  d.textContent = `${cell.clip} ${cell.t.toFixed(2)}s ${cell.view}`;
  labels.appendChild(d);
});
window.info = { height, clips: gltf.animations.map((a) => [a.name, a.duration]), box: [box.min.toArray(), box.max.toArray()] };
window.done = true;
