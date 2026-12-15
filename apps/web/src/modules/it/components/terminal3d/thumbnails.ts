// Still pictures of the terminal, one per state, for the machine cards: a page with fifty machines
// costs fifty <img>s, not fifty 3D scenes. Drawn ahead of time by `scripts/render-fingerprint-art.mjs`
// and kept in `components/fp-art/`, like the objects of `props.ts`; no page imports this file.
import * as THREE from 'three';
import { buildTerminal, encode, makeRenderer, makeScene } from './terminal-model';
import { type MachineLight } from './machine-light';

const LIGHTS: MachineLight[] = ['live', 'online', 'busy', 'off', 'offline'];

export const renderTerminalImages = async (): Promise<Record<string, string>> => {
  await document.fonts.ready;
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
  const out: Record<string, string> = {};
  for (const light of LIGHTS) {
    model.setScreen({ light });
    renderer.render(scene, camera);
    out[`terminal-${light}`] = encode(canvas);
  }
  model.dispose();
  dispose();
  renderer.dispose();
  renderer.forceContextLoss();
  return out;
};
