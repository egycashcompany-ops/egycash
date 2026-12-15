// «الأرضية» — the fingerprint network drawn as the place it is: every branch a floor, every machine
// standing on it as the real terminal (rendered, with its own screen and state light), the branch
// building and its server beside the name, and the problems pulled to the front as tickets with the
// one action that fixes each.
//
// Everything that looks like an object IS one: the pictures come from `terminal3d/props.ts` and
// `terminal3d/thumbnails.ts`, rendered with the same light as the 3D terminal on the machine page.
import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { type ItFpMachineDto, type ItFpServerDto, type Locale } from '@ecms/contracts';
import type { useT } from '../../../platform/localization/useT';
import { formatNumber } from '../../../shared/lib/format';
import { CalendarIcon, HistoryIcon, LinkIcon, PlusIcon, SearchIcon } from '../../../shared/ui/icons';
import { cn } from '../../../shared/lib/cn';
import { CountUp, fpMachinePath, memoryPct, since, type Attention } from './fp-board';
import { FpsButton, LINK_BUTTON, SyncButton, type Lane } from './fp-signal';
import { PropImg, type PropArt, type PropKey } from './fp-props';
import { machineState, stateLight, type MachineLight } from './terminal3d/machine-light';
import { clockText, CLOCK_WARN_SECONDS, scheduleText } from './fp-schedule';

type T = ReturnType<typeof useT>;

// ── The look ────────────────────────────────────────────────────────────────────────────────────

export const FLOOR_CSS = `
.fpo{--bg:#f3f5fb;--p1:#ffffff;--p2:#f8f9fd;--p3:#ffffff;--ln:rgba(15,23,42,.08);--ln2:rgba(15,23,42,.15);
  --ink:#0f172a;--mute:#5b6478;--dim:#8a93a6;--ok:#059669;--warn:#b45309;--bad:#e11d48;--br:#6366f1;
  --glass:#ffffff;--glass0:#fdfdff;--tint:rgba(15,23,42,.025);--tint2:rgba(15,23,42,.06);--edge:rgba(255,255,255,.9);
  --lift:0 18px 36px -26px rgba(15,23,42,.28);--bar:rgba(255,255,255,.86);--drop:rgba(15,23,42,.18);--pool:rgba(15,23,42,.2);
  --on-ok:#047857;--on-warn:#92400e;--on-bad:#be123c;--on-info:#0369a1;--glow1:rgba(99,102,241,.10);--glow2:rgba(56,189,248,.06);
  --show:linear-gradient(180deg,#eef1fb,#dde3f3);--show-off:linear-gradient(180deg,#fbf0f2,#f0e1e6);--foot:rgba(255,255,255,.82);
  --s:var(--p1);--s2:var(--p2);--l:var(--ln);--i:var(--ink);--m:var(--mute);
  color:var(--ink);background:
   radial-gradient(1100px 520px at 85% -8%,var(--glow1),transparent 60%),
   radial-gradient(900px 600px at 0% 30%,var(--glow2),transparent 60%),var(--bg);
  border-radius:28px;padding:18px;position:relative;isolation:isolate;overflow:hidden}
.dark .fpo{--bg:#060a14;--p1:#0b1222;--p2:#0f1830;--p3:#15203b;--ln:rgba(148,163,184,.13);--ln2:rgba(148,163,184,.22);
  --ink:#e8edf7;--mute:#8d99b0;--dim:#5d6a82;--ok:#34d399;--warn:#fbbf24;--bad:#fb7185;--br:#818cf8;
  --glass:rgba(255,255,255,.035);--glass0:rgba(255,255,255,.01);--tint:rgba(255,255,255,.03);--tint2:rgba(255,255,255,.07);--edge:rgba(255,255,255,.05);
  --lift:0 20px 40px -24px rgba(0,0,0,.6);--bar:rgba(9,14,28,.82);--drop:rgba(0,0,0,.45);--pool:rgba(0,0,0,.55);
  --on-ok:#a7f3d0;--on-warn:#fde68a;--on-bad:#fecdd3;--on-info:#bae6fd;--glow1:rgba(99,102,241,.16);--glow2:rgba(56,189,248,.07);
  --show:linear-gradient(180deg,#0f1832,#070c18);--show-off:linear-gradient(180deg,#1a1220,#0a0b14);--foot:rgba(8,12,24,.7)}
.fpo::before{content:"";position:absolute;inset:0;z-index:-1;pointer-events:none;opacity:.5;
  background-image:linear-gradient(var(--ln) 1px,transparent 1px),linear-gradient(90deg,var(--ln) 1px,transparent 1px);
  background-size:44px 44px;mask-image:linear-gradient(to bottom,#000,transparent 70%)}
.fpo *{box-sizing:border-box}
.fpo-num{font-variant-numeric:tabular-nums;font-feature-settings:"tnum"}
.fpo-well{display:inline-block;border-radius:22%;background:radial-gradient(circle at 50% 40%,rgba(148,163,184,.14),transparent 70%);animation:fpo-pulse 1.4s ease-in-out infinite}
@keyframes fpo-pulse{50%{opacity:.45}}
.fpo-bar{display:flex;flex-wrap:wrap;align-items:center;gap:14px;padding:4px 4px 18px}
.fpo-back{display:inline-flex;align-items:center;gap:8px;height:40px;padding:0 14px 0 12px;border-radius:999px;border:1px solid var(--ln2);
  background:var(--tint);color:var(--ink);font-size:13px;font-weight:600;transition:background .15s,border-color .15s}
.fpo-back:hover{background:var(--tint2);border-color:rgba(165,180,252,.45)}
.fpo-back svg{width:16px;height:16px}
[dir=rtl] .fpo-back svg{transform:scaleX(-1)}
.fpo-h1{font-size:clamp(22px,2.4vw,30px);font-weight:800;letter-spacing:-.01em;line-height:1.15}
.fpo-live{display:inline-flex;align-items:center;gap:8px;font-size:13px;color:var(--mute)}
.fpo-dot{width:8px;height:8px;border-radius:99px;background:var(--ok);box-shadow:0 0 0 0 rgba(52,211,153,.6);animation:fpo-ping 2s infinite}
.fpo-dot[data-s=warn]{background:var(--warn);animation-name:fpo-pingw}.fpo-dot[data-s=bad]{background:var(--bad);animation-name:fpo-pingb}
@keyframes fpo-ping{70%{box-shadow:0 0 0 8px rgba(52,211,153,0)}}
@keyframes fpo-pingw{70%{box-shadow:0 0 0 8px rgba(251,191,36,0)}}
@keyframes fpo-pingb{70%{box-shadow:0 0 0 8px rgba(251,113,133,0)}}
.fpo-panel{background:linear-gradient(180deg,var(--glass),var(--glass0));border:1px solid var(--ln);border-radius:22px;
  box-shadow:0 1px 0 var(--edge) inset,var(--lift)}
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
button.fpo-stat[aria-pressed=true]{background:rgba(129,140,248,.12);box-shadow:inset 0 0 0 1px rgba(129,140,248,.45)}
button.fpo-stat:focus-visible{outline:2px solid var(--br);outline-offset:-2px}
.fpo-stat img{filter:drop-shadow(0 10px 14px var(--drop));transition:transform .25s cubic-bezier(.2,.7,.3,1)}
button.fpo-stat:hover img{transform:translateY(-3px) scale(1.04)}
.fpo-val{font-size:26px;font-weight:800;line-height:1}
.fpo-val small{font-size:14px;color:var(--dim);font-weight:600}
.fpo-val[data-t=ok]{color:var(--ok)}.fpo-val[data-t=warn]{color:var(--warn)}.fpo-val[data-t=bad]{color:var(--bad)}
.fpo-lab{font-size:12.5px;color:var(--ink);font-weight:600;margin-top:4px}
.fpo-hint{font-size:11.5px;color:var(--mute);margin-top:2px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
/* Tickets */
.fpo-tickets{display:flex;gap:12px;overflow-x:auto;padding:2px 2px 8px;scroll-snap-type:x mandatory}
.fpo-tickets::-webkit-scrollbar{height:8px}.fpo-tickets::-webkit-scrollbar-thumb{background:var(--ln2);border-radius:9px}
.fpo-ticket{scroll-snap-align:start;flex:0 0 300px;display:flex;gap:12px;align-items:center;padding:12px 14px 12px 10px;border-radius:18px;
  background:linear-gradient(135deg,rgba(251,191,36,.10),rgba(251,191,36,.02) 60%);border:1px solid rgba(251,191,36,.28)}
.fpo-ticket[data-tone=danger]{background:linear-gradient(135deg,rgba(251,113,133,.13),rgba(251,113,133,.02) 60%);border-color:rgba(251,113,133,.32)}
.fpo-ticket .t-what{font-weight:700;font-size:13.5px}
.fpo-ticket .t-why{font-size:12px;color:var(--mute);line-height:1.45;margin-top:2px}
.fpo-ok{display:flex;align-items:center;gap:14px;padding:10px 6px}
/* Toolbar */
.fpo-tools{display:flex;flex-wrap:wrap;align-items:center;gap:10px;padding:12px;position:sticky;top:8px;z-index:5;
  background:var(--bar);backdrop-filter:blur(14px);border:1px solid var(--ln);border-radius:18px}
.fpo-search{position:relative;flex:1 1 240px;max-width:360px}
.fpo-search input{width:100%;height:40px;border-radius:12px;border:1px solid var(--ln2);background:var(--tint);color:var(--ink);
  padding-inline:38px 12px;font-size:13.5px;outline:none}
.fpo-search input:focus{border-color:var(--br);box-shadow:0 0 0 3px rgba(129,140,248,.25)}
.fpo-search svg{position:absolute;inset-inline-start:12px;top:50%;transform:translateY(-50%);width:16px;height:16px;color:var(--mute)}
.fpo-seg{display:inline-flex;padding:3px;border-radius:12px;background:var(--tint);border:1px solid var(--ln)}
.fpo-seg button{height:32px;padding:0 12px;border-radius:9px;font-size:12.5px;font-weight:600;color:var(--mute);display:inline-flex;align-items:center;gap:6px;border:0;background:none;cursor:pointer}
.fpo-seg button[aria-pressed=true]{background:var(--p3);color:var(--ink);box-shadow:0 1px 0 var(--edge) inset,0 4px 10px -4px var(--pool)}
.fpo-seg button:focus-visible{outline:2px solid var(--br)}
.fpo-seg .n{font-size:11px;padding:0 6px;border-radius:99px;background:var(--tint2);color:var(--mute)}
.fpo-seg button[data-t=bad] .n{background:rgba(251,113,133,.16);color:var(--on-bad)}
.fpo-seg button[data-t=warn] .n{background:rgba(251,191,36,.16);color:var(--on-warn)}
.fpo-branches{display:flex;flex-wrap:wrap;gap:6px}
.fpo-chip{display:inline-flex;align-items:center;gap:6px;height:34px;padding:0 12px 0 6px;border-radius:99px;border:1px solid var(--ln);
  background:var(--tint);color:var(--mute);font-size:12.5px;font-weight:600;cursor:pointer}
.fpo-chip img,.fpo-chip .fpo-well{width:26px;height:26px}
.fpo-chip[aria-pressed=true]{color:var(--ink);border-color:rgba(129,140,248,.6);background:rgba(129,140,248,.12)}
.fpo-chip:focus-visible{outline:2px solid var(--br)}
.fpo-count{font-size:12px;color:var(--mute);margin-inline-start:auto}
/* Branch floors */
.fpo-floor{padding:0;overflow:hidden}
.fpo-floor-h{display:flex;flex-wrap:wrap;align-items:center;gap:14px;padding:14px 18px;border-bottom:1px solid var(--ln);
  background:linear-gradient(90deg,rgba(129,140,248,.08),transparent 55%)}
[dir=rtl] .fpo-floor-h{background:linear-gradient(270deg,rgba(129,140,248,.08),transparent 55%)}
.fpo-floor[data-down=true] .fpo-floor-h{background:linear-gradient(90deg,rgba(251,113,133,.09),transparent 55%)}
.fpo-floor-name{font-size:18px;font-weight:800}
.fpo-pill{display:inline-flex;align-items:center;gap:6px;height:24px;padding:0 10px;border-radius:99px;font-size:11.5px;font-weight:700;
  background:rgba(52,211,153,.12);color:var(--on-ok);border:1px solid rgba(52,211,153,.3)}
.fpo-pill[data-s=bad]{background:rgba(251,113,133,.12);color:var(--on-bad);border-color:rgba(251,113,133,.32)}
.fpo-pill[data-s=warn]{background:rgba(251,191,36,.12);color:var(--on-warn);border-color:rgba(251,191,36,.3)}
.fpo-pill[data-s=off]{background:rgba(148,163,184,.1);color:var(--mute);border-color:var(--ln2)}
.fpo-srv{display:inline-flex;align-items:center;gap:8px;padding:4px 12px 4px 4px;border-radius:14px;background:var(--tint);border:1px solid var(--ln)}
.fpo-srv b{font-size:12.5px}.fpo-srv span{font-size:11.5px;color:var(--mute)}
.fpo-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(250px,1fr));gap:14px;padding:16px}
/* A machine */
.fpo-tile{position:relative;display:flex;flex-direction:column;border-radius:20px;border:1px solid var(--ln);overflow:hidden;
  background:radial-gradient(120% 70% at 50% 0%,rgba(129,140,248,.10),transparent 60%),linear-gradient(180deg,var(--p2),var(--p1));
  transition:transform .2s cubic-bezier(.2,.7,.3,1),border-color .2s,box-shadow .2s}
.fpo-tile:hover{transform:translateY(-3px);border-color:rgba(129,140,248,.45);box-shadow:var(--lift)}
.fpo-tile[data-l=offline]{background:radial-gradient(120% 70% at 50% 0%,rgba(251,113,133,.10),transparent 60%),linear-gradient(180deg,var(--p2),var(--p1))}
.fpo-tile[data-l=off]{opacity:.82}
.fpo-tile[data-hit=true]{box-shadow:0 0 0 2px var(--br),0 0 28px rgba(129,140,248,.35)}
.fpo-stage{position:relative;height:150px;display:flex;align-items:flex-end;justify-content:center;padding-top:10px}
.fpo-stage::after{content:"";position:absolute;bottom:8px;left:18%;right:18%;height:18px;border-radius:50%;background:radial-gradient(closest-side,var(--pool),transparent)}
.fpo-stage img{position:relative;z-index:1;height:140px;width:auto;transition:transform .3s cubic-bezier(.2,.7,.3,1)}
.fpo-tile:hover .fpo-stage img{transform:translateY(-4px) rotate(-1deg)}
.fpo-tile-top{position:absolute;top:10px;inset-inline:10px;display:flex;justify-content:space-between;gap:6px;z-index:2}
.fpo-tag{display:inline-flex;align-items:center;height:22px;padding:0 8px;border-radius:99px;font-size:11px;font-weight:700;background:rgba(56,189,248,.14);color:var(--on-info);border:1px solid rgba(56,189,248,.3)}
.fpo-body{padding:4px 16px 14px;display:flex;flex-direction:column;gap:10px;flex:1}
.fpo-name{font-size:15px;font-weight:800;line-height:1.3}
.fpo-name a{color:inherit;text-decoration:none}
.fpo-name a::after{content:"";position:absolute;inset:0;z-index:1;border-radius:20px}
.fpo-name a:focus-visible::after{outline:2px solid var(--br);outline-offset:-2px}
.fpo-meta{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:11.5px;color:var(--mute);direction:ltr;text-align:start}
[dir=rtl] .fpo-meta{text-align:right}
.fpo-why{font-size:12px;color:var(--on-bad);line-height:1.45}
.fpo-meters{display:grid;gap:8px}
.fpo-m{display:grid;grid-template-columns:auto 1fr auto;align-items:center;gap:8px;font-size:11.5px;color:var(--mute)}
.fpo-m b{color:var(--ink);font-weight:700;font-size:12px}
.fpo-track{height:6px;border-radius:99px;background:var(--tint2);overflow:hidden}
.fpo-fill{height:100%;border-radius:99px;background:linear-gradient(90deg,#6366f1,#818cf8)}
.fpo-fill[data-t=warn]{background:linear-gradient(90deg,#f59e0b,#fbbf24)}.fpo-fill[data-t=bad]{background:linear-gradient(90deg,#e11d48,#fb7185)}
.fpo-foot{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-top:auto;padding-top:10px;border-top:1px dashed var(--ln2);font-size:11.5px;color:var(--mute)}
.fpo-foot .fps-btn,.fpo-foot a,.fpo-foot button{position:relative;z-index:2}
.fpo-add{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:8px;min-height:260px;border-radius:20px;border:1.5px dashed var(--ln2);
  color:var(--mute);font-size:13px;font-weight:600;background:transparent;cursor:pointer;transition:border-color .15s,color .15s,background .15s}
.fpo-add:hover{border-color:rgba(165,180,252,.6);color:var(--ink);background:rgba(129,140,248,.06)}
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
.fpo-show{position:relative;min-height:440px;overflow:hidden;
  background:radial-gradient(55% 45% at 50% 62%,rgba(129,140,248,.25),transparent 70%),radial-gradient(80% 40% at 50% 100%,rgba(56,189,248,.10),transparent 70%),var(--show)}
.fpo-show[data-l=offline]{background:radial-gradient(55% 45% at 50% 62%,rgba(251,113,133,.2),transparent 70%),var(--show-off)}
.fpo-show::before{content:"";position:absolute;left:8%;right:8%;bottom:56px;height:60px;border-radius:50%;
  background:radial-gradient(closest-side,rgba(129,140,248,.25),transparent);filter:blur(4px)}
.fpo-show-top{position:absolute;top:14px;inset-inline:14px;display:flex;justify-content:space-between;gap:8px;z-index:2}
.fpo-show-foot{position:absolute;inset-inline:14px;bottom:14px;display:flex;align-items:center;gap:10px;padding:6px 12px 6px 6px;border-radius:16px;
  background:var(--foot);backdrop-filter:blur(10px);border:1px solid var(--ln);font-size:12.5px;z-index:2}
.fpo-ident{padding:22px 22px 18px}
.fpo-places{display:flex;flex-wrap:wrap;gap:8px;margin-top:14px}
.fpo-gauges{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px;margin-top:18px}
.fpo-gauge{display:flex;flex-direction:column;align-items:center;gap:2px;padding:14px 8px 12px;border-radius:18px;background:var(--tint);border:1px solid var(--ln);text-align:center}
.fpo-gauge b{font-size:20px;font-weight:800;margin-top:6px}
.fpo-gauge b[data-t=warn]{color:var(--warn)}.fpo-gauge b[data-t=bad]{color:var(--bad)}
.fpo-gauge .k{font-size:12px;font-weight:600}.fpo-gauge .u{font-size:11px;color:var(--mute)}
.fpo-ring{position:relative;width:104px;height:104px}
.fpo-ring svg{position:absolute;inset:0;transform:rotate(-90deg)}[dir=rtl] .fpo-ring svg{transform:rotate(-90deg) scaleY(-1)}
.fpo-ring img,.fpo-ring .fpo-well{position:absolute;inset:0;margin:auto}
.fpo-reads{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px;margin-top:12px}
@media (max-width:560px){.fpo-reads,.fpo-gauges{grid-template-columns:minmax(0,1fr)}}
.fpo-read{display:flex;align-items:center;gap:10px;padding:8px 10px 8px 8px;border-radius:16px;background:var(--tint);border:1px solid var(--ln);min-width:0}
.fpo-read .k{font-size:11.5px;color:var(--mute)}.fpo-read .v{font-size:13.5px;font-weight:700;line-height:1.3}
.fpo-read .n{font-size:11px;color:var(--dim)}
.fpo-read[data-t=warn] .v{color:var(--warn)}.fpo-read[data-t=bad] .v{color:var(--bad)}
.fpo-plate{display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));margin:0}
.fpo-plate>div{padding:12px 16px;border-inline-start:1px solid var(--ln);min-width:0}
.fpo-plate>div:first-child{border-inline-start:0}
.fpo-plate dt{font-size:11px;color:var(--mute)}.fpo-plate dd{font-size:13px;font-weight:600;margin:4px 0 0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.fpo-work{overflow:hidden}
/* Header actions: a dock of secondary actions, and one main action */
.fpo-dock{display:inline-flex;align-items:stretch;padding:4px;gap:2px;border-radius:16px;background:var(--glass);border:1px solid var(--ln);box-shadow:0 1px 0 var(--edge) inset,var(--lift)}
.fpo-act{position:relative;display:inline-flex;align-items:center;gap:9px;height:40px;padding:0 14px 0 6px;border-radius:12px;border:0;background:none;color:var(--ink);
  font-size:13px;font-weight:600;text-decoration:none;cursor:pointer;white-space:nowrap;transition:background .15s,color .15s}
.fpo-act+.fpo-act::before{content:"";position:absolute;inset-inline-start:-2px;top:10px;bottom:10px;width:1px;background:var(--ln)}
.fpo-act:hover{background:var(--tint2)}
.fpo-act:focus-visible{outline:2px solid var(--br);outline-offset:1px}
.fpo-act:disabled{opacity:.5;cursor:not-allowed}
.fpo-act .ic{display:grid;place-items:center;width:30px;height:30px;border-radius:9px;background:var(--tint2);color:var(--br);transition:transform .2s}
.fpo-act:hover .ic{transform:translateY(-1px) scale(1.06)}
.fpo-act .ic svg{width:16px;height:16px}
.fpo-act .badge{min-width:20px;height:20px;padding:0 6px;border-radius:99px;display:inline-grid;place-items:center;font-size:11px;font-weight:800;
  background:rgba(251,191,36,.18);color:var(--on-warn)}
.fpo-cta{display:inline-flex;align-items:center;gap:9px;height:48px;padding:0 18px 0 8px;border-radius:16px;border:0;cursor:pointer;color:#fff;font-size:13.5px;font-weight:700;white-space:nowrap;text-decoration:none;
  background:linear-gradient(135deg,#6d72ff 0%,#5046e5 55%,#7c3aed 100%);
  box-shadow:0 1px 0 rgba(255,255,255,.35) inset,0 -2px 0 rgba(0,0,0,.18) inset,0 12px 28px -10px rgba(99,102,241,.75);transition:transform .15s,box-shadow .15s,filter .15s}
.fpo-cta:hover{transform:translateY(-1px);filter:brightness(1.06);box-shadow:0 1px 0 rgba(255,255,255,.35) inset,0 -2px 0 rgba(0,0,0,.18) inset,0 16px 32px -10px rgba(99,102,241,.9)}
.fpo-cta:active{transform:translateY(0)}
.fpo-cta:focus-visible{outline:2px solid var(--br);outline-offset:3px}
.fpo-cta:disabled{opacity:.6;cursor:not-allowed;transform:none}
.fpo-cta .ic{display:grid;place-items:center;width:32px;height:32px;border-radius:11px;background:rgba(255,255,255,.18);box-shadow:0 1px 0 rgba(255,255,255,.25) inset}
.fpo-cta .ic svg{width:17px;height:17px}
.fpo-actions{display:flex;flex-wrap:wrap;align-items:center;gap:10px;margin-inline-start:auto}
/* Leavers check */
.fpo-steps{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:0}
@media (max-width:900px){.fpo-steps{grid-template-columns:minmax(0,1fr)}}
.fpo-step{position:relative;display:flex;align-items:center;gap:14px;padding:14px 18px}
.fpo-step+.fpo-step{border-inline-start:1px solid var(--ln)}
.fpo-step .no{flex:none;width:26px;height:26px;border-radius:99px;display:grid;place-items:center;font-size:12px;font-weight:800;color:#fff;background:linear-gradient(135deg,#6d72ff,#5046e5)}
.fpo-step b{display:block;font-size:14px}.fpo-step span{display:block;font-size:12px;color:var(--mute);line-height:1.45;margin-top:2px}
.fpo-warnbar{display:flex;align-items:center;gap:12px;padding:10px 14px;border-radius:16px;font-size:13px;
  background:linear-gradient(135deg,rgba(251,191,36,.14),rgba(251,191,36,.03) 70%);border:1px solid rgba(251,191,36,.32);color:var(--on-warn)}
.fpo-mrow{display:grid;grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:10px;padding:0 16px 16px}
.fpo-mcard{display:flex;align-items:center;gap:10px;padding:8px 10px 8px 6px;border-radius:16px;border:1px solid var(--ln);background:var(--tint);min-width:0}
.fpo-mcard[data-stale=true]{border-color:rgba(251,191,36,.4);background:linear-gradient(135deg,rgba(251,191,36,.10),transparent 70%)}
.fpo-mcard img{width:46px;height:46px;object-fit:contain;flex:none}
.fpo-mcard b{display:block;font-size:13px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.fpo-mcard .s{display:block;font-size:11.5px;color:var(--mute)}
.fpo-mcard .w{display:block;font-size:11.5px;color:var(--on-warn)}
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
export const StatStrip = ({ art, items, locale }: { art: PropArt | null; items: Stat[]; locale: Locale }): JSX.Element => {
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

/** The problems as tickets, worst first, each with the one action that fixes it. */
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
  here = false,
  t,
}: {
  issues: Attention[];
  art: PropArt | null;
  thumbs: Record<MachineLight, string> | null;
  canOperate: boolean;
  canManage: boolean;
  pressing: (k: string) => boolean;
  onSync: (m: ItFpMachineDto) => void;
  onClock: (m: ItFpMachineDto) => void;
  onLink: (s: ItFpServerDto) => void;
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
        ) : m && !here ? (
          <Link to={fpMachinePath(m.key)} className={LINK_BUTTON}>
            {t('it.fp.att.open')}
          </Link>
        ) : null;
      return (
        <div key={a.key} role="listitem" className="fpo-ticket" data-tone={a.tone}>
          <span className="relative shrink-0">
            {m && thumbs ? (
              <img src={thumbs[stateLight(m)]} alt="" width={84} height={60} style={{ width: 84, height: 60, objectFit: 'contain' }} />
            ) : (
              <PropImg art={art} name={a.server?.online === false ? 'serverDown' : 'server'} size={60} />
            )}
            <PropImg art={art} name="beacon" size={30} style={{ position: 'absolute', bottom: -4, insetInlineEnd: -6 }} />
          </span>
          <div className="min-w-0 flex-1">
            <p className="t-what truncate">{a.what}</p>
            <p className="t-why">{a.detail}</p>
            {action && <div className="mt-2">{action}</div>}
          </div>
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
  art,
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
  art: PropArt | null;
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
        <div className="fpo-branches" role="group" aria-label={t('it.fp.x.filter.branch')}>
          <button type="button" className="fpo-chip" style={{ paddingInlineStart: 12 }} aria-pressed={branch === ''} onClick={() => onBranch('')}>
            {t('it.fp.o.allBranches')}
          </button>
          {lanes.map((l) => {
            const up = l.servers.some((s) => s.online);
            return (
              <button key={l.key} type="button" className="fpo-chip" aria-pressed={branch === l.key} onClick={() => onBranch(branch === l.key ? '' : l.key)}>
                <PropImg art={art} name={up ? 'building' : 'buildingDark'} size={26} />
                {l.label}
              </button>
            );
          })}
        </div>
      )}
      <span className="fpo-count fpo-num" aria-live="polite">
        {t('it.fp.x.filter.shown', { shown: fmt(shown), total: fmt(total) })}
      </span>
      {right}
    </div>
  );
};

const tone = (pct: number): 'ok' | 'warn' | 'bad' => (pct >= 95 ? 'bad' : pct >= 80 ? 'warn' : 'ok');

const Meter = ({ label, used, cap, locale }: { label: string; used: number; cap: number; locale: Locale }): JSX.Element => {
  const pct = cap > 0 ? Math.min(100, Math.round((used / cap) * 100)) : 0;
  return (
    <div className="fpo-m">
      <span>{label}</span>
      <span className="fpo-track" role="meter" aria-valuemin={0} aria-valuemax={cap} aria-valuenow={used} aria-label={label}>
        <span className="fpo-fill block" data-t={tone(pct)} style={{ width: `${String(Math.max(pct, 2))}%` }} />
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
  thumb: string | null;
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
        {thumb ? <img src={thumb} alt="" draggable={false} /> : <span className="fpo-well" style={{ width: 170, height: 120 }} />}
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
        {!st.online && why && <p className="fpo-why">{why}</p>}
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
  art: PropArt | null;
  thumbs: Record<MachineLight, string> | null;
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
            thumb={thumbs ? thumbs[stateLight(m)] : null}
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
  art: PropArt | null;
  prop: PropKey;
  label: string;
  used: number;
  cap: number;
  locale: Locale;
}): JSX.Element => {
  const pct = cap > 0 ? Math.min(100, Math.round((used / cap) * 100)) : 0;
  const r = 46;
  const len = 2 * Math.PI * r;
  const tn = tone(pct);
  const col = tn === 'bad' ? '#fb7185' : tn === 'warn' ? '#fbbf24' : '#818cf8';
  return (
    <div className="fpo-gauge" role="meter" aria-label={label} aria-valuemin={0} aria-valuemax={cap} aria-valuenow={used}>
      <div className="fpo-ring">
        <svg viewBox="0 0 104 104" aria-hidden>
          <circle cx="52" cy="52" r={r} fill="none" stroke="var(--tint2)" strokeWidth="7" />
          <circle cx="52" cy="52" r={r} fill="none" stroke={col} strokeWidth="7" strokeLinecap="round" strokeDasharray={`${String((len * pct) / 100)} ${String(len)}`} style={{ filter: `drop-shadow(0 0 6px ${col})` }} />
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
  art: PropArt | null;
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
