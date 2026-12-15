// «الأرضية» — the fingerprint network drawn as the place it is: every branch a floor, every machine
// standing on it as the real terminal (rendered, with its own screen and state light), the branch
// building and its server beside the name, and the problems pulled to the front as tickets with the
// one action that fixes each.
//
// Everything that looks like an object IS one: the pictures are rendered ahead of time from
// `terminal3d/props.ts` and `terminal3d/thumbnails.ts` (scripts/render-fingerprint-art.mjs), with the
// same light as the 3D terminal on the machine page, and shipped as small files in `fp-art/`.
import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { type ItFpMachineDto, type ItFpServerDto, type Locale } from '@ecms/contracts';
import type { useT } from '../../../platform/localization/useT';
import { formatNumber } from '../../../shared/lib/format';
import { CalendarIcon, ChevronIcon, HistoryIcon, LinkIcon, PlusIcon, SearchIcon } from '../../../shared/ui/icons';
import { cn } from '../../../shared/lib/cn';
import { CountUp, fpMachinePath, memoryPct, since, type Attention } from './fp-board';
import { FpsButton, LINK_BUTTON, SyncButton, type Lane } from './fp-signal';
import { PropImg, type PropArt, type PropKey } from './fp-props';
import { machineState, stateLight, type MachineLight } from './terminal3d/machine-light';
import { clockText, CLOCK_WARN_SECONDS, scheduleText } from './fp-schedule';

type T = ReturnType<typeof useT>;

// ── The look ────────────────────────────────────────────────────────────────────────────────────

export const FLOOR_CSS = `
/* Short names for the shared set (fp-palette.ts). */
.fpo{--bg:var(--fp-bg);--p1:var(--fp-s1);--p2:var(--fp-s2);--ln:var(--fp-line);--ln2:var(--fp-line2);
  --ink:var(--fp-ink);--mute:var(--fp-mute);--dim:var(--fp-dim);--ok:var(--fp-ok);--warn:var(--fp-warn);--bad:var(--fp-bad);--br:var(--fp-br);
  --tint:var(--fp-tint);--tint2:var(--fp-tint2);--lift:var(--fp-lift);--drop:var(--fp-drop);
  --s:var(--p1);--s2:var(--p2);--l:var(--ln);--i:var(--ink);--m:var(--mute);
  color:var(--ink);background:var(--fp-air),var(--bg);
  border-radius:28px;padding:18px;position:relative;isolation:isolate;overflow:hidden}
.fpo::before{content:"";position:absolute;inset:0;z-index:-1;pointer-events:none;opacity:.5;
  background-image:linear-gradient(var(--ln) 1px,transparent 1px),linear-gradient(90deg,var(--ln) 1px,transparent 1px);
  background-size:44px 44px;mask-image:linear-gradient(to bottom,#000,transparent 70%)}
.fpo *{box-sizing:border-box}
.fpo-num{font-variant-numeric:tabular-nums;font-feature-settings:"tnum"}
.fpo-bar{display:flex;flex-wrap:wrap;align-items:center;gap:14px;padding:4px 4px 18px}
.fpo-back{display:inline-flex;align-items:center;gap:8px;height:40px;padding-block:0;padding-inline:12px 14px;border-radius:999px;border:1px solid var(--ln2);
  background:var(--tint);color:var(--ink);font-size:13px;font-weight:600;transition:background .15s,border-color .15s}
.fpo-back:hover{background:var(--tint2);border-color:var(--fp-br-line)}
.fpo-back svg{width:16px;height:16px}
[dir=rtl] .fpo-back svg{transform:scaleX(-1)}
.fpo-h1{font-size:clamp(22px,2.4vw,30px);font-weight:800;letter-spacing:-.01em;line-height:1.15}
.fpo-live{display:inline-flex;align-items:center;gap:8px;font-size:13px;color:var(--mute)}
.fpo-dot{position:relative;width:9px;height:9px;border-radius:99px;background:var(--c);--c:var(--fp-ok-fill)}
.fpo-dot::after{content:"";position:absolute;inset:0;border-radius:inherit;background:var(--c);animation:fpo-ping 2s ease-out infinite}
.fpo-dot[data-s=warn]{--c:var(--fp-warn-fill)}.fpo-dot[data-s=bad]{--c:var(--fp-bad-fill)}
@keyframes fpo-ping{from{transform:scale(1);opacity:.6}75%,to{transform:scale(2.8);opacity:0}}
.fpo-panel{background:var(--p1);border:1px solid var(--ln);border-radius:22px;box-shadow:var(--lift)}
.fpo-h2{font-size:15px;font-weight:700;display:flex;align-items:center;gap:10px}
.fpo-sub{font-size:12.5px;color:var(--mute)}
/* The instrument strip */
.fpo-strip{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));margin-top:14px}
@media (max-width:1100px){.fpo-strip{grid-template-columns:repeat(3,minmax(0,1fr))}}
@media (max-width:640px){.fpo-strip{grid-template-columns:repeat(2,minmax(0,1fr))}}
.fpo-stat{display:flex;align-items:center;gap:12px;padding:14px 16px;text-align:start;position:relative;border:0;background:none;color:inherit;font:inherit}
.fpo-stat+.fpo-stat::before{content:"";position:absolute;inset-inline-start:0;top:18%;bottom:18%;width:1px;background:var(--ln)}
button.fpo-stat{cursor:pointer;border-radius:18px;transition:background .15s}
button.fpo-stat:hover{background:var(--tint)}
button.fpo-stat[aria-pressed=true]{background:var(--fp-br-soft);box-shadow:inset 0 0 0 1px var(--fp-br-line)}
button.fpo-stat:focus-visible{outline:2px solid var(--br);outline-offset:-2px}
.fpo-stat img{filter:drop-shadow(0 10px 14px var(--drop));transition:transform .25s cubic-bezier(.2,.7,.3,1)}
button.fpo-stat:hover img{transform:translateY(-3px) scale(1.04)}
.fpo-val{font-size:28px;font-weight:800;line-height:1}
.fpo-val small{font-size:14px;color:var(--dim);font-weight:600}
.fpo-val[data-t=ok]{color:var(--fp-ok-mark)}.fpo-val[data-t=warn]{color:var(--fp-warn-mark)}.fpo-val[data-t=bad]{color:var(--fp-bad-mark)}
.fpo-lab{font-size:12.5px;color:var(--ink);font-weight:600;margin-top:4px}
.fpo-hint{font-size:11.5px;color:var(--mute);margin-top:2px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
/* The network stands under one sky: day in light mode, night in dark, where the lit windows show. */
.fpo-sky{background:var(--fp-sky);border-color:var(--fp-line2);overflow:clip}
/* Things to fix: plain rows. A small lamp says how bad, the words say what, the button fixes it. */
.fpo-tickets{display:grid}
.fpo-ticket{display:flex;align-items:center;gap:14px;min-height:64px;padding:8px 6px}
.fpo-ticket+.fpo-ticket{border-top:1px solid var(--ln)}
.fpo-ticket .lamp{flex:none;width:9px;height:9px;border-radius:99px;background:var(--fp-bad-fill)}
.fpo-ticket[data-tone=warning] .lamp{background:var(--fp-warn-fill)}
.fpo-ticket .t-what{font-weight:700;font-size:14px}
.fpo-ticket .t-why{font-size:12.5px;color:var(--mute);line-height:1.45}
.fpo-ok{display:flex;align-items:center;gap:14px;padding:10px 6px}
/* Toolbar */
.fpo-tools{display:flex;flex-wrap:wrap;align-items:center;gap:10px;padding:12px;position:sticky;top:8px;z-index:5;
  background:var(--p1);border:1px solid var(--ln);border-radius:18px}
.fpo-search{position:relative;flex:1 1 220px}
.fpo-search input{width:100%;height:40px;border-radius:12px;border:1px solid var(--ln2);background:var(--tint);color:var(--ink);
  padding-inline:38px 12px;font-size:13.5px;outline:none}
.fpo-search input:focus{border-color:var(--br);box-shadow:0 0 0 3px color-mix(in srgb,var(--br) 25%,transparent)}
.fpo-search svg{position:absolute;inset-inline-start:12px;top:50%;transform:translateY(-50%);width:16px;height:16px;color:var(--mute)}
.fpo-seg{display:inline-flex;padding:3px;border-radius:12px;background:var(--tint);border:1px solid var(--ln)}
.fpo-seg button{height:32px;padding:0 12px;border-radius:9px;font-size:12.5px;font-weight:600;color:var(--mute);display:inline-flex;align-items:center;gap:6px;border:0;background:none;cursor:pointer}
.fpo-seg button[aria-pressed=true]{background:var(--fp-cta);color:#fff}.fpo-seg button[aria-pressed=true] .n{background:rgba(20,16,80,.28);color:#fff}
.fpo-seg button:focus-visible{outline:2px solid var(--br)}
.fpo-seg .n{font-size:11px;padding:0 6px;border-radius:99px;background:var(--tint2);color:var(--mute)}
.fpo-tools .fpo-seg{max-width:100%;overflow-x:auto;scrollbar-width:none}.fpo-tools .fpo-seg button{white-space:nowrap}
.fpo-pickb{position:relative;flex:0 1 190px;min-width:150px}
.fpo-pickb select{width:100%;height:40px;padding-inline:14px 36px;border-radius:12px;border:1px solid var(--ln2);background:var(--tint);color:var(--ink);font-size:13.5px;font-weight:600;appearance:none;cursor:pointer;outline:none;text-overflow:ellipsis}
.fpo-pickb[data-on=true] select{border-color:var(--br);background:var(--fp-br-soft);color:var(--fp-br-ink)}
.fpo-pickb select:focus-visible{border-color:var(--br);box-shadow:0 0 0 3px color-mix(in srgb,var(--br) 25%,transparent)}
.fpo-pickb option{background:var(--fp-s1);color:var(--fp-ink)}
.fpo-pickb svg{position:absolute;inset-inline-end:12px;top:50%;width:16px;height:16px;transform:translateY(-50%);color:var(--mute);pointer-events:none}
/* Branch floors. One that is off screen is not laid out or painted until it is scrolled to. */
.fpo-floor{padding:0;overflow:hidden;content-visibility:auto;contain-intrinsic-size:auto 470px}
.fpo-floor-h{display:flex;flex-wrap:wrap;align-items:center;gap:14px;padding:14px 18px;border-bottom:1px solid var(--ln)}
.fpo-floor[data-down=true] .fpo-srv span span{color:var(--bad)}
.fpo-floor-name{font-size:18px;font-weight:800}
.fpo-pill{display:inline-flex;align-items:center;gap:6px;height:24px;padding:0 10px;border-radius:99px;font-size:11.5px;font-weight:700;
  --c:var(--fp-ok-fill);background:var(--p1);color:var(--ok);border:1px solid var(--ln2)}
.fpo-pill::before{content:"";width:7px;height:7px;border-radius:99px;background:var(--c)}
.fpo-pill[data-s=bad]{--c:var(--fp-bad-fill);color:var(--bad)}
.fpo-pill[data-s=warn]{--c:var(--fp-warn-fill);color:var(--warn)}
.fpo-pill[data-s=off]{--c:var(--fp-idle);color:var(--mute)}
.fpo-srv{display:inline-flex;align-items:center;gap:8px;padding-block:4px;padding-inline:4px 12px;border-radius:14px;background:var(--tint);border:1px solid var(--ln)}
.fpo-srv b{font-size:12.5px}.fpo-srv span{font-size:11.5px;color:var(--mute)}
.fpo-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(250px,1fr));gap:14px;padding:16px}
/* A machine */
.fpo-tile{position:relative;display:flex;flex-direction:column;border-radius:20px;border:1px solid var(--ln);overflow:hidden;background:var(--p2);
  transition:transform .2s cubic-bezier(.2,.7,.3,1),border-color .2s,box-shadow .2s}
.fpo-tile:hover{transform:translateY(-3px);border-color:var(--fp-br-line);box-shadow:var(--lift)}
.fpo-tile[data-l=off]{opacity:.82}
.fpo-tile[data-hit=true]{box-shadow:0 0 0 2px var(--br)}
.fpo-stage{position:relative;height:158px;display:flex;align-items:flex-end;justify-content:center;padding-top:10px;margin-bottom:8px;background:var(--fp-stage-s)}
.fpo-stage::after{content:"";position:absolute;bottom:8px;left:18%;right:18%;height:18px;border-radius:50%;background:radial-gradient(closest-side,var(--drop),transparent)}
.fpo-stage img{position:relative;z-index:1;height:140px;width:auto;transition:transform .3s cubic-bezier(.2,.7,.3,1)}
.fpo-tile:hover .fpo-stage img{transform:translateY(-4px) rotate(-1deg)}
.fpo-tile-top{position:absolute;top:10px;inset-inline:10px;display:flex;justify-content:space-between;gap:6px;z-index:2}
.fpo-tag{display:inline-flex;align-items:center;height:22px;padding:0 8px;border-radius:99px;font-size:11px;font-weight:700;background:var(--p1);color:var(--mute);border:1px solid var(--ln2)}
.fpo-body{padding:4px 16px 14px;display:flex;flex-direction:column;gap:10px;flex:1}
.fpo-name{font-size:15px;font-weight:800;line-height:1.3}
.fpo-name a{color:inherit;text-decoration:none}
.fpo-name a::after{content:"";position:absolute;inset:0;z-index:1;border-radius:20px}
.fpo-name a:focus-visible::after{outline:2px solid var(--br);outline-offset:-2px}
.fpo-meta{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:11.5px;color:var(--mute);direction:ltr;text-align:start}
[dir=rtl] .fpo-meta{text-align:right}
.fpo-why{font-size:12px;color:var(--bad);line-height:1.45}
.fpo-meters{display:grid;gap:8px}
.fpo-m{display:grid;grid-template-columns:auto 1fr auto;align-items:center;gap:8px;font-size:11.5px;color:var(--mute)}
.fpo-m b{color:var(--ink);font-weight:700;font-size:12px}
.fpo-track{height:7px;border-radius:99px;background:var(--fp-track);overflow:hidden}
.fpo-fill{height:100%;border-radius:99px;background:var(--fp-fill)}
.fpo-fill[data-t=warn]{background:var(--fp-warn-fill)}.fpo-fill[data-t=bad]{background:var(--fp-bad-fill)}
.fpo-foot{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-top:auto;padding-top:10px;border-top:1px dashed var(--ln2);font-size:11.5px;color:var(--mute)}
.fpo-foot .fps-btn,.fpo-foot a,.fpo-foot button{position:relative;z-index:2}
.fpo-add{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:8px;min-height:260px;border-radius:20px;border:1.5px dashed var(--ln2);
  color:var(--mute);font-size:13px;font-weight:600;background:transparent;cursor:pointer;transition:border-color .15s,color .15s,background .15s}
.fpo-add:hover{border-color:var(--fp-br-line);color:var(--ink);background:var(--fp-br-soft)}
.fpo-add svg{width:22px;height:22px}
.fpo-empty{display:flex;flex-direction:column;align-items:center;gap:10px;padding:44px 16px;text-align:center;color:var(--mute)}
.fpo-cols{display:grid;gap:14px;grid-template-columns:minmax(0,1.1fr) minmax(0,1fr)}
@media (max-width:1000px){.fpo-cols{grid-template-columns:minmax(0,1fr)}}
/* One machine */
.fpo-crumbs{display:flex;flex-wrap:wrap;align-items:center;gap:8px;font-size:13px;color:var(--mute)}
.fpo-crumbs a{display:inline-flex;align-items:center;gap:6px;color:var(--mute);text-decoration:none;border-radius:8px;padding:2px 4px}
.fpo-crumbs a:hover{color:var(--ink)}.fpo-crumbs a:focus-visible{outline:2px solid var(--br)}
.fpo-crumbs .sep{opacity:.5}[dir=rtl] .fpo-crumbs .sep{transform:scaleX(-1)}
.fpo-crumbs b{color:var(--ink)}
.fpo-hero{display:grid;gap:14px;grid-template-columns:minmax(0,1fr) minmax(0,1.05fr)}
@media (max-width:1060px){.fpo-hero{grid-template-columns:minmax(0,1fr)}}
.fpo-show{position:relative;min-height:440px;overflow:hidden;background:var(--fp-stage)}
.fpo-show::before{content:"";position:absolute;left:8%;right:8%;bottom:56px;height:60px;border-radius:50%;
  background:radial-gradient(closest-side,var(--drop),transparent)}
.fpo-still{position:absolute;inset:0;width:100%;height:100%;object-fit:contain;transition:opacity .3s}.fpo-still[data-off=true]{opacity:0}
.fpo-show-top{position:absolute;top:14px;inset-inline:14px;display:flex;justify-content:space-between;gap:8px;z-index:2}
.fpo-show-foot{position:absolute;inset-inline:14px;bottom:14px;display:flex;align-items:center;gap:10px;padding-block:6px;padding-inline:6px 12px;border-radius:16px;
  background:color-mix(in srgb,var(--p1) 94%,transparent);border:1px solid var(--ln);font-size:12.5px;z-index:2}
.fpo-ident{padding:22px 22px 18px}
.fpo-places{display:flex;flex-wrap:wrap;gap:8px;margin-top:14px}
.fpo-gauges{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px;margin-top:18px}
.fpo-gauge{display:flex;flex-direction:column;align-items:center;gap:2px;padding:14px 8px 12px;border-radius:18px;background:var(--tint);border:1px solid var(--ln);text-align:center}
.fpo-gauge b{font-size:20px;font-weight:800;margin-top:6px}
.fpo-gauge b[data-t=warn]{color:var(--fp-warn-mark)}.fpo-gauge b[data-t=bad]{color:var(--fp-bad-mark)}
.fpo-gauge .k{font-size:12px;font-weight:600}.fpo-gauge .u{font-size:11px;color:var(--mute)}
.fpo-ring{position:relative;width:104px;height:104px}
.fpo-ring svg{position:absolute;inset:0;transform:rotate(-90deg)}[dir=rtl] .fpo-ring svg{transform:rotate(-90deg) scaleY(-1)}
.fpo-ring img{position:absolute;inset:0;margin:auto}
.fpo-reads{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px;margin-top:12px}
@media (max-width:560px){.fpo-reads,.fpo-gauges{grid-template-columns:minmax(0,1fr)}}
.fpo-read{display:flex;align-items:center;gap:10px;padding-block:8px;padding-inline:8px 10px;border-radius:16px;background:var(--tint);border:1px solid var(--ln);min-width:0}
.fpo-read .k{font-size:11.5px;color:var(--mute)}.fpo-read .v{font-size:13.5px;font-weight:700;line-height:1.3}
.fpo-read .n{font-size:11px;color:var(--dim)}
.fpo-read[data-t=warn] .v{color:var(--warn)}.fpo-read[data-t=bad] .v{color:var(--bad)}
.fpo-plate{display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));margin:0}
.fpo-plate>div{padding:12px 16px;border-inline-start:1px solid var(--ln);min-width:0}
.fpo-plate>div:first-child{border-inline-start:0}
.fpo-plate dt{font-size:11px;color:var(--mute)}.fpo-plate dd{font-size:13px;font-weight:600;margin:4px 0 0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.fpo-work{overflow:hidden}
/* Header actions: a dock of secondary actions, and one main action */
.fpo-dock{display:inline-flex;align-items:stretch;padding:4px;gap:2px;border-radius:16px;background:var(--p1);border:1px solid var(--ln);box-shadow:var(--lift)}
.fpo-act{position:relative;display:inline-flex;align-items:center;gap:9px;height:40px;padding-block:0;padding-inline:6px 14px;border-radius:12px;border:0;background:none;color:var(--ink);
  font-size:13px;font-weight:600;text-decoration:none;cursor:pointer;white-space:nowrap;transition:background .15s,color .15s}
.fpo-act+.fpo-act::before{content:"";position:absolute;inset-inline-start:-2px;top:10px;bottom:10px;width:1px;background:var(--ln)}
.fpo-act:hover{background:var(--tint2)}
.fpo-act:focus-visible{outline:2px solid var(--br);outline-offset:1px}
.fpo-act:disabled{opacity:.5;cursor:not-allowed}
.fpo-act .ic{display:grid;place-items:center;width:30px;height:30px;border-radius:9px;background:var(--fp-br-soft);color:var(--fp-br-ink);transition:transform .2s}
.fpo-act:hover .ic{transform:translateY(-1px) scale(1.06)}
.fpo-act .ic svg{width:16px;height:16px}
.fpo-act .badge{min-width:20px;height:20px;padding:0 6px;border-radius:99px;display:inline-grid;place-items:center;font-size:11px;font-weight:800;
  background:var(--fp-br-soft);color:var(--fp-br-ink)}
.fpo-cta{display:inline-flex;align-items:center;gap:9px;height:48px;padding-block:0;padding-inline:8px 18px;border-radius:16px;border:0;cursor:pointer;color:#fff;font-size:13.5px;font-weight:700;white-space:nowrap;text-decoration:none;
  background:var(--fp-cta);box-shadow:var(--fp-cta-glow);transition:transform .15s,filter .15s}
.fpo-cta:hover{transform:translateY(-1px);filter:brightness(1.1)}
.fpo-cta:active{transform:translateY(0)}
.fpo-cta:focus-visible{outline:2px solid var(--br);outline-offset:3px}
.fpo-cta:disabled{opacity:.6;cursor:not-allowed;transform:none}
.fpo-cta .ic{display:grid;place-items:center;width:32px;height:32px;border-radius:11px;background:rgba(255,255,255,.16)}
.fpo-cta .ic svg{width:17px;height:17px}
.fpo-actions{display:flex;flex-wrap:wrap;align-items:center;gap:10px;margin-inline-start:auto}
/* Leavers check */
.fpo-steps{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:0}
@media (max-width:900px){.fpo-steps{grid-template-columns:minmax(0,1fr)}}
.fpo-step{position:relative;display:flex;align-items:center;gap:14px;padding:14px 18px}
.fpo-step+.fpo-step{border-inline-start:1px solid var(--ln)}
.fpo-step .no{flex:none;width:26px;height:26px;border-radius:99px;display:grid;place-items:center;font-size:12px;font-weight:800;color:var(--mute);background:var(--tint2);border:1px solid var(--ln2)}
.fpo-step b{display:block;font-size:14px}.fpo-step span{display:block;font-size:12px;color:var(--mute);line-height:1.45;margin-top:2px}
.fpo-warnbar{display:flex;align-items:center;gap:12px;padding:10px 14px;border-radius:16px;font-size:13px;
  background:var(--fp-warn-soft);border:1px solid var(--fp-warn-line);color:var(--warn)}
.fpo .fps-console{border:0;background:transparent;box-shadow:none}
@media (prefers-reduced-motion:reduce){.fpo *,.fpo *::before,.fpo *::after{animation:none!important;transition:none!important}}
`;

// ── Pieces ──────────────────────────────────────────────────────────────────────────────────────

const ArrowBack = (): JSX.Element => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <path d="M15 18l-6-6 6-6" />
  </svg>
);
export { ArrowBack };

export type StatTone = 'ok' | 'warn' | 'bad' | 'plain';
export interface Stat {
  id: string;
  prop: PropKey;
  /** A picture to show instead of the object (the rendered fingerprint terminal). */
  src?: string | null;
  label: string;
  value: number;
  of?: number;
  hint?: string;
  tone: StatTone;
  pressed?: boolean;
  onPress?: () => void;
}

/** One instrument strip: an object, a number, what it counts. Pressable ones filter the floors. */
export const StatStrip = ({ art, items, locale }: { art: PropArt; items: Stat[]; locale: Locale }): JSX.Element => {
  const fmt = (n: number) => formatNumber(n, locale);
  return (
    <div className="fpo-panel fpo-strip">
      {items.map((s) => {
        const inner = (
          <>
            {s.src ? <img src={s.src} width={58} height={58} alt="" className="shrink-0 object-contain" /> : <PropImg art={art} name={s.prop} size={58} />}
            <span className="min-w-0">
              <span className="fpo-val fpo-num block" data-t={s.tone}>
                <CountUp value={s.value} format={fmt} />
                {s.of !== undefined && <small> / {fmt(s.of)}</small>}
              </span>
              <span className="fpo-lab block">{s.label}</span>
              {s.hint && <span className="fpo-hint block" title={s.hint}>{s.hint}</span>}
            </span>
          </>
        );
        return s.onPress ? (
          <button key={s.id} type="button" className="fpo-stat" aria-pressed={s.pressed === true} onClick={s.onPress}>
            {inner}
          </button>
        ) : (
          <div key={s.id} className="fpo-stat">
            {inner}
          </div>
        );
      })}
    </div>
  );
};

/** The problems as plain rows, worst first, each with the one action that fixes it. */
export const Tickets = ({
  issues,
  art,
  thumbs,
  canOperate,
  canManage,
  pressing,
  onSync,
  onClock,
  onLink,
  onBranch,
  here = false,
  t,
}: {
  issues: Attention[];
  art: PropArt;
  thumbs: Record<MachineLight, string>;
  canOperate: boolean;
  canManage: boolean;
  pressing: (k: string) => boolean;
  onSync: (m: ItFpMachineDto) => void;
  onClock: (m: ItFpMachineDto) => void;
  onLink: (s: ItFpServerDto) => void;
  /** Show the machines of a branch whose server went silent. */
  onBranch?: (s: ItFpServerDto) => void;
  /** On the machine's own page: no «open» link back to it. */
  here?: boolean;
  t: T;
}): JSX.Element => (
  <div className="fpo-tickets" role="list">
    {issues.map((a) => {
      const m = a.machine;
      const action =
        a.fix === 'clock' && m && canOperate ? (
          <FpsButton small icon={<HistoryIcon className="h-4 w-4" />} loading={pressing(`set_time:${m.key}`)} onClick={() => onClock(m)}>
            {t('it.fp.m.setClock')}
          </FpsButton>
        ) : a.fix === 'sync' && m && canOperate && m.serverOnline && m.role !== 'enroll' ? (
          <SyncButton m={m} small pressing={pressing(`sync:${m.key}`)} onSync={() => onSync(m)}>
            {t('it.fp.att.retry')}
          </SyncButton>
        ) : a.fix === 'link' && a.server && canManage ? (
          <FpsButton small icon={<LinkIcon className="h-4 w-4" />} onClick={() => onLink(a.server as ItFpServerDto)}>
            {t('it.fp.net.link')}
          </FpsButton>
        ) : a.fix === 'branch' && a.server && onBranch ? (
          <FpsButton small onClick={() => onBranch(a.server as ItFpServerDto)}>
            {t('it.fp.att.open')}
          </FpsButton>
        ) : m && !here ? (
          <Link to={fpMachinePath(m.key)} className={LINK_BUTTON}>
            {t('it.fp.att.open')}
          </Link>
        ) : null;
      return (
        <div key={a.key} role="listitem" className="fpo-ticket" data-tone={a.tone}>
          <span className="lamp" aria-hidden />
          {m ? (
            <img src={thumbs[stateLight(m)]} alt="" width={56} height={44} className="shrink-0 object-contain" style={{ width: 56, height: 44 }} />
          ) : (
            <span className="grid w-14 shrink-0 place-items-center">
              <PropImg art={art} name={a.server?.online === false ? 'serverDown' : 'server'} size={44} />
            </span>
          )}
          <div className="min-w-0 flex-1">
            <p className="t-what truncate">{a.what}</p>
            <p className="t-why">{a.detail}</p>
          </div>
          {action && <div className="shrink-0">{action}</div>}
        </div>
      );
    })}
  </div>
);

export type Show = 'all' | 'problems' | 'offline' | 'full';

/** Search, what to show, which branch, and floors or list — one bar, stuck to the top. */
export const FloorToolbar = ({
  q,
  onQ,
  show,
  onShow,
  counts,
  lanes,
  branch,
  onBranch,
  shown,
  total,
  right,
  t,
  locale,
}: {
  q: string;
  onQ: (v: string) => void;
  show: Show;
  onShow: (s: Show) => void;
  counts: Record<Show, number>;
  lanes: Lane[];
  branch: string;
  onBranch: (k: string) => void;
  shown: number;
  total: number;
  right?: ReactNode;
  t: T;
  locale: Locale;
}): JSX.Element => {
  const fmt = (n: number) => formatNumber(n, locale);
  const opts: { id: Show; label: string; tone?: 'bad' | 'warn' }[] = [
    { id: 'all', label: t('it.fp.o.show.all') },
    { id: 'problems', label: t('it.fp.o.show.problems'), tone: 'bad' },
    { id: 'offline', label: t('it.fp.o.show.offline'), tone: 'bad' },
    { id: 'full', label: t('it.fp.o.show.full'), tone: 'warn' },
  ];
  return (
    <div className="fpo-tools" role="search">
      <label className="fpo-search">
        <SearchIcon />
        <span className="sr-only">{t('it.fp.x.filter.search')}</span>
        <input type="search" value={q} placeholder={t('it.fp.x.filter.search')} onChange={(e) => onQ(e.target.value)} />
      </label>
      <div className="fpo-seg" role="group" aria-label={t('it.fp.x.filter.status')}>
        {opts.map((o) => (
          <button key={o.id} type="button" aria-pressed={show === o.id} data-t={counts[o.id] > 0 ? o.tone : undefined} onClick={() => onShow(o.id)}>
            {o.label}
            <span className="n fpo-num">{fmt(counts[o.id])}</span>
          </button>
        ))}
      </div>
      {lanes.length > 1 && (
        <label className="fpo-pickb" data-on={branch !== ''}>
          <span className="sr-only">{t('it.fp.x.filter.branch')}</span>
          <select value={branch} onChange={(e) => onBranch(e.target.value)}>
            <option value="">{t('it.fp.o.allBranches')}</option>
            {lanes.map((l) => (
              <option key={l.key} value={l.key}>
                {l.label}
              </option>
            ))}
          </select>
          <ChevronIcon />
        </label>
      )}
      <span className="sr-only" aria-live="polite">
        {t('it.fp.x.filter.shown', { shown: fmt(shown), total: fmt(total) })}
      </span>
      {right}
    </div>
  );
};

/** How full, as a tone: warn from 80 % (the page's «nearly full»), bad from 95 %. */
export const fillTone = (pct: number): 'ok' | 'warn' | 'bad' => (pct >= 95 ? 'bad' : pct >= 80 ? 'warn' : 'ok');

const Meter = ({ label, used, cap, locale }: { label: string; used: number; cap: number; locale: Locale }): JSX.Element => {
  const pct = cap > 0 ? Math.min(100, Math.round((used / cap) * 100)) : 0;
  return (
    <div className="fpo-m">
      <span>{label}</span>
      <span className="fpo-track" role="meter" aria-valuemin={0} aria-valuemax={cap} aria-valuenow={used} aria-label={label}>
        <span className="fpo-fill block" data-t={fillTone(pct)} style={{ width: `${String(Math.max(pct, 2))}%` }} />
      </span>
      <b className="fpo-num">{cap > 0 ? `${formatNumber(pct, locale)}%` : formatNumber(used, locale)}</b>
    </div>
  );
};

/** One machine, standing on its floor as the real terminal. */
export const DeviceTile = ({
  m,
  thumb,
  why,
  hit,
  now,
  canOperate,
  pressing,
  onSync,
  t,
  locale,
}: {
  m: ItFpMachineDto;
  thumb: string;
  why: string | null;
  hit: boolean;
  now: number;
  canOperate: boolean;
  pressing: boolean;
  onSync: () => void;
  t: T;
  locale: Locale;
}): JSX.Element => {
  const st = machineState(m);
  const light = stateLight(m);
  const c = m.capacity;
  const pct = memoryPct(m);
  const drift = m.clock !== null && Math.abs(m.clock.driftSeconds) >= CLOCK_WARN_SECONDS;
  const synced = m.lastSync?.at ? since(m.lastSync.at, now, t, locale) : null;
  const pill = !st.online
    ? { s: st.reason === 'off' ? 'off' : 'bad', text: t(st.reason === 'off' ? 'it.fp.state.off' : 'it.fp.state.offline') }
    : pct !== null && pct >= 80
      ? { s: 'warn', text: t('it.fp.o.nearlyFull') }
      : drift
        ? { s: 'warn', text: clockText(m.clock, t, locale) }
        : { s: 'ok', text: t('it.fp.state.online') };
  return (
    <article className="fpo-tile" data-l={light} data-hit={hit}>
      <div className="fpo-tile-top">
        <span className="fpo-pill" data-s={pill.s}>
          {pill.text}
        </span>
        {m.role === 'enroll' && <span className="fpo-tag">{t('it.fp.o.enrollDesk')}</span>}
      </div>
      <div className="fpo-stage">
        <img src={thumb} alt="" draggable={false} decoding="async" />
      </div>
      <div className="fpo-body">
        <div>
          <h3 className="fpo-name">
            <Link to={fpMachinePath(m.key)}>{m.name}</Link>
          </h3>
          <p className="fpo-meta">
            {m.ip}
            {m.model ? ` · ${m.model}` : ''}
          </p>
        </div>
        {/* A silent branch server is said once, on the branch; only a machine's own trouble is said here. */}
        {!st.online && m.serverOnline && why && <p className="fpo-why">{why}</p>}
        {c ? (
          <div className="fpo-meters">
            <Meter label={t('it.fp.o.fingers')} used={c.fingers} cap={c.fingersCap} locale={locale} />
            <Meter label={t('it.fp.o.people')} used={c.users} cap={c.usersCap} locale={locale} />
            <Meter label={t('it.fp.o.records')} used={c.records} cap={c.recordsCap} locale={locale} />
          </div>
        ) : (
          <p className="fpo-sub">
            {t('it.fp.o.peopleN', { n: formatNumber(m.people, locale) })} · {t('it.fp.x.noMemory')}
          </p>
        )}
        <div className="fpo-foot">
          <span>{synced ? t('it.fp.o.synced', { ago: synced }) : t('it.fp.o.neverSynced')}</span>
          {canOperate && st.online && m.role !== 'enroll' && (
            <SyncButton m={m} small pressing={pressing} onSync={onSync}>
              {t('it.fp.o.sync')}
            </SyncButton>
          )}
        </div>
      </div>
    </article>
  );
};

/** One branch: its building, its server, and its machines standing in a row. */
export const BranchFloor = ({
  lane,
  machines,
  art,
  thumbs,
  found,
  why,
  now,
  canOperate,
  canManage,
  pressing,
  onSync,
  onAdd,
  onSchedule,
  onLink,
  t,
  locale,
}: {
  lane: Lane;
  machines: ItFpMachineDto[];
  art: PropArt;
  thumbs: Record<MachineLight, string>;
  found: Set<string> | null;
  why: (m: ItFpMachineDto) => string | null;
  now: number;
  canOperate: boolean;
  canManage: boolean;
  pressing: (k: string) => boolean;
  onSync: (m: ItFpMachineDto) => void;
  onAdd: (serverId: string) => void;
  onSchedule: (s: ItFpServerDto) => void;
  onLink: (s: ItFpServerDto) => void;
  t: T;
  locale: Locale;
}): JSX.Element => {
  const up = lane.servers.some((s) => s.online);
  const live = lane.machines.filter((m) => machineState(m).online).length;
  const fmt = (n: number) => formatNumber(n, locale);
  const addTo = lane.servers.find((s) => s.online);
  return (
    <section className="fpo-panel fpo-floor" data-down={!up} aria-label={lane.label}>
      <header className="fpo-floor-h">
        <PropImg art={art} name={up ? 'building' : 'buildingDark'} size={64} />
        <div className="min-w-0">
          <h2 className="fpo-floor-name">{lane.label}</h2>
          <p className="fpo-sub fpo-num">
            {t('it.fp.flow.machines', { live: fmt(live), total: fmt(lane.machines.length) })}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 ms-auto">
          {lane.servers.map((s) => (
            <span key={s.serverId} className="fpo-srv">
              <PropImg art={art} name={s.online ? 'server' : 'serverDown'} size={34} />
              <span className="flex flex-col leading-tight">
                <b>{s.name}</b>
                <span>
                  {s.online
                    ? t('it.fp.net.reported', { ago: since(s.lastReportAt, now, t, locale) ?? '' })
                    : t('it.fp.net.silent', { ago: since(s.lastReportAt, now, t, locale) ?? '' })}
                </span>
              </span>
            </span>
          ))}
          {canManage &&
            lane.servers.map((s) => (
              <span key={`tools-${s.serverId}`} className="inline-flex gap-1.5">
                {s.online && s.schedule != null && (
                  <FpsButton small icon={<CalendarIcon className="h-4 w-4" />} onClick={() => onSchedule(s)}>
                    {scheduleText(s.schedule, t)}
                  </FpsButton>
                )}
                {(s.branch.id === null || s.branchSource === 'machines') && (
                  <FpsButton small icon={<LinkIcon className="h-4 w-4" />} onClick={() => onLink(s)}>
                    {t('it.fp.net.link')}
                  </FpsButton>
                )}
              </span>
            ))}
        </div>
      </header>
      <div className="fpo-grid">
        {machines.map((m) => (
          <DeviceTile
            key={m.key}
            m={m}
            thumb={thumbs[stateLight(m)]}
            why={why(m)}
            hit={found?.has(m.key) === true}
            now={now}
            canOperate={canOperate}
            pressing={pressing(`sync:${m.key}`)}
            onSync={() => onSync(m)}
            t={t}
            locale={locale}
          />
        ))}
        {canManage && addTo && (
          <button type="button" className={cn('fpo-add')} onClick={() => onAdd(addTo.serverId)}>
            <PlusIcon />
            {t('it.fp.addMachine.open')}
          </button>
        )}
      </div>
    </section>
  );
};

/** A ring gauge with the object it measures standing inside it. */
export const Gauge = ({
  art,
  prop,
  label,
  used,
  cap,
  locale,
}: {
  art: PropArt;
  prop: PropKey;
  label: string;
  used: number;
  cap: number;
  locale: Locale;
}): JSX.Element => {
  const pct = cap > 0 ? Math.min(100, Math.round((used / cap) * 100)) : 0;
  const r = 46;
  const len = 2 * Math.PI * r;
  const tn = fillTone(pct);
  const col = tn === 'bad' ? 'var(--fp-bad-fill)' : tn === 'warn' ? 'var(--fp-warn-fill)' : 'var(--br)';
  return (
    <div className="fpo-gauge" role="meter" aria-label={label} aria-valuemin={0} aria-valuemax={cap} aria-valuenow={used}>
      <div className="fpo-ring">
        <svg viewBox="0 0 104 104" aria-hidden>
          <circle cx="52" cy="52" r={r} fill="none" stroke="var(--fp-track)" strokeWidth="7" />
          <circle cx="52" cy="52" r={r} fill="none" stroke={col} strokeWidth="7" strokeLinecap="round" strokeDasharray={`${String((len * pct) / 100)} ${String(len)}`} />
        </svg>
        <PropImg art={art} name={prop} size={58} />
      </div>
      <b className="fpo-num" data-t={tn}>
        {formatNumber(pct, locale)}%
      </b>
      <span className="k">{label}</span>
      <span className="u fpo-num">
        {formatNumber(used, locale)} / {formatNumber(cap, locale)}
      </span>
    </div>
  );
};

/** One readout: its object, what it is, its value, and the button that acts on it. */
export const Read = ({
  art,
  prop,
  label,
  value,
  note,
  tone: tn,
  action,
}: {
  art: PropArt;
  prop: PropKey;
  label: string;
  value: ReactNode;
  note?: string | null;
  tone?: 'warn' | 'bad' | null;
  action?: ReactNode;
}): JSX.Element => (
  <div className="fpo-read" data-t={tn ?? undefined}>
    <PropImg art={art} name={prop} size={44} />
    <div className="min-w-0 flex-1">
      <div className="k">{label}</div>
      <div className="v truncate">{value}</div>
      {note && <div className="n truncate" title={note}>{note}</div>}
    </div>
    {action}
  </div>
);

/** One secondary action in the header dock: a tinted icon tile and a label. A link when it goes somewhere. */
export const DockAction = ({
  icon,
  label,
  badge,
  to,
  onClick,
  disabled,
}: {
  icon: ReactNode;
  label: string;
  badge?: string | null;
  to?: string;
  onClick?: () => void;
  disabled?: boolean;
}): JSX.Element => {
  const inner = (
    <>
      <span className="ic" aria-hidden>
        {icon}
      </span>
      {label}
      {badge ? <span className="badge fpo-num">{badge}</span> : null}
    </>
  );
  return to !== undefined ? (
    <Link to={to} className="fpo-act">
      {inner}
    </Link>
  ) : (
    <button type="button" className="fpo-act" onClick={onClick} disabled={disabled}>
      {inner}
    </button>
  );
};

/** The page's one main action. */
export const MainAction = ({ icon, label, onClick, disabled }: { icon: ReactNode; label: string; onClick: () => void; disabled?: boolean }): JSX.Element => (
  <button type="button" className="fpo-cta" onClick={onClick} disabled={disabled}>
    <span className="ic" aria-hidden>
      {icon}
    </span>
    {label}
  </button>
);
