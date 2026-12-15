// The live terminal: the picked machine, turning slowly on its own, draggable (or arrow keys) to look
// around it. Its screen shows that machine's name, people count, state and the time. Loaded lazily
// so three.js only reaches readers who open this page.
//
// It renders only while on screen and the tab is visible, holds still for reduced motion, and
// releases its WebGL context when it leaves. On its own it sways slowly, and 30 frames a second are
// enough for that; it goes to every frame only while somebody is turning it.
import { useEffect, useRef, type KeyboardEvent } from 'react';
import * as THREE from 'three';
import { buildTerminal, makeRenderer, makeScene, type ScreenInfo, type TerminalModel } from './terminal-model';

// The angle of the still picture the page shows first (thumbnails.ts), so the change is not seen.
const IDLE_YAW = -0.48;
const IDLE_FRAME_MS = 1000 / 30;
const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

export const TerminalViewer = ({
  screen,
  label,
  className,
  onFirstFrame,
}: {
  screen: ScreenInfo;
  label: string;
  className?: string;
  /** The model is on screen: whatever held its place may go. */
  onFirstFrame?: () => void;
}): JSX.Element => {
  const hostRef = useRef<HTMLDivElement>(null);
  const modelRef = useRef<TerminalModel | null>(null);
  const screenRef = useRef(screen);
  const nudgeRef = useRef<(dYaw: number) => void>(() => undefined);
  screenRef.current = screen;
  const firstRef = useRef(onFirstFrame);
  firstRef.current = onFirstFrame;

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    let disposed = false;
    let raf = 0;
    let visible = true;
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const renderer = makeRenderer(undefined);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.touchAction = 'pan-y';
    host.appendChild(renderer.domElement);

    const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 50);
    camera.position.set(0, 0.35, 4.6);
    camera.lookAt(0, -0.05, 0);

    // Pose: idle sway plus whatever the reader dragged in, eased.
    let yaw = IDLE_YAW;
    let pitch = 0.06;
    let userYaw = 0;
    let userPitch = 0;
    let dragging = false;
    let lastX = 0;
    let lastY = 0;
    let lastInput = -1e9;
    const start = performance.now();
    let drawnAt = start;

    nudgeRef.current = (d) => {
      userYaw = clamp(userYaw + d, -1.4, 1.4);
      lastInput = performance.now();
      if (still) draw();
    };

    let scene: THREE.Scene | null = null;
    let disposeScene = (): void => undefined;

    const resize = (): void => {
      const { clientWidth: w, clientHeight: h } = host;
      if (w === 0 || h === 0) return;
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      // Keep the whole terminal in frame on narrow hosts: fit its width as well as its height.
      const halfFov = THREE.MathUtils.degToRad(camera.fov / 2);
      camera.position.z = Math.max(4.6, 1.4 / (Math.tan(halfFov) * camera.aspect));
      camera.updateProjectionMatrix();
      draw(); // never leave a stretched frame on screen, even while the loop is paused
    };

    const draw = (): void => {
      const model = modelRef.current;
      if (!scene || !model) return;
      const now = performance.now();
      const t = (now - start) / 1000;
      // The easings below are per 60th of a second, whatever the frame rate is.
      const frames = Math.min((now - drawnAt) / (1000 / 60), 4);
      drawnAt = now;
      const ease = (part: number): number => (still ? 1 : 1 - (1 - part) ** frames);
      const idle = performance.now() - lastInput > 2500;
      if (idle && !dragging) {
        userYaw *= 0.96 ** frames; // drift back to the resting pose
        userPitch *= 0.96 ** frames;
      }
      const sway = still ? 0 : Math.sin(t * 0.45) * 0.16;
      yaw += (IDLE_YAW + sway + userYaw - yaw) * ease(0.06);
      pitch += (0.06 + userPitch - pitch) * ease(0.08);
      model.group.rotation.set(pitch, yaw, 0);
      model.group.position.y = still ? 0 : Math.sin(t * 0.9) * 0.025;
      renderer.render(scene, camera);
    };

    const loop = (): void => {
      raf = 0;
      if (disposed || !visible || document.hidden) return;
      const now = performance.now();
      if (dragging || now - lastInput < 1500 || now - drawnAt >= IDLE_FRAME_MS - 4) draw();
      raf = requestAnimationFrame(loop);
    };
    const kick = (): void => {
      if (!still && raf === 0) raf = requestAnimationFrame(loop);
    };

    void (async () => {
      if ('fonts' in document) await document.fonts.ready;
      const built = await makeScene(renderer);
      if (disposed) {
        built.dispose();
        return;
      }
      scene = built.scene;
      disposeScene = built.dispose;
      const model = buildTerminal();
      model.setScreen(screenRef.current);
      scene.add(model.group);
      modelRef.current = model;
      resize();
      draw();
      firstRef.current?.();
      kick();
    })();

    const ro = new ResizeObserver(resize);
    ro.observe(host);
    const io = new IntersectionObserver(([e]) => {
      visible = e?.isIntersecting ?? true;
      if (visible) kick();
    });
    io.observe(host);
    const onVis = (): void => kick();
    document.addEventListener('visibilitychange', onVis);

    const el = renderer.domElement;
    const down = (e: PointerEvent): void => {
      dragging = true;
      lastX = e.clientX;
      lastY = e.clientY;
      el.setPointerCapture(e.pointerId);
      host.dataset.dragging = 'true';
    };
    const move = (e: PointerEvent): void => {
      if (!dragging) return;
      userYaw = clamp(userYaw + (e.clientX - lastX) * 0.008, -1.4, 1.4);
      userPitch = clamp(userPitch + (e.clientY - lastY) * 0.004, -0.25, 0.35);
      lastX = e.clientX;
      lastY = e.clientY;
      lastInput = performance.now();
      if (still) draw();
    };
    const up = (): void => {
      dragging = false;
      lastInput = performance.now();
      delete host.dataset.dragging;
    };
    el.addEventListener('pointerdown', down);
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);

    return () => {
      disposed = true;
      cancelAnimationFrame(raf);
      ro.disconnect();
      io.disconnect();
      document.removeEventListener('visibilitychange', onVis);
      el.removeEventListener('pointerdown', down);
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', up);
      el.removeEventListener('pointercancel', up);
      modelRef.current?.dispose();
      modelRef.current = null;
      disposeScene();
      renderer.dispose();
      renderer.forceContextLoss();
      el.remove();
    };
  }, []);

  // Repaint the screen when what it shows changes.
  const key = JSON.stringify(screen);
  useEffect(() => {
    modelRef.current?.setScreen(screenRef.current);
  }, [key]);

  const onKey = (e: KeyboardEvent<HTMLDivElement>): void => {
    if (e.key === 'ArrowLeft') nudgeRef.current(-0.25);
    else if (e.key === 'ArrowRight') nudgeRef.current(0.25);
    else return;
    e.preventDefault();
  };

  return <div ref={hostRef} role="img" aria-label={label} tabIndex={0} onKeyDown={onKey} className={className} />;
};

export default TerminalViewer;
