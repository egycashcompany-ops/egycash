// The objects the fingerprint pages draw instead of icons: branch building, branch server, desk
// calendar (today's date — attendance), monitor (HR system), hard disk (memory), fingerprint sensor,
// three figurines (people), the scan-log clipboard (records), a wall clock and a warning beacon.
//
// They are modelled in code with the SAME renderer, environment light and materials as the
// fingerprint terminal (`terminal-model.ts`), so everything on the page is one physical world —
// real light, real reflections, real shadow — not a set of drawn glyphs. Like the terminal
// thumbnails, every object is rendered ONCE in a short-lived WebGL context and kept as a PNG.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { SVGLoader } from 'three/examples/jsm/loaders/SVGLoader.js';
import { MARK_BAND_PATH, MARK_HEIGHT, MARK_RIBBON_PATH, MARK_WIDTH } from '../../../../shared/ui/brand-mark-paths';
import { makeRenderer, makeScene } from './terminal-model';
import { breathe, encode, readArt, writeArt } from './art-cache';

export type PropKey =
  | 'building'
  | 'buildingDark'
  | 'server'
  | 'serverDown'
  | 'calendar'
  | 'monitor'
  | 'hub'
  | 'hubDim'
  | 'hardDisk'
  | 'fingerprint'
  | 'people'
  | 'records'
  | 'beacon'
  | 'beaconCalm'
  | 'clock';

const SIZE = 320;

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

/** A four-storey branch office: pale stone, a grid of windows (lit or dark), roof plant, canopy. */
const building = (lit: boolean): THREE.Group => {
  const g = new THREE.Group();
  const W = 1.5;
  const H = 1.7;
  const D = 1.1;
  const facade = (cols: number, w: number, h: number, emit = false) =>
    canvasTex(512, Math.round((512 * h) / w), (c) => {
      const cw = c.canvas.width;
      const ch = c.canvas.height;
      c.fillStyle = emit ? '#000000' : '#e9e4da';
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
            grad.addColorStop(0, emit ? '#ffb347' : '#f2a43c');
            grad.addColorStop(1, emit ? '#ff7a12' : '#c8641a');
          } else if (emit) {
            grad.addColorStop(0, '#000000');
            grad.addColorStop(1, '#000000');
          } else {
            grad.addColorStop(0, '#41566e');
            grad.addColorStop(1, '#1b2533');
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
      c.fillStyle = emit ? (lit ? '#ffcf7a' : '#000000') : lit ? '#ffe1a6' : '#253244';
      c.fillRect(cw * 0.36, ch - padBot + ch * 0.04, cw * 0.28, padBot - ch * 0.04);
      c.fillStyle = 'rgba(0,0,0,0.25)';
      c.fillRect(cw * 0.495, ch - padBot + ch * 0.04, cw * 0.01, padBot);
    });
  const front = facade(5, W, H);
  const side = facade(4, D, H);
  const frontGlow = facade(5, W, H, true);
  const sideGlow = facade(4, D, H, true);
  const stone = new THREE.MeshPhysicalMaterial({ color: '#e9e4da', roughness: 0.7 });
  const lightOn = (map: THREE.Texture, glowMap: THREE.Texture) =>
    new THREE.MeshStandardMaterial({
      map,
      roughness: 0.55,
      emissive: lit ? new THREE.Color('#ffc070') : new THREE.Color('#000000'),
      emissiveMap: lit ? glowMap : null,
      emissiveIntensity: lit ? 0.75 : 0,
    });
  // Box faces: +x, -x, +y, -y, +z, -z.
  const body = new THREE.Mesh(new THREE.BoxGeometry(W, H, D), [lightOn(side, sideGlow), lightOn(side, sideGlow), stone, stone, lightOn(front, frontGlow), lightOn(front, frontGlow)]);
  body.position.y = H / 2;
  g.add(body);
  // Parapet and roof plant.
  const roofMat = new THREE.MeshPhysicalMaterial({ color: '#d8d2c6', roughness: 0.6 });
  const parapet = new THREE.Mesh(new RoundedBoxGeometry(W + 0.06, 0.08, D + 0.06, 2, 0.02), roofMat);
  parapet.position.y = H + 0.04;
  g.add(parapet);
  const plantMat = new THREE.MeshPhysicalMaterial({ color: '#9aa3ad', roughness: 0.35, metalness: 0.6 });
  const plant = new THREE.Mesh(new RoundedBoxGeometry(0.42, 0.18, 0.32, 2, 0.03), plantMat);
  plant.position.set(-0.3, H + 0.17, -0.1);
  const plant2 = new THREE.Mesh(new RoundedBoxGeometry(0.26, 0.14, 0.26, 2, 0.03), plantMat);
  plant2.position.set(0.35, H + 0.15, 0.15);
  g.add(plant, plant2);
  // Entrance canopy.
  const canopy = new THREE.Mesh(
    new RoundedBoxGeometry(0.62, 0.04, 0.26, 2, 0.015),
    new THREE.MeshPhysicalMaterial({ color: '#3b4a5c', roughness: 0.3, metalness: 0.5 }),
  );
  canopy.position.set(0, H * 0.2 + 0.02, D / 2 + 0.12);
  g.add(canopy);
  // Plinth.
  const plinth = new THREE.Mesh(
    new RoundedBoxGeometry(W + 0.5, 0.06, D + 0.5, 2, 0.02),
    new THREE.MeshPhysicalMaterial({ color: '#c9c4ba', roughness: 0.8 }),
  );
  plinth.position.y = -0.03;
  g.add(plinth);
  g.add(shadowUnder(W * 2.2, D * 2.2, -0.065, 0.55));
  if (lit) g.add(glowUnder('#ffcf73', W * 2.4, D * 2.2, -0.06, 0.25));
  return g;
};

/**
 * The branch server: a real tower server, the kind that stands in a branch's IT cupboard — a
 * charcoal chassis with brushed side panels, a perforated front bezel, four hot-swap drive trays
 * with their activity lights, a small status display, USB ports and a lit power button.
 */
const server = (up: boolean): THREE.Group => {
  const g = new THREE.Group();
  const W = 0.74;
  const H = 1.56;
  const D = 1.5;
  const led = up ? '#22e584' : '#ff4d5e';

  // Chassis: brushed charcoal sides, a satin black front frame.
  const brushed = canvasTex(512, 512, (c) => {
    c.fillStyle = '#3a3f47';
    c.fillRect(0, 0, 512, 512);
    for (let y = 0; y < 512; y += 1) {
      const v = 52 + Math.floor(Math.random() * 14);
      c.fillStyle = `rgba(${v + 40},${v + 44},${v + 50},0.35)`;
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
    c.fillStyle = '#0a1a2c';
    rrect(c, 34, 920, 230, 58, 8);
    c.fill();
    c.fillStyle = up ? '#7cc4ff' : '#5b6675';
    c.font = 'bold 26px monospace';
    c.fillText(up ? 'SYS  OK' : 'NO LINK', 56, 959);
    for (const x of [300, 380]) {
      c.fillStyle = '#05060a';
      rrect(c, x, 932, 56, 26, 4);
      c.fill();
      c.fillStyle = '#2e6bdf';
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
    lamp(up ? '#2bea84' : '#4a525d', 0.011, toX(300), y + 0.012);
    lamp(up && i % 2 === 0 ? '#5fb0ff' : '#3a4250', 0.011, toX(300), y - 0.014);
  }
  const btn = new THREE.Mesh(
    new THREE.TorusGeometry(0.03, 0.007, 12, 40),
    new THREE.MeshBasicMaterial({ color: up ? '#9fd2ff' : '#5a626e', toneMapped: false }),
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
  g.add(shadowUnder(W * 2.6, D * 1.9, -0.035, 0.6));
  g.add(glowUnder(led, W * 2.6, D * 2.0, -0.03, up ? 0.28 : 0.25));
  return g;
};

/** A desk calendar on its easel: red header band, today's number, the month grid, spiral rings. */
const calendar = (): THREE.Group => {
  const g = new THREE.Group();
  const W = 1.6;
  const H = 1.25;
  const lean = 0.32;
  const day = new Date().getDate();
  const page = canvasTex(640, 500, (c) => {
    c.fillStyle = '#fbfbf9';
    c.fillRect(0, 0, 640, 500);
    const grad = c.createLinearGradient(0, 0, 0, 120);
    grad.addColorStop(0, '#ef4a55');
    grad.addColorStop(1, '#d4313f');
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
        c.fillStyle = r === 2 && k === 3 ? '#ef4a55' : '#c9ced6';
        rrect(c, x, y, 34, 30, 6);
        c.fill();
      }
    }
    c.fillStyle = '#e4e6ea';
    c.fillRect(40, 380, 250, 10);
    c.fillRect(40, 410, 190, 10);
  });
  const paperMat = new THREE.MeshPhysicalMaterial({ map: page, roughness: 0.75, sheen: 0.3 });
  const backMat = new THREE.MeshPhysicalMaterial({ color: '#2a2f38', roughness: 0.6 });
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
  const ringMat = new THREE.MeshPhysicalMaterial({ color: '#cfd3da', metalness: 1, roughness: 0.22 });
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
    bg.addColorStop(0, '#0f1b33');
    bg.addColorStop(1, '#0a1222');
    c.fillStyle = bg;
    c.fillRect(0, 0, 800, 480);
    c.fillStyle = '#16264a';
    c.fillRect(0, 0, 140, 480);
    for (let i = 0; i < 6; i++) {
      c.fillStyle = i === 1 ? '#3d7bff' : '#2a3c63';
      rrect(c, 24, 40 + i * 52, 92, 26, 6);
      c.fill();
    }
    // Number tiles.
    const tiles = ['#34d399', '#60a5fa', '#fbbf24'];
    tiles.forEach((col, i) => {
      c.fillStyle = '#18294d';
      rrect(c, 170 + i * 205, 36, 185, 96, 12);
      c.fill();
      c.fillStyle = col;
      c.fillRect(190 + i * 205, 100, 80, 10);
      c.fillStyle = '#e8eefc';
      c.fillRect(190 + i * 205, 56, 110, 26);
    });
    // Bar chart.
    c.fillStyle = '#18294d';
    rrect(c, 170, 156, 600, 290, 14);
    c.fill();
    const bars = [0.42, 0.66, 0.55, 0.8, 0.62, 0.9, 0.74, 0.58, 0.86, 0.7];
    bars.forEach((v, i) => {
      const h = 220 * v;
      const grad = c.createLinearGradient(0, 420 - h, 0, 420);
      grad.addColorStop(0, '#7aa7ff');
      grad.addColorStop(1, '#3d5fd6');
      c.fillStyle = grad;
      rrect(c, 200 + i * 56, 420 - h, 32, h, 6);
      c.fill();
    });
  });
  const bezelMat = new THREE.MeshPhysicalMaterial({ color: '#111318', roughness: 0.3, metalness: 0.2, clearcoat: 0.8 });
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
  const alu = new THREE.MeshPhysicalMaterial({ color: '#c7ccd4', metalness: 1, roughness: 0.28 });
  const neck = new THREE.Mesh(new RoundedBoxGeometry(0.2, 0.7, 0.08, 3, 0.03), alu);
  neck.position.set(0, 0.36, -0.12);
  neck.rotation.x = 0.12;
  g.add(neck);
  const base = new THREE.Mesh(new RoundedBoxGeometry(0.8, 0.04, 0.5, 4, 0.02), alu);
  base.position.set(0, 0.02, -0.08);
  g.add(base);
  g.add(shadowUnder(2.4, 1.4, -0.002, 0.5));
  g.add(glowUnder('#4f7bff', 2.6, 1.6, 0, 0.3));
  return g;
};

/** A warning beacon: dark base, red (or calm green) glass dome lit from inside. */
const beacon = (alarm: boolean): THREE.Group => {
  const g = new THREE.Group();
  const color = alarm ? '#f01e36' : '#12b04f';
  const base = new THREE.Mesh(
    new THREE.CylinderGeometry(0.62, 0.7, 0.3, 64),
    new THREE.MeshPhysicalMaterial({ color: '#23262d', roughness: 0.4, metalness: 0.5, clearcoat: 0.6 }),
  );
  base.position.y = 0.15;
  g.add(base);
  const lens = new THREE.Mesh(
    new THREE.CylinderGeometry(0.5, 0.52, 0.7, 64, 1, true),
    new THREE.MeshPhysicalMaterial({
      color,
      emissive: new THREE.Color(color),
      emissiveIntensity: 0.55,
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
      emissiveIntensity: 0.55,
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
  const bulb = new THREE.PointLight(color, 3, 3);
  bulb.position.y = 0.8;
  g.add(bulb);
  g.add(shadowUnder(2.2, 2.2, -0.005, 0.5));
  g.add(glowUnder(color, 3.2, 3.2, -0.002, 0.65));
  return g;
};

/** A wall clock: brushed aluminium rim, white face with hour marks, hands at ten past ten. */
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
    hand((38 / 60) * Math.PI * 2, 200, 4, '#e11d48');
    c.fillStyle = '#e11d48';
    c.beginPath();
    c.arc(0, 0, 12, 0, Math.PI * 2);
    c.fill();
  });
  const rimMat = new THREE.MeshPhysicalMaterial({ color: '#cfd4db', metalness: 1, roughness: 0.22 });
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

/** A 3.5" hard disk with its lid off: cast body, mirror platter, spindle, read arm. (Memory.) */
const hardDisk = (): THREE.Group => {
  const g = new THREE.Group();
  const W = 1.6;
  const D = 2.1;
  const cast = new THREE.MeshPhysicalMaterial({ color: '#5d636c', metalness: 0.75, roughness: 0.42 });
  const body = new THREE.Mesh(new RoundedBoxGeometry(W, 0.24, D, 3, 0.06), cast);
  body.position.y = 0.12;
  g.add(body);
  // The floor of the open bay, a shade darker.
  const bay = new THREE.Mesh(
    new RoundedBoxGeometry(W - 0.16, 0.02, D - 0.16, 2, 0.05),
    new THREE.MeshPhysicalMaterial({ color: '#3f444b', metalness: 0.6, roughness: 0.55 }),
  );
  bay.position.y = 0.245;
  g.add(bay);
  const rings = canvasTex(512, 512, (c) => {
    const grad = c.createRadialGradient(256, 256, 30, 256, 256, 256);
    grad.addColorStop(0, '#f4f6f8');
    grad.addColorStop(0.5, '#c9ced6');
    grad.addColorStop(1, '#eef1f4');
    c.fillStyle = grad;
    c.fillRect(0, 0, 512, 512);
    c.strokeStyle = 'rgba(80,90,105,0.18)';
    for (let r = 70; r < 256; r += 9) {
      c.lineWidth = r % 3 === 0 ? 2 : 1;
      c.beginPath();
      c.arc(256, 256, r, 0, Math.PI * 2);
      c.stroke();
    }
  });
  const platter = new THREE.Mesh(
    new THREE.CylinderGeometry(0.66, 0.66, 0.035, 96),
    [
      new THREE.MeshPhysicalMaterial({ color: '#d7dbe1', metalness: 1, roughness: 0.15 }),
      new THREE.MeshPhysicalMaterial({ map: rings, metalness: 1, roughness: 0.06, clearcoat: 1 }),
      new THREE.MeshPhysicalMaterial({ color: '#d7dbe1', metalness: 1, roughness: 0.15 }),
    ],
  );
  platter.position.set(0, 0.275, -0.3);
  g.add(platter);
  const steel = new THREE.MeshPhysicalMaterial({ color: '#e4e7eb', metalness: 1, roughness: 0.2 });
  const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 0.06, 48), steel);
  hub.position.set(0, 0.31, -0.3);
  g.add(hub);
  const screwGeo = new THREE.CylinderGeometry(0.022, 0.022, 0.02, 16);
  const darkScrew = new THREE.MeshPhysicalMaterial({ color: '#2a2d33', metalness: 0.8, roughness: 0.3 });
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    const sc = new THREE.Mesh(screwGeo, darkScrew);
    sc.position.set(Math.cos(a) * 0.1, 0.345, -0.3 + Math.sin(a) * 0.1);
    g.add(sc);
  }
  // The voice-coil magnet, the pivot and the arm reaching over the platter.
  const magnet = new THREE.Mesh(new RoundedBoxGeometry(0.5, 0.07, 0.36, 2, 0.03), new THREE.MeshPhysicalMaterial({ color: '#2b2e34', metalness: 0.6, roughness: 0.35 }));
  magnet.position.set(0.46, 0.29, 0.72);
  g.add(magnet);
  const pivot = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.12, 40), steel);
  pivot.position.set(0.5, 0.31, 0.42);
  g.add(pivot);
  const arm = new THREE.Group();
  arm.position.set(0.5, 0.335, 0.42);
  const beam = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.018, 0.8), steel);
  beam.position.z = -0.4;
  arm.add(beam);
  const head = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.03, 0.08), new THREE.MeshPhysicalMaterial({ color: '#c08a3e', metalness: 1, roughness: 0.3 }));
  head.position.z = -0.82;
  arm.add(head);
  arm.rotation.y = -0.42;
  g.add(arm);
  // Corner screws and the connector at the back.
  for (const [x, z] of [
    [-W / 2 + 0.09, -D / 2 + 0.09],
    [W / 2 - 0.09, -D / 2 + 0.09],
    [-W / 2 + 0.09, D / 2 - 0.09],
    [W / 2 - 0.09, D / 2 - 0.09],
  ] as const) {
    const sc = new THREE.Mesh(screwGeo, steel);
    sc.position.set(x, 0.25, z);
    g.add(sc);
  }
  const conn = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.12, 0.05), new THREE.MeshPhysicalMaterial({ color: '#15171b', roughness: 0.5 }));
  conn.position.set(0, 0.1, D / 2 + 0.02);
  g.add(conn);
  g.add(shadowUnder(2.6, 3.2, -0.005, 0.5));
  return g;
};

/** Draws a fingertip's ridges (loops on top, gentle bands below) inside a fingertip outline. */
const drawRidges = (c: CanvasRenderingContext2D, w: number, h: number, color: string, width: number): void => {
  const cx = w / 2;
  const cy = h * 0.5;
  c.save();
  c.beginPath();
  c.ellipse(cx, cy + h * 0.02, w * 0.4, h * 0.43, 0, 0, Math.PI * 2);
  c.clip();
  c.strokeStyle = color;
  c.lineWidth = width;
  c.lineCap = 'round';
  for (let i = 1; i <= 15; i++) {
    const rx = 12 * i + 4;
    const ry = 15 * i + 8;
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
  for (let y = cy + 40; y < h; y += 17) {
    c.beginPath();
    c.moveTo(cx - w * 0.45, y + 14);
    c.quadraticCurveTo(cx, y - 26, cx + w * 0.45, y + 14);
    c.stroke();
  }
  c.restore();
};

/** A fingerprint sensor: dark plastic housing, glass window with a lit fingerprint in it. */
const fingerprint = (): THREE.Group => {
  const g = new THREE.Group();
  const lit = canvasTex(512, 640, (c) => {
    c.fillStyle = '#000000';
    c.fillRect(0, 0, 512, 640);
    drawRidges(c, 512, 640, '#ffffff', 9);
  });
  const look = canvasTex(512, 640, (c) => {
    const grad = c.createLinearGradient(0, 0, 0, 640);
    grad.addColorStop(0, '#0b2233');
    grad.addColorStop(1, '#06121c');
    c.fillStyle = grad;
    c.fillRect(0, 0, 512, 640);
    drawRidges(c, 512, 640, '#5fd4ff', 9);
  });
  const housing = new THREE.Mesh(
    new RoundedBoxGeometry(1.5, 0.2, 1.8, 4, 0.14),
    new THREE.MeshPhysicalMaterial({ color: '#1d2027', roughness: 0.45, clearcoat: 0.5 }),
  );
  housing.position.y = 0.1;
  g.add(housing);
  const bezel = new THREE.Mesh(
    new RoundedBoxGeometry(1.24, 0.04, 1.54, 3, 0.08),
    new THREE.MeshPhysicalMaterial({ color: '#c3c8cf', metalness: 1, roughness: 0.25 }),
  );
  bezel.position.y = 0.2;
  g.add(bezel);
  const glass = new THREE.Mesh(
    new THREE.PlaneGeometry(1.1, 1.38),
    new THREE.MeshPhysicalMaterial({
      map: look,
      emissive: new THREE.Color('#38c8ff'),
      emissiveMap: lit,
      emissiveIntensity: 0.9,
      roughness: 0.08,
      clearcoat: 1,
      clearcoatRoughness: 0.03,
    }),
  );
  glass.rotation.x = -Math.PI / 2;
  glass.position.y = 0.222;
  g.add(glass);
  g.add(shadowUnder(2.4, 2.8, -0.005, 0.5));
  g.add(glowUnder('#38bdf8', 2.6, 3.0, -0.002, 0.35));
  return g;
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
  const left = figure('#c7d2fe', 0.92);
  left.position.set(-0.68, 0, -0.32);
  g.add(left);
  const right = figure('#e2e8f0', 0.92);
  right.position.set(0.68, 0, -0.32);
  g.add(right);
  const lead = figure('#6366f1', 1.08);
  lead.position.set(0, 0, 0.12);
  g.add(lead);
  const base = new THREE.Mesh(
    new THREE.CylinderGeometry(1.35, 1.4, 0.08, 96),
    new THREE.MeshPhysicalMaterial({ color: '#262a33', roughness: 0.35, metalness: 0.4, clearcoat: 0.6 }),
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
      drawRidges(c, 512, 640, '#6366f1', 26);
      c.restore();
      c.fillStyle = '#cbd1da';
      rrect(c, 116, y + 12, 150 - (i % 3) * 22, 16, 8);
      c.fill();
      c.fillStyle = '#334155';
      c.font = '600 26px "Segoe UI", system-ui, sans-serif';
      c.fillText(tm, 300, y + 32);
      c.strokeStyle = '#16a34a';
      c.lineWidth = 6;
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
    new THREE.MeshPhysicalMaterial({ color: '#8a5a2e', roughness: 0.55, clearcoat: 0.4 }),
  );
  board.position.y = H / 2;
  g.add(board);
  const paper = new THREE.Mesh(new THREE.PlaneGeometry(W - 0.16, H - 0.28), new THREE.MeshPhysicalMaterial({ map: sheet, roughness: 0.8 }));
  paper.position.set(0, H / 2 - 0.08, 0.027);
  g.add(paper);
  const steel = new THREE.MeshPhysicalMaterial({ color: '#d5d9df', metalness: 1, roughness: 0.2 });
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
  calendar: { make: calendar, yaw: -0.45, pitch: 0.28 },
  monitor: { make: monitor, yaw: -0.42, pitch: 0.16 },
  hub: { make: () => hub(true), yaw: -0.38, pitch: 0.12 },
  hubDim: { make: () => hub(false), yaw: -0.38, pitch: 0.12 },
  hardDisk: { make: hardDisk, yaw: -0.5, pitch: 0.78 },
  fingerprint: { make: fingerprint, yaw: -0.3, pitch: 0.95 },
  people: { make: people, yaw: -0.3, pitch: 0.2 },
  records: { make: records, yaw: -0.35, pitch: 0.18 },
  beacon: { make: () => beacon(true), yaw: -0.3, pitch: 0.22 },
  beaconCalm: { make: () => beacon(false), yaw: -0.3, pitch: 0.22 },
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

let cache: Promise<Record<PropKey, string>> | null = null;
let cacheDay = '';

const renderAll = async (): Promise<Record<PropKey, string>> => {
  if ('fonts' in document) await document.fonts.ready;
  const canvas = document.createElement('canvas');
  const renderer = makeRenderer(canvas, true);
  renderer.setPixelRatio(1);
  renderer.setSize(SIZE, SIZE, false);
  const { scene, dispose } = await makeScene(renderer);
  const camera = new THREE.PerspectiveCamera(26, 1, 0.1, 50);
  const out = {} as Record<PropKey, string>;
  for (const [key, spec] of Object.entries(BUILDERS) as [PropKey, (typeof BUILDERS)[PropKey]][]) {
    const obj = spec.make();
    scene.add(obj);
    frame(camera, obj, spec.yaw, spec.pitch);
    renderer.render(scene, camera);
    out[key] = encode(canvas);
    scene.remove(obj);
    disposeTree(obj);
    await breathe();
  }
  dispose();
  renderer.dispose();
  renderer.forceContextLoss();
  return out;
};

/** Every object as a PNG data URL; rendered on first call and shared afterwards. Rejects without WebGL. */
export const propImages = (): Promise<Record<PropKey, string>> => {
  const today = new Date().toDateString();
  if (today !== cacheDay) {
    cache = null;
    cacheDay = today;
  }
  const key = `props:${today}`;
  cache ??= readArt<Record<PropKey, string>>(key)
    .then(async (hit) => {
      if (hit !== null && Object.keys(BUILDERS).every((k) => k in hit)) return hit;
      const fresh = await renderAll();
      void writeArt(key, 'props', fresh);
      return fresh;
    })
    .catch((e: unknown) => {
    cache = null;
    throw e;
  });
  return cache;
};
