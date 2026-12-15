// The objects the fingerprint pages draw instead of icons: branch building, branch server, desk
// calendar (today's date — attendance), monitor (HR system), memory card (memory), fingerprint sensor,
// three figurines (people), the scan-log clipboard (records), a wall clock and a warning beacon.
//
// They are modelled in code with the SAME renderer, environment light and materials as the
// fingerprint terminal (`terminal-model.ts`), so everything on the page is one physical world —
// real light, real reflections, real shadow — not a set of drawn glyphs. Like the terminal
// thumbnails, they are drawn ahead of time: `scripts/render-fingerprint-art.mjs` runs this file and
// keeps the pictures in `components/fp-art/`. NO PAGE IMPORTS IT, so no reader's browser draws them.
// After changing a model here, run the script again.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { SVGLoader } from 'three/examples/jsm/loaders/SVGLoader.js';
import { MARK_BAND_PATH, MARK_HEIGHT, MARK_RIBBON_PATH, MARK_WIDTH } from '../../../../shared/ui/brand-mark-paths';
import { encode, makeRenderer, makeScene } from './terminal-model';
import { LAMP } from '../fp-palette';

export type PropKey =
  | 'building'
  | 'buildingDark'
  | 'server'
  | 'serverDown'
  | 'calendar'
  | 'monitor'
  | 'hub'
  | 'hubDim'
  | 'memoryCard'
  | 'fingerprint'
  | 'people'
  | 'records'
  | 'beacon'
  | 'beaconWarn'
  | 'beaconCalm'
  | 'clock';

const SIZE = 320;

/**
 * One family, built by one maker: white enamel, ECMS indigo in its light and deep shades, indigo-tinted
 * steel, and warm lamplight wherever somebody is in. Green, amber and red stay with the lamps that
 * report a state (`LAMP`).
 */
const M = {
  white: '#f7f7ff',
  pale: '#e4e6fb',
  light: '#c6cbf6',
  mid: '#8d93cf',
  dark: '#4a4fa0',
  graphite: '#2a2d5e',
  black: '#12143a',
  steel: '#d5d9f0',
  brand: '#4338e0',
  brandDeep: '#2f2a9e',
  brandLight: '#8b93fb',
  warm: '#ffc65c',
  warmDeep: '#f58a12',
} as const;

// ── Small helpers ───────────────────────────────────────────────────────────────────────────────

const canvasTex = (w: number, h: number, draw: (g: CanvasRenderingContext2D) => void): THREE.CanvasTexture => {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d');
  if (g) draw(g);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
};

const rrect = (g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void => {
  g.beginPath();
  g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + h, r);
  g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r);
  g.arcTo(x, y, x + w, y, r);
  g.closePath();
};

const shadowUnder = (w: number, d: number, y: number, strength = 0.5): THREE.Mesh => {
  const tex = canvasTex(256, 256, (g) => {
    const grad = g.createRadialGradient(128, 128, 0, 128, 128, 128);
    grad.addColorStop(0, `rgba(0,0,0,${strength})`);
    grad.addColorStop(0.55, `rgba(0,0,0,${strength * 0.45})`);
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, 256, 256);
  });
  const m = new THREE.Mesh(
    new THREE.PlaneGeometry(w, d),
    new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false }),
  );
  m.rotation.x = -Math.PI / 2;
  m.position.y = y;
  return m;
};

const glowUnder = (color: string, w: number, d: number, y: number, opacity = 0.5): THREE.Mesh => {
  const tex = canvasTex(256, 256, (g) => {
    const grad = g.createRadialGradient(128, 128, 0, 128, 128, 128);
    grad.addColorStop(0, 'rgba(255,255,255,0.95)');
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, 256, 256);
  });
  const m = new THREE.Mesh(
    new THREE.PlaneGeometry(w, d),
    new THREE.MeshBasicMaterial({ map: tex, color, transparent: true, opacity, depthWrite: false, blending: THREE.AdditiveBlending }),
  );
  m.rotation.x = -Math.PI / 2;
  m.position.y = y;
  return m;
};

// ── The objects ─────────────────────────────────────────────────────────────────────────────────

/** A four-storey branch office: white walls, an indigo roof, and its windows lit warm (or dark). */
const building = (lit: boolean): THREE.Group => {
  const g = new THREE.Group();
  const W = 1.5;
  const H = 1.7;
  const D = 1.1;
  const facade = (cols: number, w: number, h: number, emit = false) =>
    canvasTex(512, Math.round((512 * h) / w), (c) => {
      const cw = c.canvas.width;
      const ch = c.canvas.height;
      c.fillStyle = emit ? '#000000' : lit ? M.white : M.light;
      c.fillRect(0, 0, cw, ch);
      const rows = 4;
      const padX = cw * 0.08;
      const padTop = ch * 0.06;
      const padBot = ch * 0.2;
      const gw = (cw - padX * 2) / cols;
      const gh = (ch - padTop - padBot) / rows;
      for (let r = 0; r < rows; r++) {
        for (let k = 0; k < cols; k++) {
          const x = padX + k * gw + gw * 0.12;
          const y = padTop + r * gh + gh * 0.16;
          const on = lit && (r * 7 + k * 3) % 5 !== 0;
          const grad = c.createLinearGradient(x, y, x, y + gh * 0.68);
          if (on) {
            grad.addColorStop(0, emit ? '#ffb347' : '#f5a533');
            grad.addColorStop(1, emit ? '#ff7a12' : '#dd6a10');
          } else if (emit) {
            grad.addColorStop(0, '#000000');
            grad.addColorStop(1, '#000000');
          } else {
            grad.addColorStop(0, M.dark);
            grad.addColorStop(1, M.graphite);
          }
          c.fillStyle = grad;
          c.fillRect(x, y, gw * 0.76, gh * 0.68);
          if (!emit) {
            c.fillStyle = 'rgba(255,255,255,0.18)';
            c.fillRect(x, y, gw * 0.76, gh * 0.08);
          }
        }
        if (emit) continue;
        c.fillStyle = 'rgba(0,0,0,0.08)';
        c.fillRect(0, padTop + (r + 1) * gh - 3, cw, 3);
      }
      // Ground floor glazing / door.
      c.fillStyle = emit ? (lit ? M.warm : '#000000') : lit ? M.warm : M.graphite;
      c.fillRect(cw * 0.36, ch - padBot + ch * 0.04, cw * 0.28, padBot - ch * 0.04);
      c.fillStyle = 'rgba(0,0,0,0.25)';
      c.fillRect(cw * 0.495, ch - padBot + ch * 0.04, cw * 0.01, padBot);
    });
  const front = facade(5, W, H);
  const side = facade(4, D, H);
  const frontGlow = facade(5, W, H, true);
  const sideGlow = facade(4, D, H, true);
  const stone = new THREE.MeshPhysicalMaterial({ color: lit ? M.white : M.light, roughness: 0.7 });
  const lightOn = (map: THREE.Texture, glowMap: THREE.Texture) =>
    new THREE.MeshStandardMaterial({
      map,
      roughness: 0.55,
      emissive: lit ? new THREE.Color('#ffc070') : new THREE.Color('#000000'),
      emissiveMap: lit ? glowMap : null,
      emissiveIntensity: lit ? 0.7 : 0,
    });
  // Box faces: +x, -x, +y, -y, +z, -z.
  const body = new THREE.Mesh(new THREE.BoxGeometry(W, H, D), [lightOn(side, sideGlow), lightOn(side, sideGlow), stone, stone, lightOn(front, frontGlow), lightOn(front, frontGlow)]);
  body.position.y = H / 2;
  g.add(body);
  // Parapet and roof plant.
  const roofMat = new THREE.MeshPhysicalMaterial({ color: lit ? M.brand : M.mid, roughness: 0.4, clearcoat: 0.6 });
  const parapet = new THREE.Mesh(new RoundedBoxGeometry(W + 0.06, 0.08, D + 0.06, 2, 0.02), roofMat);
  parapet.position.y = H + 0.04;
  g.add(parapet);
  const plantMat = new THREE.MeshPhysicalMaterial({ color: lit ? M.brandLight : M.mid, roughness: 0.35, metalness: 0.2 });
  const plant = new THREE.Mesh(new RoundedBoxGeometry(0.42, 0.18, 0.32, 2, 0.03), plantMat);
  plant.position.set(-0.3, H + 0.17, -0.1);
  const plant2 = new THREE.Mesh(new RoundedBoxGeometry(0.26, 0.14, 0.26, 2, 0.03), plantMat);
  plant2.position.set(0.35, H + 0.15, 0.15);
  g.add(plant, plant2);
  // Entrance canopy.
  const canopy = new THREE.Mesh(
    new RoundedBoxGeometry(0.62, 0.04, 0.26, 2, 0.015),
    new THREE.MeshPhysicalMaterial({ color: lit ? M.brand : M.dark, roughness: 0.4, clearcoat: 0.6 }),
  );
  canopy.position.set(0, H * 0.2 + 0.02, D / 2 + 0.12);
  g.add(canopy);
  // Plinth.
  const plinth = new THREE.Mesh(
    new RoundedBoxGeometry(W + 0.5, 0.06, D + 0.5, 2, 0.02),
    new THREE.MeshPhysicalMaterial({ color: lit ? M.brandLight : M.mid, roughness: 0.7 }),
  );
  plinth.position.y = -0.03;
  g.add(plinth);
  g.add(shadowUnder(W * 2.2, D * 2.2, -0.065, 0.45));
  if (lit) g.add(glowUnder('#ffc46b', W * 2.4, D * 2.2, -0.06, 0.3));
  return g;
};

/**
 * The branch server: a real tower server, the kind that stands in a branch's IT cupboard — a
 * brushed steel chassis, a perforated front bezel, four hot-swap drive trays
 * with their activity lights, a small status display, USB ports and a lit power button.
 */
const server = (up: boolean): THREE.Group => {
  const g = new THREE.Group();
  const W = 0.74;
  const H = 1.56;
  const D = 1.5;
  const led = up ? LAMP.ok : LAMP.bad;

  // Chassis: brushed steel sides, a satin black front frame.
  const brushed = canvasTex(512, 512, (c) => {
    c.fillStyle = M.mid;
    c.fillRect(0, 0, 512, 512);
    for (let y = 0; y < 512; y += 1) {
      const v = 92 + Math.floor(Math.random() * 14);
      c.fillStyle = `rgba(${v},${v + 4},${v + 92},0.4)`;
      c.fillRect(0, y, 512, 1);
    }
    // A vent band near the back of the side panel.
    c.fillStyle = '#1b1e23';
    for (let y = 60; y < 452; y += 14) for (let x = 400; x < 480; x += 14) c.fillRect(x, y, 9, 4);
  });
  const sideMat = new THREE.MeshPhysicalMaterial({ map: brushed, metalness: 0.85, roughness: 0.38, clearcoat: 0.35 });
  const body = new THREE.Mesh(new RoundedBoxGeometry(W, H, D, 5, 0.035), sideMat);
  body.position.y = H / 2;
  g.add(body);
  // Top cover seam and a recessed carry handle.
  const seam = new THREE.Mesh(new THREE.BoxGeometry(W + 0.002, 0.008, D - 0.3), new THREE.MeshStandardMaterial({ color: '#15171b' }));
  seam.position.set(0, H - 0.12, -0.08);
  g.add(seam);

  // Front bezel.
  const bezelTex = canvasTex(512, 1080, (c) => {
    c.fillStyle = '#121418';
    c.fillRect(0, 0, 512, 1080);
    // Perforated grille over the top half.
    const grad = c.createLinearGradient(0, 0, 512, 0);
    grad.addColorStop(0, '#1c1f25');
    grad.addColorStop(0.5, '#262a31');
    grad.addColorStop(1, '#1c1f25');
    c.fillStyle = grad;
    rrect(c, 34, 40, 444, 430, 14);
    c.fill();
    c.fillStyle = '#07080a';
    for (let y = 58; y < 456; y += 11) {
      for (let x = 50 + ((y / 11) % 2) * 5.5; x < 464; x += 11) {
        c.beginPath();
        c.arc(x, y, 3.2, 0, Math.PI * 2);
        c.fill();
      }
    }
    // Brand plate.
    c.fillStyle = '#2d3139';
    rrect(c, 186, 486, 140, 22, 6);
    c.fill();
    // Four hot-swap drive trays.
    for (let i = 0; i < 4; i++) {
      const y = 534 + i * 92;
      c.fillStyle = '#2a2e35';
      rrect(c, 34, y, 444, 80, 8);
      c.fill();
      c.fillStyle = '#1a1d22';
      for (let x = 60; x < 300; x += 10) c.fillRect(x, y + 16, 5, 48);
      // Release lever.
      const lv = c.createLinearGradient(0, y, 0, y + 80);
      lv.addColorStop(0, '#9aa3ae');
      lv.addColorStop(1, '#5d646e');
      c.fillStyle = lv;
      rrect(c, 318, y + 12, 140, 56, 8);
      c.fill();
      c.fillStyle = '#3b4149';
      c.fillRect(332, y + 36, 112, 6);
    }
    // Status display and USB ports.
    c.fillStyle = '#05060a';
    rrect(c, 34, 920, 230, 58, 8);
    c.fill();
    c.fillStyle = up ? M.brandLight : M.mid;
    c.font = 'bold 26px monospace';
    c.fillText(up ? 'SYS  OK' : 'NO LINK', 56, 959);
    for (const x of [300, 380]) {
      c.fillStyle = '#05060a';
      rrect(c, x, 932, 56, 26, 4);
      c.fill();
      c.fillStyle = M.dark;
      c.fillRect(x + 8, 940, 40, 8);
    }
    c.fillStyle = 'rgba(255,255,255,0.05)';
    c.fillRect(0, 0, 512, 4);
  });
  const bezel = new THREE.Mesh(
    new RoundedBoxGeometry(W - 0.02, H - 0.04, 0.06, 4, 0.025),
    [
      new THREE.MeshPhysicalMaterial({ color: '#16181c', metalness: 0.4, roughness: 0.5 }),
      new THREE.MeshPhysicalMaterial({ color: '#16181c', metalness: 0.4, roughness: 0.5 }),
      new THREE.MeshPhysicalMaterial({ color: '#16181c', metalness: 0.4, roughness: 0.5 }),
      new THREE.MeshPhysicalMaterial({ color: '#16181c', metalness: 0.4, roughness: 0.5 }),
      new THREE.MeshPhysicalMaterial({ map: bezelTex, metalness: 0.35, roughness: 0.55, clearcoat: 0.3 }),
      new THREE.MeshPhysicalMaterial({ color: '#16181c' }),
    ],
  );
  bezel.position.set(0, H / 2, D / 2 + 0.01);
  g.add(bezel);

  // Drive activity lights, the power button and the system light: lit, so they read in the picture.
  const fz = D / 2 + 0.042;
  const lamp = (color: string, r: number, x: number, y: number) => {
    const m = new THREE.Mesh(new THREE.CircleGeometry(r, 24), new THREE.MeshBasicMaterial({ color, toneMapped: false }));
    m.position.set(x, y, fz);
    g.add(m);
  };
  const fw = W - 0.02;
  const fh = H - 0.04;
  const toY = (py: number) => H / 2 + fh / 2 - (py / 1080) * fh;
  const toX = (px: number) => -fw / 2 + (px / 512) * fw;
  for (let i = 0; i < 4; i++) {
    const y = toY(534 + i * 92 + 40);
    lamp(up ? LAMP.ok : M.dark, 0.011, toX(300), y + 0.012);
    lamp(up && i % 2 === 0 ? LAMP.ok : M.dark, 0.011, toX(300), y - 0.014);
  }
  const btn = new THREE.Mesh(
    new THREE.TorusGeometry(0.03, 0.007, 12, 40),
    new THREE.MeshBasicMaterial({ color: up ? M.brandLight : M.dark, toneMapped: false }),
  );
  btn.position.set(toX(470), toY(945), fz);
  g.add(btn);
  lamp(led, 0.016, toX(470), toY(500));

  // Rubber feet.
  const footMat = new THREE.MeshPhysicalMaterial({ color: '#0d0f12', roughness: 0.8 });
  for (const x of [-W / 2 + 0.09, W / 2 - 0.09]) {
    for (const z of [-D / 2 + 0.12, D / 2 - 0.12]) {
      const foot = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.05, 0.035, 20), footMat);
      foot.position.set(x, -0.017, z);
      g.add(foot);
    }
  }
  g.add(shadowUnder(W * 2.6, D * 1.9, -0.035, 0.5));
  return g;
};

/** A desk calendar on its easel: indigo header band, the day's number, the month grid, spiral rings. */
const calendar = (day: number): THREE.Group => {
  const g = new THREE.Group();
  const W = 1.6;
  const H = 1.25;
  const lean = 0.32;
  const page = canvasTex(640, 500, (c) => {
    c.fillStyle = '#fbfbf9';
    c.fillRect(0, 0, 640, 500);
    const grad = c.createLinearGradient(0, 0, 0, 120);
    grad.addColorStop(0, M.brand);
    grad.addColorStop(1, M.brandDeep);
    c.fillStyle = grad;
    c.fillRect(0, 0, 640, 120);
    c.fillStyle = 'rgba(255,255,255,0.9)';
    for (let i = 0; i < 7; i++) c.fillRect(80 + i * 72, 78, 34, 8);
    c.fillStyle = '#1d2330';
    c.font = 'bold 150px "Segoe UI", system-ui, sans-serif';
    c.textAlign = 'center';
    c.fillText(String(day), 190, 310);
    c.fillStyle = '#aab0bb';
    for (let r = 0; r < 5; r++) {
      for (let k = 0; k < 5; k++) {
        const x = 360 + k * 52;
        const y = 168 + r * 56;
        c.fillStyle = r === 2 && k === 3 ? M.warmDeep : M.light;
        rrect(c, x, y, 34, 30, 6);
        c.fill();
      }
    }
    c.fillStyle = '#e4e6ea';
    c.fillRect(40, 380, 250, 10);
    c.fillRect(40, 410, 190, 10);
  });
  const paperMat = new THREE.MeshPhysicalMaterial({ map: page, roughness: 0.75, sheen: 0.3 });
  const backMat = new THREE.MeshPhysicalMaterial({ color: M.brandDeep, roughness: 0.5, clearcoat: 0.4 });
  // Front leaf (the pages) and the board behind, as an A-frame.
  const leaf = new THREE.Mesh(new THREE.BoxGeometry(W, H, 0.025), [backMat, backMat, backMat, backMat, paperMat, backMat]);
  leaf.position.set(0, (H / 2) * Math.cos(lean), (H / 2) * Math.sin(lean) * 0.6);
  leaf.rotation.x = -lean;
  g.add(leaf);
  const board = new THREE.Mesh(new THREE.BoxGeometry(W, H, 0.03), backMat);
  board.position.set(0, (H / 2) * Math.cos(lean), -(H / 2) * Math.sin(lean) * 0.6 - 0.05);
  board.rotation.x = lean;
  g.add(board);
  // Spiral rings across the top.
  const ringMat = new THREE.MeshPhysicalMaterial({ color: M.steel, metalness: 1, roughness: 0.22 });
  const ringGeo = new THREE.TorusGeometry(0.07, 0.012, 10, 28);
  for (let i = 0; i < 12; i++) {
    const ring = new THREE.Mesh(ringGeo, ringMat);
    ring.rotation.y = Math.PI / 2;
    ring.position.set(-W / 2 + 0.12 + i * ((W - 0.24) / 11), H * Math.cos(lean) + 0.01, -0.03);
    g.add(ring);
  }
  g.add(shadowUnder(W * 1.9, 1.6, -0.005, 0.5));
  return g;
};

/** A slim desktop monitor showing the HR dashboard, on an aluminium stand. */
const monitor = (): THREE.Group => {
  const g = new THREE.Group();
  const W = 2.0;
  const H = 1.22;
  const screen = canvasTex(800, 480, (c) => {
    const bg = c.createLinearGradient(0, 0, 800, 480);
    bg.addColorStop(0, '#272b78');
    bg.addColorStop(1, M.black);
    c.fillStyle = bg;
    c.fillRect(0, 0, 800, 480);
    c.fillStyle = '#1b1e58';
    c.fillRect(0, 0, 140, 480);
    for (let i = 0; i < 6; i++) {
      c.fillStyle = i === 1 ? '#7c83ff' : '#363b8a';
      rrect(c, 24, 40 + i * 52, 92, 26, 6);
      c.fill();
    }
    // Number tiles.
    for (let i = 0; i < 3; i++) {
      c.fillStyle = '#2b2f80';
      rrect(c, 170 + i * 205, 36, 185, 96, 12);
      c.fill();
      c.fillStyle = M.mid;
      c.fillRect(190 + i * 205, 100, 80, 10);
      c.fillStyle = M.white;
      c.fillRect(190 + i * 205, 56, 110, 26);
    }
    // Bar chart.
    c.fillStyle = '#2b2f80';
    rrect(c, 170, 156, 600, 290, 14);
    c.fill();
    const bars = [0.42, 0.66, 0.55, 0.8, 0.62, 0.9, 0.74, 0.58, 0.86, 0.7];
    bars.forEach((v, i) => {
      const h = 220 * v;
      const grad = c.createLinearGradient(0, 420 - h, 0, 420);
      grad.addColorStop(0, i === 5 ? M.warm : '#d5dcff');
      grad.addColorStop(1, i === 5 ? M.warmDeep : '#7c83ff');
      c.fillStyle = grad;
      rrect(c, 200 + i * 56, 420 - h, 32, h, 6);
      c.fill();
    });
  });
  const bezelMat = new THREE.MeshPhysicalMaterial({ color: M.black, roughness: 0.3, metalness: 0.2, clearcoat: 0.8 });
  const panel = new THREE.Mesh(new RoundedBoxGeometry(W, H, 0.06, 4, 0.025), bezelMat);
  panel.position.y = 0.62 + H / 2;
  g.add(panel);
  const display = new THREE.Mesh(
    new THREE.PlaneGeometry(W - 0.07, H - 0.07),
    new THREE.MeshBasicMaterial({ map: screen, toneMapped: false }),
  );
  display.position.set(0, panel.position.y, 0.031);
  g.add(display);
  const glass = new THREE.Mesh(
    new THREE.PlaneGeometry(W - 0.07, H - 0.07),
    new THREE.MeshPhysicalMaterial({ color: '#ffffff', transparent: true, opacity: 0.06, roughness: 0.05, clearcoat: 1, depthWrite: false }),
  );
  glass.position.set(0, panel.position.y, 0.032);
  g.add(glass);
  const alu = new THREE.MeshPhysicalMaterial({ color: M.steel, metalness: 1, roughness: 0.28 });
  const neck = new THREE.Mesh(new RoundedBoxGeometry(0.2, 0.7, 0.08, 3, 0.03), alu);
  neck.position.set(0, 0.36, -0.12);
  neck.rotation.x = 0.12;
  g.add(neck);
  const base = new THREE.Mesh(new RoundedBoxGeometry(0.8, 0.04, 0.5, 4, 0.02), alu);
  base.position.set(0, 0.02, -0.08);
  g.add(base);
  g.add(shadowUnder(2.4, 1.4, -0.002, 0.45));
  g.add(glowUnder(M.brand, 2.6, 1.6, 0, 0.35));
  return g;
};

/** The glass of the beacon: deeper than the lamps, since it is lit from inside. */
const GLASS = { bad: '#9c0a28', warn: '#f07c00', ok: '#02a05c' } as const;

/** A warning beacon: dark base and a glass dome lit from inside, in the colour of what it reports. */
const beacon = (state: keyof typeof GLASS): THREE.Group => {
  const g = new THREE.Group();
  const color = GLASS[state];
  const base = new THREE.Mesh(
    new THREE.CylinderGeometry(0.62, 0.7, 0.3, 64),
    new THREE.MeshPhysicalMaterial({ color: M.graphite, roughness: 0.4, metalness: 0.5, clearcoat: 0.6 }),
  );
  base.position.y = 0.15;
  g.add(base);
  const lens = new THREE.Mesh(
    new THREE.CylinderGeometry(0.5, 0.52, 0.7, 64, 1, true),
    new THREE.MeshPhysicalMaterial({
      color,
      emissive: new THREE.Color(color),
      emissiveIntensity: 0.22,
      transmission: 0.3,
      roughness: 0.15,
      clearcoat: 1,
      transparent: true,
      opacity: 0.96,
    }),
  );
  lens.position.y = 0.65;
  g.add(lens);
  const dome = new THREE.Mesh(
    new THREE.SphereGeometry(0.5, 64, 32, 0, Math.PI * 2, 0, Math.PI / 2),
    new THREE.MeshPhysicalMaterial({
      color,
      emissive: new THREE.Color(color),
      emissiveIntensity: 0.22,
      roughness: 0.12,
      clearcoat: 1,
      transparent: true,
      opacity: 0.96,
    }),
  );
  dome.position.y = 1.0;
  g.add(dome);
  // Fresnel ribs.
  const ribMat = new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.22 });
  for (let i = 0; i < 4; i++) {
    const rib = new THREE.Mesh(new THREE.TorusGeometry(0.515, 0.008, 6, 64), ribMat);
    rib.rotation.x = Math.PI / 2;
    rib.position.y = 0.38 + i * 0.16;
    g.add(rib);
  }
  const bulb = new THREE.PointLight(color, 1.5, 3);
  bulb.position.y = 0.8;
  g.add(bulb);
  g.add(shadowUnder(2.2, 2.2, -0.005, 0.4));
  g.add(glowUnder(color, 2.6, 2.6, -0.002, 0.16));
  return g;
};

/** A wall clock: indigo rim, white face with hour marks, hands at ten past ten. */
const clock = (): THREE.Group => {
  const g = new THREE.Group();
  const R = 1;
  const face = canvasTex(512, 512, (c) => {
    c.fillStyle = '#fbfbfa';
    c.beginPath();
    c.arc(256, 256, 256, 0, Math.PI * 2);
    c.fill();
    c.translate(256, 256);
    for (let i = 0; i < 60; i++) {
      const big = i % 5 === 0;
      c.save();
      c.rotate((i * Math.PI) / 30);
      c.fillStyle = big ? '#1d2330' : '#9aa1ad';
      c.fillRect(-(big ? 5 : 2), -228, big ? 10 : 4, big ? 36 : 14);
      c.restore();
    }
    const hand = (angle: number, len: number, w: number, col: string) => {
      c.save();
      c.rotate(angle);
      c.fillStyle = col;
      rrect(c, -w / 2, -len, w, len + 24, w / 2);
      c.fill();
      c.restore();
    };
    hand((10 / 12) * Math.PI * 2 + (10 / 60) * (Math.PI / 6), 120, 16, '#1d2330');
    hand((10 / 60) * Math.PI * 2, 180, 10, '#1d2330');
    hand((38 / 60) * Math.PI * 2, 200, 7, M.warmDeep);
    c.fillStyle = M.warmDeep;
    c.beginPath();
    c.arc(0, 0, 12, 0, Math.PI * 2);
    c.fill();
  });
  const rimMat = new THREE.MeshPhysicalMaterial({ color: M.brand, metalness: 0.25, roughness: 0.2, clearcoat: 1 });
  const rim = new THREE.Mesh(new THREE.TorusGeometry(R, 0.09, 24, 96), rimMat);
  g.add(rim);
  const back = new THREE.Mesh(new THREE.CylinderGeometry(R, R, 0.16, 96), new THREE.MeshPhysicalMaterial({ color: '#e9ebef', roughness: 0.5 }));
  back.rotation.x = Math.PI / 2;
  back.position.z = -0.08;
  g.add(back);
  const dial = new THREE.Mesh(new THREE.CircleGeometry(R - 0.02, 96), new THREE.MeshPhysicalMaterial({ map: face, roughness: 0.5 }));
  dial.position.z = 0.005;
  g.add(dial);
  const glass = new THREE.Mesh(
    new THREE.SphereGeometry(R * 3, 64, 16, 0, Math.PI * 2, 0, 0.33),
    new THREE.MeshPhysicalMaterial({ color: '#ffffff', transparent: true, opacity: 0.08, roughness: 0.02, clearcoat: 1, depthWrite: false }),
  );
  glass.rotation.x = Math.PI / 2;
  glass.position.z = -R * 3 + 0.16;
  g.add(glass);
  g.position.y = R + 0.1;
  const holder = new THREE.Group();
  holder.add(g);
  holder.add(shadowUnder(2.4, 1.2, 0, 0.45));
  return holder;
};

/** A memory card standing on its edge: notched corner, gold contacts, a label. (Memory.) */
const memoryCard = (): THREE.Group => {
  const g = new THREE.Group();
  const W = 1.36;
  const H = 1.74;
  const DEPTH = 0.16;
  const NOTCH = 0.34;
  const R = 0.12;
  const x = W / 2;
  // The outline, clockwise from the bottom left, with the top right corner cut off.
  const outline = new THREE.Shape();
  outline.moveTo(-x + R, 0);
  outline.lineTo(x - R, 0);
  outline.quadraticCurveTo(x, 0, x, R);
  outline.lineTo(x, H - NOTCH);
  outline.lineTo(x - NOTCH, H);
  outline.lineTo(-x + R, H);
  outline.quadraticCurveTo(-x, H, -x, H - R);
  outline.lineTo(-x, R);
  outline.quadraticCurveTo(-x, 0, -x + R, 0);
  const body = new THREE.Mesh(
    new THREE.ExtrudeGeometry(outline, { depth: DEPTH, bevelEnabled: true, bevelThickness: 0.025, bevelSize: 0.025, bevelSegments: 4, curveSegments: 12 }),
    new THREE.MeshPhysicalMaterial({ color: M.brand, roughness: 0.32, clearcoat: 0.8, clearcoatRoughness: 0.15 }),
  );
  g.add(body);
  const face = DEPTH + 0.026;
  // Gold contacts along the top, each in its own dark slot.
  const gold = new THREE.MeshPhysicalMaterial({ color: '#f2b233', metalness: 0.85, roughness: 0.26, clearcoat: 0.6 });
  const slot = new THREE.MeshPhysicalMaterial({ color: M.graphite, roughness: 0.6 });
  for (let k = 0; k < 6; k++) {
    const cx = -x + 0.17 + k * 0.165;
    const well = new THREE.Mesh(new RoundedBoxGeometry(0.135, 0.46, 0.012, 2, 0.005), slot);
    well.position.set(cx, H - 0.34, face);
    const pin = new THREE.Mesh(new RoundedBoxGeometry(0.1, 0.42, 0.03, 2, 0.012), gold);
    pin.position.set(cx, H - 0.34, face + 0.008);
    g.add(well, pin);
  }
  // The label: how full it is, as a bar.
  const label = canvasTex(512, 384, (c) => {
    c.fillStyle = '#ffffff';
    c.fillRect(0, 0, 512, 384);
    c.fillStyle = M.brandDeep;
    rrect(c, 48, 62, 250, 44, 22);
    c.fill();
    c.fillStyle = M.light;
    rrect(c, 48, 140, 170, 28, 14);
    c.fill();
    c.fillStyle = M.pale;
    rrect(c, 48, 244, 416, 68, 34);
    c.fill();
    c.fillStyle = M.brand;
    rrect(c, 48, 244, 270, 68, 34);
    c.fill();
  });
  const white = new THREE.MeshPhysicalMaterial({ color: '#ffffff', roughness: 0.6 });
  const sticker = new THREE.Mesh(
    new THREE.BoxGeometry(W - 0.24, 0.84, 0.012),
    [white, white, white, white, new THREE.MeshPhysicalMaterial({ map: label, roughness: 0.55, clearcoat: 0.3 }), white],
  );
  sticker.position.set(0, 0.56, face + 0.004);
  g.add(sticker);
  g.add(shadowUnder(W * 1.9, 1.2, -0.03, 0.45));
  return g;
};

/** Draws a fingertip's ridges (loops on top, gentle bands below) inside a fingertip outline. */
const drawRidges = (c: CanvasRenderingContext2D, w: number, h: number, color: string, width: number, apart = 1): void => {
  const cx = w / 2;
  const cy = h * 0.5;
  c.save();
  c.beginPath();
  c.ellipse(cx, cy + h * 0.02, w * 0.4, h * 0.43, 0, 0, Math.PI * 2);
  c.clip();
  c.strokeStyle = color;
  c.lineWidth = width;
  c.lineCap = 'round';
  for (let i = 1; i <= 15 / apart; i++) {
    const rx = 12 * i * apart + 4;
    const ry = 15 * i * apart + 8;
    const a0 = Math.PI * 0.9;
    const a1 = Math.PI * 2.1;
    const brk = a0 + (a1 - a0) * (0.25 + ((i * 37) % 50) / 100);
    c.beginPath();
    c.ellipse(cx, cy - i * 1.5, rx, ry, 0, a0, brk - 0.06);
    c.stroke();
    c.beginPath();
    c.ellipse(cx, cy - i * 1.5, rx, ry, 0, brk + 0.06, a1);
    c.stroke();
  }
  for (let y = cy + 40; y < h; y += 17 * apart) {
    c.beginPath();
    c.moveTo(cx - w * 0.45, y + 14);
    c.quadraticCurveTo(cx, y - 26, cx + w * 0.45, y + 14);
    c.stroke();
  }
  c.restore();
};

/** A fingerprint sensor standing up to face the reader: a lit fingerprint behind its glass. */
const fingerprint = (): THREE.Group => {
  const stand = new THREE.Group();
  const g = new THREE.Group();
  const lit = canvasTex(512, 640, (c) => {
    c.fillStyle = '#000000';
    c.fillRect(0, 0, 512, 640);
    drawRidges(c, 512, 640, '#ffffff', 19, 2.5);
  });
  const look = canvasTex(512, 640, (c) => {
    const grad = c.createLinearGradient(0, 0, 0, 640);
    grad.addColorStop(0, '#23276e');
    grad.addColorStop(1, '#0c0e30');
    c.fillStyle = grad;
    c.fillRect(0, 0, 512, 640);
    drawRidges(c, 512, 640, '#c3c9ff', 19, 2.5);
  });
  const housing = new THREE.Mesh(
    new RoundedBoxGeometry(1.5, 0.2, 1.8, 4, 0.14),
    new THREE.MeshPhysicalMaterial({ color: M.graphite, roughness: 0.45, clearcoat: 0.5 }),
  );
  housing.position.y = 0.1;
  g.add(housing);
  const bezel = new THREE.Mesh(
    new RoundedBoxGeometry(1.24, 0.04, 1.54, 3, 0.08),
    new THREE.MeshPhysicalMaterial({ color: M.steel, metalness: 1, roughness: 0.25 }),
  );
  bezel.position.y = 0.2;
  g.add(bezel);
  const glass = new THREE.Mesh(
    new THREE.PlaneGeometry(1.1, 1.38),
    new THREE.MeshPhysicalMaterial({
      map: look,
      emissive: new THREE.Color('#6f7dff'),
      emissiveMap: lit,
      emissiveIntensity: 1.1,
      roughness: 0.08,
      clearcoat: 1,
      clearcoatRoughness: 0.03,
    }),
  );
  glass.rotation.x = -Math.PI / 2;
  glass.position.y = 0.222;
  g.add(glass);
  // Turned up from lying flat, its lower edge on the floor.
  g.rotation.x = 1.36;
  g.position.y = 0.9;
  stand.add(g);
  stand.add(shadowUnder(2.5, 1.3, -0.005, 0.45));
  return stand;
};

/** Three desk figurines — a small team. (People.) */
const people = (): THREE.Group => {
  const g = new THREE.Group();
  const figure = (color: string, s: number): THREE.Group => {
    const f = new THREE.Group();
    const mat = new THREE.MeshPhysicalMaterial({ color, roughness: 0.32, clearcoat: 0.8, clearcoatRoughness: 0.15 });
    const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.3, 0.36, 8, 32), mat);
    torso.scale.set(1.2, 1, 0.85);
    torso.position.y = 0.48;
    f.add(torso);
    const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.1, 0.1, 24), mat);
    neck.position.y = 1.02;
    f.add(neck);
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.24, 48, 32), mat);
    head.position.y = 1.27;
    f.add(head);
    f.scale.setScalar(s);
    return f;
  };
  const left = figure(M.brandLight, 0.92);
  left.position.set(-0.68, 0, -0.32);
  g.add(left);
  const right = figure(M.pale, 0.92);
  right.position.set(0.68, 0, -0.32);
  g.add(right);
  const lead = figure(M.brand, 1.08);
  lead.position.set(0, 0, 0.12);
  g.add(lead);
  const base = new THREE.Mesh(
    new THREE.CylinderGeometry(1.35, 1.4, 0.08, 96),
    new THREE.MeshPhysicalMaterial({ color: M.graphite, roughness: 0.35, metalness: 0.4, clearcoat: 0.6 }),
  );
  base.scale.z = 0.62;
  base.position.y = -0.04;
  g.add(base);
  g.add(shadowUnder(3.2, 2.2, -0.085, 0.5));
  return g;
};

/** A clipboard holding the scan log: one line per scan, with its time and a tick. (Records.) */
const records = (): THREE.Group => {
  const g = new THREE.Group();
  const W = 1.3;
  const H = 1.75;
  const sheet = canvasTex(480, 640, (c) => {
    c.fillStyle = '#fcfcfa';
    c.fillRect(0, 0, 480, 640);
    c.fillStyle = '#1f2633';
    c.font = 'bold 34px "Segoe UI", system-ui, sans-serif';
    c.fillText('IN / OUT', 40, 92);
    c.fillStyle = '#e3e6eb';
    c.fillRect(40, 112, 400, 4);
    const times = ['08:02', '08:05', '08:11', '08:19', '08:24', '08:31', '08:40'];
    times.forEach((tm, i) => {
      const y = 150 + i * 66;
      c.save();
      c.translate(60, y + 20);
      c.scale(0.08, 0.08);
      drawRidges(c, 512, 640, M.brand, 30);
      c.restore();
      c.fillStyle = '#cbd1da';
      rrect(c, 116, y + 12, 150 - (i % 3) * 22, 16, 8);
      c.fill();
      c.fillStyle = '#334155';
      c.font = '600 26px "Segoe UI", system-ui, sans-serif';
      c.fillText(tm, 300, y + 32);
      c.strokeStyle = M.brand;
      c.lineWidth = 8;
      c.lineCap = 'round';
      c.beginPath();
      c.moveTo(398, y + 22);
      c.lineTo(410, y + 34);
      c.lineTo(432, y + 8);
      c.stroke();
      c.fillStyle = '#eef0f3';
      c.fillRect(40, y + 52, 400, 2);
    });
  });
  const board = new THREE.Mesh(
    new RoundedBoxGeometry(W, H, 0.05, 3, 0.06),
    new THREE.MeshPhysicalMaterial({ color: M.brand, roughness: 0.35, clearcoat: 0.8 }),
  );
  board.position.y = H / 2;
  g.add(board);
  const paper = new THREE.Mesh(new THREE.PlaneGeometry(W - 0.16, H - 0.28), new THREE.MeshPhysicalMaterial({ map: sheet, roughness: 0.8 }));
  paper.position.set(0, H / 2 - 0.08, 0.027);
  g.add(paper);
  const steel = new THREE.MeshPhysicalMaterial({ color: M.steel, metalness: 1, roughness: 0.2 });
  const clip = new THREE.Mesh(new RoundedBoxGeometry(0.62, 0.2, 0.08, 3, 0.03), steel);
  clip.position.set(0, H - 0.06, 0.05);
  g.add(clip);
  const lever = new THREE.Mesh(new THREE.TorusGeometry(0.12, 0.025, 12, 32, Math.PI), steel);
  lever.position.set(0, H + 0.04, 0.06);
  g.add(lever);
  g.rotation.x = -0.22;
  g.position.z = 0.3;
  g.add(shadowUnder(2.0, 1.2, -0.005, 0.45));
  return g;
};


/**
 * The ECMS hub: the company's own mark, and nothing else — its two shapes cut from the app's logo
 * paths and extruded into solid, glossy enamel, standing upright and facing the reader. The flow
 * lines run straight into it.
 */
const hub = (live: boolean): THREE.Group => {
  const g = new THREE.Group();
  const loader = new SVGLoader();
  const shapesOf = (d: string) =>
    loader
      .parse(`<svg xmlns="http://www.w3.org/2000/svg"><path d="${d}"/></svg>`)
      .paths.flatMap((p) => SVGLoader.createShapes(p));
  const depth = 90;
  const extrude = { depth, bevelEnabled: true, bevelThickness: 14, bevelSize: 9, bevelSegments: 3, curveSegments: 4 };
  const enamel = (color: string) =>
    new THREE.MeshPhysicalMaterial({ color, metalness: 0.15, roughness: 0.2, clearcoat: 1, clearcoatRoughness: 0.06, sheen: 0.4 });
  const mark = new THREE.Group();
  const parts: [string, string][] = [
    [MARK_RIBBON_PATH, live ? '#3e4097' : '#5b5e78'],
    [MARK_BAND_PATH, live ? '#6366f1' : '#8a8da6'],
  ];
  for (const [d, color] of parts) {
    const geo = new THREE.ExtrudeGeometry(shapesOf(d), extrude);
    mark.add(new THREE.Mesh(geo, enamel(color)));
  }
  // SVG space runs downward; flip it, centre it, and stand it on the floor at a sensible size.
  const s = 1.9 / MARK_HEIGHT;
  mark.scale.set(s, -s, s);
  mark.position.set((-MARK_WIDTH * s) / 2, MARK_HEIGHT * s + 0.02, (-depth * s) / 2);
  g.add(mark);
  g.add(shadowUnder(2.2, 1.2, -0.005, 0.45));
  if (live) g.add(glowUnder('#6366f1', 2.8, 1.8, -0.002, 0.5));
  return g;
};

const BUILDERS: Record<PropKey, { make: () => THREE.Group; yaw: number; pitch: number }> = {
  building: { make: () => building(true), yaw: -0.62, pitch: 0.32 },
  buildingDark: { make: () => building(false), yaw: -0.62, pitch: 0.32 },
  server: { make: () => server(true), yaw: -0.55, pitch: 0.26 },
  serverDown: { make: () => server(false), yaw: -0.55, pitch: 0.26 },
  calendar: { make: () => calendar(1), yaw: -0.45, pitch: 0.28 },
  monitor: { make: monitor, yaw: -0.42, pitch: 0.16 },
  hub: { make: () => hub(true), yaw: -0.38, pitch: 0.12 },
  hubDim: { make: () => hub(false), yaw: -0.38, pitch: 0.12 },
  memoryCard: { make: memoryCard, yaw: -0.45, pitch: 0.16 },
  fingerprint: { make: fingerprint, yaw: -0.4, pitch: 0.14 },
  people: { make: people, yaw: -0.3, pitch: 0.2 },
  records: { make: records, yaw: -0.35, pitch: 0.18 },
  beacon: { make: () => beacon('bad'), yaw: -0.3, pitch: 0.22 },
  beaconWarn: { make: () => beacon('warn'), yaw: -0.3, pitch: 0.22 },
  beaconCalm: { make: () => beacon('ok'), yaw: -0.3, pitch: 0.22 },
  clock: { make: clock, yaw: -0.35, pitch: 0.12 },
};

/** Frame the object: point the camera at its bounding sphere from the given yaw/pitch. */
const frame = (camera: THREE.PerspectiveCamera, obj: THREE.Object3D, yaw: number, pitch: number): void => {
  // Nested groups (the 3D logo is scaled inside one) need their world matrices before measuring.
  obj.updateMatrixWorld(true);
  const box = new THREE.Box3();
  // Shadows and glows are wider than the object; frame the solid parts only.
  obj.traverse((o) => {
    if (o instanceof THREE.Mesh && !(o.material instanceof THREE.MeshBasicMaterial && o.material.transparent)) box.expandByObject(o);
  });
  const sphere = box.getBoundingSphere(new THREE.Sphere());
  const dist = (sphere.radius / Math.sin(THREE.MathUtils.degToRad(camera.fov / 2))) * 1.02;
  const dir = new THREE.Vector3(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch));
  camera.position.copy(sphere.center).addScaledVector(dir, dist);
  camera.lookAt(sphere.center);
  camera.near = dist / 20;
  camera.far = dist * 4;
  camera.updateProjectionMatrix();
};

const disposeTree = (obj: THREE.Object3D): void => {
  obj.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    o.geometry.dispose();
    const mats = Array.isArray(o.material) ? o.material : [o.material];
    for (const m of mats) {
      for (const k of ['map', 'emissiveMap'] as const) (m as THREE.MeshStandardMaterial)[k]?.dispose();
      m.dispose();
    }
  });
};

/** Every object as a small WebP, by file name: one each, and the calendar once per day of the month. */
export const renderPropImages = async (): Promise<Record<string, string>> => {
  await document.fonts.ready;
  const canvas = document.createElement('canvas');
  const renderer = makeRenderer(canvas, true);
  renderer.setPixelRatio(1);
  renderer.setSize(SIZE, SIZE, false);
  const { scene, dispose } = await makeScene(renderer);
  const camera = new THREE.PerspectiveCamera(26, 1, 0.1, 50);
  const out: Record<string, string> = {};
  const shoot = (name: string, obj: THREE.Group, yaw: number, pitch: number): void => {
    scene.add(obj);
    frame(camera, obj, yaw, pitch);
    renderer.render(scene, camera);
    out[name] = encode(canvas);
    scene.remove(obj);
    disposeTree(obj);
  };
  for (const [key, { make, yaw, pitch }] of Object.entries(BUILDERS)) {
    if (key !== 'calendar') shoot(key, make(), yaw, pitch);
  }
  const { yaw, pitch } = BUILDERS.calendar;
  for (let day = 1; day <= 31; day++) shoot(`calendar-${String(day)}`, calendar(day), yaw, pitch);
  dispose();
  renderer.dispose();
  renderer.forceContextLoss();
  return out;
};
