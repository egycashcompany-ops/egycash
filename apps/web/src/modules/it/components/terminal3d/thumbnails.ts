// Still pictures of the terminal, one per state, for the machine cards. Rendered once with a single
// short-lived WebGL context and kept as images, so a page with fifty machines costs fifty <img>s,
// not fifty 3D scenes.
import * as THREE from 'three';
import { buildTerminal, makeRenderer, makeScene } from './terminal-model';
import { type MachineLight } from './machine-light';
import { breathe, encode, readArt, writeArt } from './art-cache';

const LIGHTS: MachineLight[] = ['live', 'online', 'busy', 'off', 'offline'];
let cache: Promise<Record<MachineLight, string>> | null = null;

const render = async (): Promise<Record<MachineLight, string>> => {
  if ('fonts' in document) await document.fonts.ready;
  const canvas = document.createElement('canvas');
  const renderer = makeRenderer(canvas, true);
  renderer.setPixelRatio(1);
  renderer.setSize(560, 400, false);
  const { scene, dispose } = await makeScene(renderer);
  const camera = new THREE.PerspectiveCamera(28, 560 / 400, 0.1, 50);
  camera.position.set(0, 0.45, 4.9);
  camera.lookAt(0, -0.06, 0);
  const model = buildTerminal();
  model.group.rotation.set(0.07, -0.48, 0);
  scene.add(model.group);
  const out = {} as Record<MachineLight, string>;
  for (const light of LIGHTS) {
    model.setScreen({ light });
    renderer.render(scene, camera);
    out[light] = encode(canvas);
    await breathe();
  }
  model.dispose();
  dispose();
  renderer.dispose();
  renderer.forceContextLoss();
  return out;
};

/** The five pictures; rendered on first call, shared afterwards. Rejects without WebGL. */
export const terminalThumbnails = (): Promise<Record<MachineLight, string>> => {
  cache ??= readArt<Record<MachineLight, string>>('thumbs')
    .then(async (hit) => {
      if (hit !== null && LIGHTS.every((l) => l in hit)) return hit;
      const fresh = await render();
      void writeArt('thumbs', 'thumbs', fresh);
      return fresh;
    })
    .catch((e: unknown) => {
    cache = null;
    throw e;
  });
  return cache;
};
