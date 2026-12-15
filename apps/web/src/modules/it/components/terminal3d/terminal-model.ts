// The fingerprint terminal, modelled in code after the photo of the branches' machine: a white
// glossy body, the colour screen top-left in a black bezel, the speaker grille top-right, the
// fingerprint sensor in its raised cup on the right, the 4×4 black keypad below a seam line.
//
// Built from primitives rather than a generated mesh: the machine is a hard-surface box, so code
// gives cleaner edges, a few kilobytes instead of megabytes, and a screen that is a live canvas —
// the EGYCASH mark alone (the same paths as `BrandMark`) plus the machine's own figures.
//
// Measurements are taken off the 1000 px reference photo (body ≈ 960 × 712 px) at 0.002 m per px,
// so the model is ≈ 19 × 14 cm like the real terminal (scaled ×10 to keep the camera numbers sane).
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { MARK_BAND_PATH, MARK_HEIGHT, MARK_RIBBON_PATH, MARK_WIDTH } from '../../../../shared/ui/brand-mark-paths';
import { LIGHT_COLOR, type MachineLight } from './machine-light';

const S = 0.002; // metres per photo pixel
const W = 1.92;
const H = 1.424;
const D = 0.3;
const FRONT = D / 2;
const px = (x: number): number => (x - 500) * S;
const py = (y: number): number => -(y - 484) * S;

// ── The screen ──────────────────────────────────────────────────────────────────────────────────

export const SCREEN_W = 768;
export const SCREEN_H = 572;

export interface ScreenInfo {
  /** The machine's state: it colours the status LED, the sensor and the glow under the machine. */
  light: MachineLight;
}

const ribbon = new Path2D(MARK_RIBBON_PATH);
const band = new Path2D(MARK_BAND_PATH);

/** The EGYCASH mark alone (no lettering), `h` tall, centred on (cx, cy), in its dark-surface tones. */
const drawMark = (ctx: CanvasRenderingContext2D, cx: number, cy: number, h: number): void => {
  const k = h / MARK_HEIGHT;
  ctx.save();
  ctx.translate(cx - (MARK_WIDTH * k) / 2, cy - h / 2);
  ctx.scale(k, k);
  ctx.fillStyle = '#8c90e0';
  ctx.fill(ribbon);
  ctx.fillStyle = '#b5b8ec';
  ctx.fill(band);
  ctx.restore();
};


/** Paints the terminal's screen: the EGYCASH mark alone. */
export const drawScreen = (ctx: CanvasRenderingContext2D, info: ScreenInfo): void => {
  const w = SCREEN_W;
  const h = SCREEN_H;
  void info;
  ctx.clearRect(0, 0, w, h);

  // A plain graphite display with a soft top light — the mark is the only colour on it.
  const bg = ctx.createLinearGradient(0, 0, 0, h);
  bg.addColorStop(0, '#16181d');
  bg.addColorStop(1, '#0a0b0e');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);
  const sheen = ctx.createRadialGradient(w / 2, h / 2, 10, w / 2, h / 2, w * 0.5);
  sheen.addColorStop(0, 'rgba(255,255,255,0.07)');
  sheen.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = sheen;
  ctx.fillRect(0, 0, w, h);

  // Only the EGYCASH mark, large and centred: no status bar, no text.
  drawMark(ctx, w / 2, h / 2, 330);
};

// ── The body ────────────────────────────────────────────────────────────────────────────────────

const KEY_LABELS: [string, string][] = [
  ['1', ''], ['2', 'ABC'], ['3', 'DEF'], ['ESC', ''],
  ['4', 'GHI'], ['5', 'JKL'], ['6', 'MNO'], ['▲', ''],
  ['7', 'PQRS'], ['8', 'TUV'], ['9', 'WXYZ'], ['▼', ''],
  ['◉/◀', ''], ['0', ''], ['▶', ''], ['M/OK', ''],
];

const keyTexture = (main: string, sub: string): THREE.CanvasTexture => {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 144;
  const ctx = c.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#ffffff';
    ctx.textBaseline = 'middle';
    const big = main.length === 1;
    ctx.font = `700 ${big ? 78 : 50}px "Segoe UI", Arial, sans-serif`;
    const mw = ctx.measureText(main).width;
    ctx.font = '700 40px "Segoe UI", Arial, sans-serif';
    const sw = sub ? ctx.measureText(sub).width + 6 : 0;
    const x0 = (256 - mw - sw) / 2;
    ctx.font = `700 ${big ? 78 : 50}px "Segoe UI", Arial, sans-serif`;
    ctx.fillText(main, x0, 76);
    if (sub) {
      ctx.font = '700 40px "Segoe UI", Arial, sans-serif';
      ctx.fillText(sub, x0 + mw + 6, 84);
    }
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
};

const radialTexture = (inner: string, outer: string): THREE.CanvasTexture => {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d');
  if (ctx) {
    const g = ctx.createRadialGradient(128, 128, 0, 128, 128, 128);
    g.addColorStop(0, inner);
    g.addColorStop(1, outer);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 256, 256);
  }
  return new THREE.CanvasTexture(c);
};

export interface TerminalModel {
  group: THREE.Group;
  /** Repaint the screen and the state lights. */
  setScreen: (info: ScreenInfo) => void;
  dispose: () => void;
}

export const buildTerminal = (): TerminalModel => {
  const group = new THREE.Group();
  const device = new THREE.Group();
  group.add(device);

  const shell = new THREE.MeshPhysicalMaterial({ color: '#f5f6f8', roughness: 0.32, metalness: 0, clearcoat: 0.7, clearcoatRoughness: 0.22, sheen: 0.2 });
  const shellBack = new THREE.MeshPhysicalMaterial({ color: '#e2e5ea', roughness: 0.55, clearcoat: 0.2 });
  const cup = new THREE.MeshPhysicalMaterial({ color: '#eceef2', roughness: 0.28, clearcoat: 0.8, clearcoatRoughness: 0.15 });
  const gloss = new THREE.MeshPhysicalMaterial({ color: '#0a0c10', roughness: 0.18, metalness: 0.1, clearcoat: 1, clearcoatRoughness: 0.08 });
  const keyMat = new THREE.MeshPhysicalMaterial({ color: '#121418', roughness: 0.38, clearcoat: 0.6, clearcoatRoughness: 0.3 });
  const holeMat = new THREE.MeshBasicMaterial({ color: '#23272f' });
  const seamDark = new THREE.MeshBasicMaterial({ color: '#c3c7cf' });
  const seamLight = new THREE.MeshBasicMaterial({ color: '#ffffff' });

  // Body, and the slimmer back shell it sits on.
  const body = new THREE.Mesh(new RoundedBoxGeometry(W, H, D, 6, 0.11), shell);
  device.add(body);
  const back = new THREE.Mesh(new RoundedBoxGeometry(W * 0.84, H * 0.8, 0.12, 4, 0.05), shellBack);
  back.position.z = -FRONT - 0.02;
  device.add(back);

  // The seam between the top half and the keypad half.
  const seamY = py(500);
  const seam = new THREE.Mesh(new THREE.PlaneGeometry(W - 0.2, 0.005), seamDark);
  seam.position.set(0, seamY, FRONT + 0.0008);
  const seamHi = new THREE.Mesh(new THREE.PlaneGeometry(W - 0.2, 0.004), seamLight);
  seamHi.position.set(0, seamY - 0.005, FRONT + 0.0008);
  device.add(seam, seamHi);

  // Screen: bezel, live canvas, glass.
  const bezel = new THREE.Mesh(new RoundedBoxGeometry(0.86, 0.594, 0.03, 4, 0.022), gloss);
  bezel.position.set(px(325), py(336.5), FRONT + 0.004);
  device.add(bezel);

  const canvas = document.createElement('canvas');
  canvas.width = SCREEN_W;
  canvas.height = SCREEN_H;
  const screenCtx = canvas.getContext('2d');
  const screenTex = new THREE.CanvasTexture(canvas);
  screenTex.colorSpace = THREE.SRGBColorSpace;
  screenTex.anisotropy = 8;
  const screenMat = new THREE.MeshBasicMaterial({ map: screenTex, toneMapped: false });
  const screen = new THREE.Mesh(new THREE.PlaneGeometry(0.73, 0.544), screenMat);
  screen.position.set(px(322.5), py(334), FRONT + 0.0195);
  device.add(screen);
  const glassMat = new THREE.MeshPhysicalMaterial({ color: '#ffffff', transparent: true, opacity: 0.07, roughness: 0.04, clearcoat: 1, depthWrite: false });
  const glass = new THREE.Mesh(new THREE.PlaneGeometry(0.76, 0.57), glassMat);
  glass.position.set(px(322.5), py(334), FRONT + 0.0205);
  device.add(glass);

  // Speaker grille.
  const holes: [number, number][] = [];
  for (const [y, xs] of [[203, [812]], [221, [784, 812, 840]], [239, [756, 784, 812, 840, 868]], [257, [756, 784, 812, 840, 868]], [275, [784, 812, 840]]] as const) {
    for (const x of xs) holes.push([x, y]);
  }
  const holeGeo = new THREE.CircleGeometry(0.0085, 20);
  const grille = new THREE.InstancedMesh(holeGeo, holeMat, holes.length);
  const m4 = new THREE.Matrix4();
  holes.forEach(([x, y], i) => grille.setMatrixAt(i, m4.makeTranslation(px(x), py(y), FRONT + 0.0009)));
  device.add(grille);

  // Fingerprint sensor: raised housing, inner cup, dark prism with a faint state glow, status LED.
  const housing = new THREE.Mesh(new RoundedBoxGeometry(0.396, 0.504, 0.07, 5, 0.075), shell);
  housing.position.set(px(811), py(474), FRONT + 0.005);
  device.add(housing);
  const cupMesh = new THREE.Mesh(new RoundedBoxGeometry(0.33, 0.43, 0.02, 4, 0.06), cup);
  cupMesh.position.set(px(811), py(478), FRONT + 0.034);
  device.add(cupMesh);
  const sensor = new THREE.Mesh(new RoundedBoxGeometry(0.2, 0.18, 0.02, 3, 0.02), gloss);
  sensor.position.set(px(795), py(506), FRONT + 0.042);
  device.add(sensor);
  const prismMat = new THREE.MeshStandardMaterial({ color: '#07080b', emissive: new THREE.Color(LIGHT_COLOR.online), emissiveIntensity: 0.09, roughness: 0.08, metalness: 0.3 });
  const prism = new THREE.Mesh(new THREE.PlaneGeometry(0.15, 0.12), prismMat);
  prism.position.set(px(795), py(506), FRONT + 0.0525);
  device.add(prism);
  const ledMat = new THREE.MeshBasicMaterial({ color: LIGHT_COLOR.online, toneMapped: false });
  const led = new THREE.Mesh(new THREE.CapsuleGeometry(0.008, 0.05, 4, 12), ledMat);
  led.rotation.z = Math.PI / 2;
  led.position.set(px(811), py(380), FRONT + 0.042);
  device.add(led);

  // Keypad.
  const keyGeo = new RoundedBoxGeometry(0.15, 0.086, 0.03, 3, 0.016);
  const labelGeo = new THREE.PlaneGeometry(0.14, 0.079);
  const labelMats: THREE.MeshBasicMaterial[] = [];
  const cols = [148, 266, 385, 502];
  const rows = [553, 622, 690, 758];
  KEY_LABELS.forEach(([main, sub], i) => {
    const x = px(cols[i % 4] ?? 0);
    const y = py(rows[Math.floor(i / 4)] ?? 0);
    const key = new THREE.Mesh(keyGeo, keyMat);
    key.position.set(x, y, FRONT + 0.006);
    const mat = new THREE.MeshBasicMaterial({ map: keyTexture(main, sub), transparent: true, depthWrite: false });
    labelMats.push(mat);
    const label = new THREE.Mesh(labelGeo, mat);
    label.position.set(x, y, FRONT + 0.0215);
    device.add(key, label);
  });

  // A slight lean back, as it would stand on its desk bracket.
  device.rotation.x = -0.05;

  // Contact shadow and the state's glow on the floor.
  const floorY = -H / 2 - 0.005;
  const shadowTex = radialTexture('rgba(0,0,0,0.55)', 'rgba(0,0,0,0)');
  const shadowMat = new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false });
  const shadow = new THREE.Mesh(new THREE.PlaneGeometry(W * 1.35, 0.9), shadowMat);
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.set(0, floorY, -0.05);
  group.add(shadow);
  const glowTex = radialTexture('rgba(255,255,255,0.9)', 'rgba(255,255,255,0)');
  const glowMat = new THREE.MeshBasicMaterial({ map: glowTex, color: LIGHT_COLOR.online, transparent: true, opacity: 0.14, depthWrite: false, blending: THREE.AdditiveBlending });
  const glow = new THREE.Mesh(new THREE.PlaneGeometry(W * 2, 1.6), glowMat);
  glow.rotation.x = -Math.PI / 2;
  glow.position.set(0, floorY - 0.002, 0.15);
  group.add(glow);

  const setScreen = (info: ScreenInfo): void => {
    if (screenCtx) drawScreen(screenCtx, info);
    screenTex.needsUpdate = true;
    const c = new THREE.Color(LIGHT_COLOR[info.light]);
    ledMat.color.copy(c);
    prismMat.emissive.copy(c);
    glowMat.color.copy(c);
    glowMat.opacity = info.light === 'off' ? 0.06 : 0.14;
  };

  const dispose = (): void => {
    group.traverse((o) => {
      if (o instanceof THREE.Mesh || o instanceof THREE.InstancedMesh) o.geometry.dispose();
    });
    for (const m of [shell, shellBack, cup, gloss, keyMat, holeMat, seamDark, seamLight, screenMat, glassMat, prismMat, ledMat, shadowMat, glowMat, ...labelMats]) {
      const map = (m as THREE.MeshBasicMaterial).map;
      if (map) map.dispose();
      m.dispose();
    }
  };

  return { group, setScreen, dispose };
};

// ── Shared scene setup ──────────────────────────────────────────────────────────────────────────

export const makeRenderer = (canvas: HTMLCanvasElement | undefined, preserve = false): THREE.WebGLRenderer => {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: preserve, powerPreference: 'low-power', ...(canvas ? { canvas } : {}) });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.setClearColor(0x000000, 0);
  return renderer;
};

export const makeScene = async (renderer: THREE.WebGLRenderer): Promise<{ scene: THREE.Scene; dispose: () => void }> => {
  const { RoomEnvironment } = await import('three/examples/jsm/environments/RoomEnvironment.js');
  const scene = new THREE.Scene();
  const pmrem = new THREE.PMREMGenerator(renderer);
  const room = new RoomEnvironment();
  const env = pmrem.fromScene(room, 0.04).texture;
  scene.environment = env;
  const key = new THREE.DirectionalLight('#ffffff', 1.6);
  key.position.set(-2.5, 3.5, 4);
  const rim = new THREE.DirectionalLight('#9fb4ff', 1.1);
  rim.position.set(3, 1.5, -3);
  scene.add(key, rim, new THREE.AmbientLight('#ffffff', 0.25));
  return {
    scene,
    dispose: () => {
      env.dispose();
      pmrem.dispose();
      room.dispose();
    },
  };
};

/** Encode a canvas small: WebP where the browser can (about a third of a PNG), else PNG. */
export const encode = (canvas: HTMLCanvasElement): string => {
  const webp = canvas.toDataURL('image/webp', 0.9);
  return webp.startsWith('data:image/webp') ? webp : canvas.toDataURL('image/png');
};
