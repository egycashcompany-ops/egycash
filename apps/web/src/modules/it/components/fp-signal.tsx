// IT › Fingerprint machines — «Signal», these pages' own layout (2026-11-30: «all of the components
// connected, not separate … make something unique»), in ECMS's own colours (same night: «make the
// components fit with the page style, not a different style from the page's background»).
//
// One panel instead of separate cards: every part shares its edges with the next (a 1px grid gap over
// the hairline colour). The network is drawn as what it is — ECMS at the top, one line down to every
// branch, and each branch holding all of its machines in a grid that wraps (never a strip to scroll
// sideways: «I need to see all … not slide left or right»). A line's colour is that link's state; a
// branch's light blinks once each time its server reports.
//
// A machine opens with one click, as before; its sync and its settings are one click away on the tile.
// Colours are ECMS's slate + brand, light and dark; colour on the map only ever means state.
import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import {
  type ItFpCommandDto,
  type ItFpMachineDto,
  type ItFpPersonHitDto,
  type ItFpServerDto,
  type ItFpSyncRequestDto,
  type ItFpTransferDto,
  type Locale,
} from '@ecms/contracts';
import { Button } from '../../../shared/ui/Button';
import { cn } from '../../../shared/lib/cn';
import { formatDateTime, formatNumber } from '../../../shared/lib/format';
import {
  MARK_BAND_PATH,
  MARK_HEIGHT,
  MARK_RIBBON_PATH,
  MARK_WIDTH,
} from '../../../shared/ui/brand-mark-paths';
import {
  AlertIcon,
  CalendarIcon,
  CheckIcon,
  CloseIcon,
  CogIcon,
  HistoryIcon,
  LinkIcon,
  PlusIcon,
  SearchIcon,
  UsersIcon,
} from '../../../shared/ui/icons';
import { useMachineSync, usePeopleSearch } from '../api/fingerprint-fleet-api';
import { syncLine, syncOpen, syncShown, syncStage } from '../lib/fp-sync';
import { commandNote } from '../lib/fp-delete-finger';
import { machineState, type MachineLight } from './terminal3d/machine-light';
import { SyncIcon, panelId, tabId } from './fp-ui';
import { scheduleText } from './fp-schedule';
import {
  CountUp,
  fpMachinePath,
  serverUtc,
  since,
  usePrefersReducedMotion,
  type Attention,
} from './fp-board';
import { FP_PALETTE } from './fp-palette';
// The fonts ECMS's own Fleet screens use, served with the app (no outside request): Cairo draws the
// Arabic, Azeret Mono the figures (a plain zero, Arabic-Indic digits through Cairo).
import '@fontsource/cairo/400.css';
import '@fontsource/cairo/500.css';
import '@fontsource/cairo/600.css';
import '@fontsource/cairo/700.css';
import '@fontsource/azeret-mono/400.css';
import '@fontsource/azeret-mono/500.css';
import '@fontsource/azeret-mono/600.css';

type T = (key: string, params?: Record<string, string | number>) => string;

// ── The look ─────────────────────────────────────────────────────────────────────────────────────

const CSS = `
/* Short names for the shared set (fp-palette.ts). */
.fps{--s:var(--fp-s1);--s2:var(--fp-s2);--i:var(--fp-ink);--i2:var(--fp-mute);--i3:var(--fp-dim);--l:var(--fp-line);--l2:var(--fp-tint2);--ok:var(--fp-ok);--wa:var(--fp-warn);--bad:var(--fp-bad);--idle:var(--fp-idle);--bus:var(--fp-line2);--hub:#0f172a;--mono:"Azeret Mono",Cairo,ui-monospace,"Cascadia Mono",Menlo,Consolas,monospace;color:var(--i)}
/* Arabic: Cairo for the words; figures keep Azeret Mono (its Arabic-Indic digits come from Cairo);
   the small print one step larger, labels without the Latin small caps, lines with room for the script. */
[dir=rtl] .fps{font-family:Cairo,"Noto Sans Arabic",system-ui,sans-serif}
[dir=rtl] .fps .fps-label{font-size:12.5px;font-weight:700;letter-spacing:0;text-transform:none}
[dir=rtl] .fps [class*="text-[11"],[dir=rtl] .fps [class*="text-[12px]"],[dir=rtl] .fps [class*="text-[12.5px]"]{font-size:13px}
[dir=rtl] .fps [class*="text-[13px]"],[dir=rtl] .fps [class*="text-[13.5px]"]{font-size:14px}
[dir=rtl] .fps p,[dir=rtl] .fps h1,[dir=rtl] .fps h2,[dir=rtl] .fps h3{line-height:1.6}
[dir=rtl] .fps .fps-big{letter-spacing:0;font-weight:700}
[dir=rtl] .fps .fps-big,[dir=rtl] .fps .fps-headline,[dir=rtl] .fps .fps-title{line-height:1.35}
.dark .fps{--hub:#1e293b}
.fps-console{display:grid;gap:1px;background:var(--l);border:1px solid var(--l);border-radius:.5rem;overflow:hidden}
.fps-console>*{background:var(--s);min-width:0}
.fps-label{font-size:11px;font-weight:600;line-height:1.35;letter-spacing:.06em;text-transform:uppercase;color:var(--i3)}
[dir=rtl] .fps-label{font-size:12px;letter-spacing:0}
.fps-mono{font-family:var(--mono);font-variant-numeric:tabular-nums}
.fps-dim{color:var(--i2)}.fps-faint{color:var(--i3)}.fps-ok{color:var(--ok)}.fps-wa{color:var(--wa)}.fps-bad{color:var(--bad)}
.fps-title{font-size:1.5rem;font-weight:700;letter-spacing:-.015em;line-height:1.2}
@media (min-width:640px){.fps-title{font-size:1.75rem}}
[dir=rtl] .fps-title{letter-spacing:0}
.fps-big{font:600 1.6rem/1 var(--mono);font-variant-numeric:tabular-nums;letter-spacing:-.03em}
.fps button:focus-visible,.fps a:focus-visible,.fps input:focus-visible,.fps select:focus-visible,.fps [tabindex]:focus-visible{outline:2px solid var(--fp-br);outline-offset:2px}
.fps-led{position:relative;display:inline-block;width:8px;height:8px;border-radius:50%;background:var(--fp-ok-mark);color:var(--fp-ok-mark);flex:none}
.fps-led[data-s=busy]{background:var(--fp-warn-mark);color:var(--fp-warn-mark)}.fps-led[data-s=idle]{background:var(--idle);color:var(--idle)}.fps-led[data-s=down]{background:var(--fp-bad-mark);color:var(--fp-bad-mark)}
.fps-led-ping::after,.fps-led-once::after{content:"";position:absolute;inset:-5px;border-radius:50%;border:1.5px solid currentColor;opacity:0}
.fps-led-ping::after{animation:fps-ping 2.4s cubic-bezier(.2,.6,.3,1) infinite}
.fps-led-once::after{animation:fps-ping 1.6s cubic-bezier(.2,.6,.3,1) 1}
@keyframes fps-ping{0%{transform:scale(.45);opacity:.9}75%,100%{transform:scale(1.6);opacity:0}}
.fpb-ekg{position:relative;display:inline-block;overflow:hidden;direction:ltr}
.fpb-ekg svg{display:block;width:100%;height:100%}
.fpb-ekg-win{position:absolute;inset:0 auto 0 0;width:36%;overflow:hidden;animation:fpb-win 2.4s linear infinite}
.fpb-ekg-win svg{width:277.78%;animation:fpb-still 2.4s linear infinite}
@keyframes fpb-win{from{transform:translateX(-100%)}to{transform:translateX(277.78%)}}
@keyframes fpb-still{from{transform:translateX(36%)}to{transform:translateX(-100%)}}
.fpb-paused .fpb-ekg-win,.fpb-paused .fpb-ekg-win svg{animation-play-state:paused}
.fps-skel{border-radius:.5rem;background:var(--l);animation:fps-shim 1.4s ease-in-out infinite}
@keyframes fps-shim{50%{opacity:.45}}
.fps-ib{display:grid;place-items:center;width:1.9rem;height:1.9rem;border-radius:.5rem;color:var(--i2);transition:background-color .15s,color .15s}
.fps-ib:hover:not(:disabled){background:var(--l2);color:var(--fp-br-ink)}
.fps-ib:disabled{opacity:.4;cursor:not-allowed}
.fps-ib svg{width:16px;height:16px}
.fps-spin{width:14px;height:14px;border-radius:50%;border:2px solid currentColor;border-inline-end-color:transparent;animation:fps-spin .7s linear infinite}
@keyframes fps-spin{to{transform:rotate(360deg)}}

/* rail */
.fps-rail{display:flex;flex-wrap:wrap;align-items:flex-end;gap:1rem 1.25rem;padding:1.25rem 1.25rem 1rem}
.fps-crumb{font-size:12px;font-weight:500;color:var(--i3)}
.fps-crumb a:hover{color:var(--i);text-decoration:underline}
.fps-find{position:relative;flex:1 1 17rem;max-width:28rem}
.fps-input{width:100%;height:2.5rem;border-radius:.5rem;border:1px solid var(--fp-line2);background:var(--s);padding-inline:2.4rem 2.6rem;font-size:14px;color:var(--i);box-shadow:0 1px 2px rgba(15,23,42,.05);transition:border-color .15s,box-shadow .15s}
.fps-input::placeholder{color:var(--i3)}
.fps-input:focus{outline:none;border-color:var(--fp-br);box-shadow:0 0 0 3px color-mix(in srgb,var(--fp-br) 25%,transparent)}
.fps-input::-webkit-search-cancel-button{display:none}
.fps-kbd{position:absolute;inset-inline-end:.6rem;top:50%;transform:translateY(-50%);font:600 11px/1 var(--mono);padding:.2rem .4rem;border:1px solid var(--l);border-radius:.35rem;color:var(--i3);background:var(--s2)}
.fps-drop{position:absolute;top:calc(100% + .4rem);inset-inline:0;z-index:40;max-height:24rem;overflow-y:auto;border:1px solid var(--l);border-radius:.5rem;background:var(--s);box-shadow:0 20px 40px -16px rgba(15,23,42,.3)}
.fps-drop li+li{border-top:1px solid var(--l)}
.fps-chip{display:inline-flex;align-items:center;gap:.35rem;max-width:100%;height:1.6rem;padding:0 .55rem;border-radius:.4rem;border:1px solid var(--l);background:var(--s2);font-size:12px;color:var(--i2);white-space:nowrap}
.fps-chip:hover{border-color:var(--fp-br-line);color:var(--i)}
.fps-ticker{display:flex;flex-wrap:wrap;align-items:center;gap:.6rem 1.25rem;padding:.6rem 1.25rem;border-top:1px solid var(--l);background:var(--s2)}
.fps-seg{display:inline-flex;padding:2px;border-radius:.5rem;background:var(--s);border:1px solid var(--l)}
.fps-seg button{display:inline-flex;align-items:center;gap:.4rem;height:1.85rem;padding:0 .75rem;border-radius:.4rem;font-size:12.5px;font-weight:500;color:var(--i2);transition:background-color .15s,color .15s}
.fps-seg button:hover{color:var(--i)}
.fps-seg button[aria-pressed=true]{background:var(--fp-br-solid);color:#fff}
.fps-select{height:2.15rem;border-radius:.5rem;border:1px solid var(--l);background-color:var(--s);padding-block:0;padding-inline:.8rem 2.2rem;font-size:12.5px;font-weight:500;color:var(--i)}
[dir=rtl] .fps-select{background-position:left .6rem center}

/* hero: the page's first word — is everything answering, and the four numbers that say so */
.fps-hero{padding:1.25rem 1.25rem 1.35rem;background:var(--s)}
.fps-headline{display:flex;align-items:center;gap:.75rem;font-size:1.35rem;font-weight:700;line-height:1.25;letter-spacing:-.01em}
@media (min-width:640px){.fps-headline{font-size:1.6rem}}
[dir=rtl] .fps-headline{letter-spacing:0}
.fps-headline .fps-led{width:12px;height:12px}
.fps-cells[data-hero]{--cols:2}
@media (min-width:768px){.fps-cells[data-hero]{--cols:4}}
.fps-cells[data-hero]>*{padding:1rem 1.25rem}

/* the map: ECMS on top, one line down to every branch, each branch holding all its machines */
.fps-net{padding:1.25rem 1.25rem 1.5rem}
.fps-core{position:relative;display:inline-flex;align-items:center;gap:.75rem;padding-block:.55rem;padding-inline:.7rem 1rem;border-radius:.75rem;background:var(--hub);color:#fff}
.fps-core svg{height:1.9rem;width:auto;flex:none}
.fps-core::after{content:"";position:absolute;top:100%;inset-inline-start:1.55rem;height:1.1rem;border-inline-start:2px solid var(--bus)}
.fps-rows{margin-top:1.1rem;margin-inline-start:1.55rem}
.fps-row{--tr:var(--ok);--ts:solid;position:relative;padding-inline-start:1.6rem;padding-bottom:.9rem}
.fps-row:last-child{padding-bottom:0}
.fps-row[data-state=down]{--tr:var(--bad);--ts:dashed}
.fps-row::before{content:"";position:absolute;inset-inline-start:0;top:0;bottom:0;border-inline-start:2px solid var(--bus)}
.fps-row:last-child::before{bottom:auto;height:1.8rem}
.fps-row::after{content:"";position:absolute;inset-inline-start:0;top:1.8rem;width:1.6rem;border-top:2px var(--ts) var(--tr)}
.fps-branch{position:relative;border:1px solid var(--l);border-radius:.75rem;background:var(--s)}
.fps-branch::before{content:"";position:absolute;top:1.8rem;inset-inline-start:-5.5px;width:9px;height:9px;margin-top:-5.5px;border-radius:50%;background:var(--tr);box-shadow:0 0 0 3px var(--s)}
.fps-bhead{display:flex;flex-wrap:wrap;align-items:center;gap:.35rem 1rem;min-height:3.45rem;padding:.5rem 1rem}
/* under the data-flow drawing, the branch blocks stand on their own: no ECMS chip, no tree lines */
.fps-net[data-flat] .fps-rows{margin:0}
.fps-net[data-flat] .fps-row{padding-inline-start:0;scroll-margin-top:1rem}
.fps-net[data-flat] .fps-row::before,.fps-net[data-flat] .fps-row::after,.fps-net[data-flat] .fps-branch::before{display:none}
.fps-tiles{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(16rem,100%),1fr));gap:.6rem;padding:.7rem;border-top:1px solid var(--l);background:var(--s2);border-radius:0 0 .75rem .75rem}
.fps-tile{position:relative;display:flex;align-items:center;gap:.7rem;min-width:0;padding:.55rem;border:1px solid var(--l);border-radius:.6rem;background:var(--s);transition:border-color .15s,box-shadow .15s,opacity .2s}
.fps-tile:hover{border-color:var(--fp-br-line);box-shadow:0 1px 3px rgba(15,23,42,.08)}
.fps-tile[data-state=down]{border-color:color-mix(in srgb,var(--bad) 40%,var(--l))}
.fps-tile[data-found=true]{box-shadow:0 0 0 2px var(--s),0 0 0 4px var(--fp-br)}
.fps-net[data-finding] .fps-tile:not([data-found=true]){opacity:.35}
.fps-thumb{position:relative;flex:none;display:grid;place-items:center;width:2.75rem;height:3.25rem;border-radius:.5rem;background:var(--s2)}
.fps-thumb img{width:100%;height:100%;object-fit:contain;padding:2px}
.fps-thumb .fps-led{position:absolute;top:-3px;inset-inline-end:-3px;box-shadow:0 0 0 2.5px var(--s)}
.fps-tile[data-state=down] .fps-thumb img,.fps-tile[data-state=idle] .fps-thumb img{filter:grayscale(1);opacity:.55}
.fps-acts{position:relative;z-index:2;display:flex;flex-direction:column;gap:.15rem;flex:none}

/* status column, readouts, bars, log */
.fps-sec{padding:1.1rem 1.25rem}
.fps-sec+.fps-sec{border-top:1px solid var(--l)}
.fps-cells{--cols:2;display:grid;grid-template-columns:repeat(var(--cols),minmax(0,1fr));gap:1px;background:var(--l);border-block:1px solid var(--l)}
.fps-cells>*{background:var(--s);padding:.85rem 1.25rem;min-width:0}
.fps-bar{height:6px;border-radius:999px;background:var(--l);overflow:hidden}
.fps-bar>span{display:block;height:100%;border-radius:inherit;background:var(--fp-br);transform-origin:left center;transition:transform .9s cubic-bezier(.16,1,.3,1)}
[dir=rtl] .fps-bar>span{transform-origin:right center}
.fps-bar[data-s=busy]>span{background:var(--fp-warn-mark)}.fps-bar[data-s=down]>span{background:var(--fp-bad-mark)}
.fps-issue{position:relative;display:flex;align-items:center;gap:.75rem;padding-block:.6rem;padding-inline:.9rem .5rem;border-radius:.5rem}
.fps-issue::before{content:"";position:absolute;inset-inline-start:0;top:.55rem;bottom:.55rem;width:3px;border-radius:3px;background:var(--wa)}
.fps-issue[data-tone=danger]::before{background:var(--bad)}
.fps-issue:hover{background:var(--l2)}
/* The activity feed: a status badge per row on one thread, what was asked, who and when, the outcome. */
.fpa{list-style:none;margin:0;padding:4px 0}
.fpa>li{position:relative;display:grid;grid-template-columns:34px minmax(0,1fr) auto;gap:12px;align-items:start;padding:10px 18px}
.fpa>li:not(:last-child)::after{content:"";position:absolute;inset-inline-start:34px;top:48px;bottom:-6px;width:2px;border-radius:2px;background:var(--fp-line)}
.fpa-dot{width:34px;height:34px;border-radius:12px;display:grid;place-items:center;border:1px solid var(--fp-br-line);background:var(--fp-br-soft);color:var(--fp-br-ink)}
.fpa-dot svg{width:16px;height:16px}
.fpa>li[data-t=ok] .fpa-dot{color:var(--fp-ok);background:color-mix(in srgb,var(--fp-ok-fill) 13%,transparent);border-color:color-mix(in srgb,var(--fp-ok-fill) 38%,transparent)}
.fpa>li[data-t=bad] .fpa-dot{color:var(--fp-bad);background:color-mix(in srgb,var(--fp-bad-fill) 11%,transparent);border-color:color-mix(in srgb,var(--fp-bad-fill) 38%,transparent)}
.fpa>li[data-t=off] .fpa-dot{color:var(--fp-mute);background:var(--fp-tint);border-color:var(--fp-line)}
.fpa-what{font-size:13.5px;line-height:1.4;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.fpa-what b{font-weight:700}
.fpa-what a{color:var(--fp-br-ink);font-weight:600}.fpa-what a:hover{text-decoration:underline}
.fpa-meta{font-size:12px;color:var(--fp-mute);margin-top:1px}
.fpa-msg{font-size:12px;line-height:1.5;margin-top:6px;padding:5px 10px;border-radius:10px;background:var(--fp-tint);color:var(--fp-mute);overflow-wrap:anywhere}
.fpa>li[data-t=bad] .fpa-msg{color:var(--fp-bad);background:color-mix(in srgb,var(--fp-bad-fill) 9%,transparent)}
.fpa-pill{display:inline-flex;align-items:center;height:24px;margin-top:5px;padding:0 10px;border-radius:99px;font-size:11.5px;font-weight:700;white-space:nowrap;color:var(--fp-br-ink);background:var(--fp-br-soft)}
.fpa-pill[data-t=ok]{color:var(--fp-ok);background:color-mix(in srgb,var(--fp-ok-fill) 13%,transparent)}
.fpa-pill[data-t=bad]{color:var(--fp-bad);background:color-mix(in srgb,var(--fp-bad-fill) 11%,transparent)}
.fpa-pill[data-t=off]{color:var(--fp-mute);background:var(--fp-tint2)}
.fpa-empty{padding:18px 20px;font-size:13px;color:var(--fp-mute)}
.fps-sq{display:inline-block;width:7px;height:7px;border-radius:2px;background:var(--idle);flex:none}
.fps-sq[data-s=live]{background:var(--fp-ok-mark)}.fps-sq[data-s=busy]{background:var(--fp-br)}.fps-sq[data-s=down]{background:var(--fp-bad-mark)}
.fps-stage{background:var(--s2)}
.fps-tabs{display:flex;gap:.25rem;overflow-x:auto;padding:.5rem 1rem 0;border-bottom:1px solid var(--l);scrollbar-width:none}
.fps-tabs::-webkit-scrollbar{display:none}
.fps-tab{position:relative;display:inline-flex;align-items:center;gap:.45rem;height:2.6rem;padding:0 .9rem;font-size:14px;font-weight:500;color:var(--i3);white-space:nowrap}
.fps-tab:hover{color:var(--i)}
.fps-tab[aria-selected=true]{color:var(--fp-br-ink);font-weight:600}
.fps-tab[aria-selected=true]::after{content:"";position:absolute;inset-inline:.5rem;bottom:-1px;height:2px;border-radius:2px;background:var(--fp-br)}
.fps-lineage{display:flex;flex-wrap:wrap;align-items:center;gap:.5rem;padding:1.1rem 1.25rem 0}
.fps-lineage a,.fps-lineage span[aria-current]{font-size:12px;font-weight:500;color:var(--i3)}
.fps-lineage a:hover{color:var(--i);text-decoration:underline}
.fps-lineage span[aria-current]{color:var(--i);font-weight:600}
.fps-wire{width:2rem;border-top:2px solid var(--bus)}
.fps-wire[data-s=live]{border-color:var(--ok)}.fps-wire[data-s=busy]{border-color:var(--wa)}
.fps-wire[data-s=down]{border-top-style:dashed;border-color:var(--bad)}.fps-wire[data-s=idle]{border-top-style:dashed;border-color:var(--idle)}

@media (max-width:639.98px){
  .fps-net{padding:1rem .85rem 1.25rem}
  .fps-row{padding-inline-start:1.1rem}
  .fps-row::after{width:1.1rem}
  .fps-bhead{padding:.5rem .8rem}
}
/* A sync's bar: a sweep while the branch server has it (it reports a stage, never a percentage), full
   once it has ended. The sweep runs from the reading start, so it goes the other way in Arabic. */
.fps-sync{display:grid;gap:.35rem;min-width:0}
.fps-sync-bar{position:relative;height:4px;border-radius:999px;background:var(--l);overflow:hidden}
.fps-sync-bar>span{position:absolute;inset-block:0;inset-inline-start:0;width:35%;border-radius:inherit;background:var(--fp-br);animation:fps-sweep 1.4s ease-in-out infinite}
.fps-sync[data-stage=waiting] .fps-sync-bar>span{background:var(--i3);animation-duration:2s}
.fps-sync[data-stage=done] .fps-sync-bar>span,.fps-sync[data-stage=failed] .fps-sync-bar>span{width:100%;animation:none}
.fps-sync[data-stage=done] .fps-sync-bar>span{background:var(--fp-ok-mark)}
.fps-sync[data-stage=failed] .fps-sync-bar>span{background:var(--fp-bad-mark)}
@keyframes fps-sweep{from{transform:translateX(-100%)}to{transform:translateX(286%)}}
@keyframes fps-sweep-rtl{from{transform:translateX(100%)}to{transform:translateX(-286%)}}
[dir=rtl] .fps-sync-bar>span{animation-name:fps-sweep-rtl}

@media (prefers-reduced-motion:reduce){
  .fps-sync-bar>span{animation:none;width:100%;opacity:.45}
  .fps-sync[data-stage=done] .fps-sync-bar>span,.fps-sync[data-stage=failed] .fps-sync-bar>span{opacity:1}
  .fps-led-ping::after,.fps-led-once::after{display:none}
  .fpb-ekg-win,.fpb-ekg-win svg{animation:none;width:100%}
  .fps-skel{animation:none}
  .fps-tile,.fps-bar>span{transition:none}
  .fps-spin{animation-duration:2s}
}
`;

export const SignalStyles = (): JSX.Element => <style>{FP_PALETTE + CSS}</style>;

/** ECMS's own small secondary button, for a link that looks like one. */
export const LINK_BUTTON =
  'inline-flex h-8 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-300 bg-white px-3 text-sm font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700';

// ── Small parts ──────────────────────────────────────────────────────────────────────────────────

/** A machine's state, as the map colours it: answering, working, turned off, or not reachable. */
export type StopState = 'live' | 'busy' | 'idle' | 'down';
export const stopState = (light: MachineLight): StopState =>
  light === 'live' || light === 'online'
    ? 'live'
    : light === 'busy'
      ? 'busy'
      : light === 'off'
        ? 'idle'
        : 'down';

/** ECMS's Button, in the few shapes these pages use. An icon-only one needs `label`. */
export const FpsButton = ({
  children,
  onClick,
  solid = false,
  small = false,
  icon,
  loading = false,
  disabled = false,
  label,
  className,
}: {
  children?: ReactNode;
  onClick: () => void;
  solid?: boolean;
  small?: boolean;
  icon?: ReactNode;
  loading?: boolean;
  disabled?: boolean;
  label?: string;
  className?: string;
}): JSX.Element =>
  children === undefined ? (
    <Button
      variant={solid ? 'primary' : 'secondary'}
      size="icon"
      loading={loading}
      disabled={disabled}
      onClick={onClick}
      aria-label={label}
      title={label}
      className={cn('shrink-0', className)}
    >
      {loading ? null : icon}
    </Button>
  ) : (
    <Button
      variant={solid ? 'primary' : 'secondary'}
      size={small ? 'sm' : 'md'}
      leftIcon={icon}
      loading={loading}
      disabled={disabled}
      onClick={onClick}
      className={cn('shrink-0 whitespace-nowrap', className)}
    >
      {children}
    </Button>
  );

export const Led = ({ s, ping = false }: { s: StopState; ping?: boolean }): JSX.Element => (
  <span className={cn('fps-led', ping && s === 'live' && 'fps-led-ping')} data-s={s} aria-hidden />
);

// ── «Sync now», pressed once ─────────────────────────────────────────────────────────────────────
//
// A sync makes the branch server read the whole machine, so from the press until it has ended the
// button is off and a bar under it says where it is: waiting for the branch server, syncing the
// machine, then «Synced HH:MM» or the branch server's own message. A refreshed page reads the same
// from the API. The rules are `lib/fp-sync.ts`; the 2-second follow is `useMachineSync`.

/** The stage of one sync: a bar (a sweep while open) and its words. */
export const SyncProgress = ({
  request,
  t,
  locale,
  className,
}: {
  request: ItFpSyncRequestDto;
  t: T;
  locale: Locale;
  className?: string;
}): JSX.Element => {
  const stage = syncStage(request);
  const line = syncLine(request, t, locale);
  const open = stage === 'waiting' || stage === 'running';
  return (
    <div className={cn('fps-sync', className)} data-stage={stage}>
      {/* While it runs, an indeterminate progress bar (no percentage exists); once it has ended,
          only a picture of the end — the words under it say how it ended. */}
      <div
        className="fps-sync-bar"
        {...(open
          ? { role: 'progressbar', 'aria-label': t('it.fp.syncing.label'), 'aria-valuetext': line }
          : { 'aria-hidden': true })}
      >
        <span />
      </div>
      <p
        className={cn(
          'min-w-0 break-words text-[12px] leading-snug [overflow-wrap:anywhere]',
          stage === 'done'
            ? 'fps-ok'
            : stage === 'failed'
              ? 'fps-bad'
              : stage === 'running'
                ? 'fps-wa'
                : 'fps-dim',
        )}
        aria-live="polite"
      >
        {line}
      </p>
    </div>
  );
};

/** What the bar shows between the press and the API's answer: the sync is on its way. */
const pressed = (now: number): ItFpSyncRequestDto => ({
  id: '',
  status: 'waiting',
  message: null,
  createdAt: new Date(now).toISOString(),
  finishedAt: null,
});

/** A machine's sync button, off from the press until its sync (and anything else open on it) has ended. */
export const SyncButton = ({
  m,
  pressing,
  onSync,
  disabled = false,
  solid = false,
  small = false,
  children,
}: {
  m: ItFpMachineDto;
  /** The press is on its way to the API. */
  pressing: boolean;
  onSync: () => void;
  /** Off for its own reason too (the machine can't be reached). */
  disabled?: boolean;
  solid?: boolean;
  small?: boolean;
  children: ReactNode;
}): JSX.Element => {
  const { blocked } = useMachineSync(m, pressing);
  return (
    <FpsButton
      solid={solid}
      small={small}
      icon={<SyncIcon className="h-4 w-4" />}
      loading={pressing}
      disabled={disabled || blocked}
      onClick={onSync}
    >
      {children}
    </FpsButton>
  );
};

/** The bar for a machine's sync: from the press, while it is open, and for a while after it ended. */
export const SyncBar = ({
  m,
  pressing,
  now,
  t,
  locale,
  className,
}: {
  m: ItFpMachineDto;
  pressing: boolean;
  now: number;
  t: T;
  locale: Locale;
  className?: string;
}): JSX.Element | null => {
  const { request } = useMachineSync(m, pressing);
  const shown = pressing && !syncOpen(request) ? pressed(now) : request;
  return syncShown(shown, now) ? (
    <SyncProgress
      request={shown}
      t={t}
      locale={locale}
      {...(className === undefined ? {} : { className })}
    />
  ) : null;
};

/** The button with its bar under it. */
export const SyncAction = ({
  m,
  pressing,
  onSync,
  disabled = false,
  solid = false,
  small = false,
  now,
  t,
  locale,
  barClassName = 'w-56 max-w-full',
  children,
}: {
  m: ItFpMachineDto;
  pressing: boolean;
  onSync: () => void;
  disabled?: boolean;
  solid?: boolean;
  small?: boolean;
  now: number;
  t: T;
  locale: Locale;
  barClassName?: string;
  children: ReactNode;
}): JSX.Element => (
  <div className="flex min-w-0 flex-col items-start gap-1.5">
    <SyncButton
      m={m}
      pressing={pressing}
      onSync={onSync}
      disabled={disabled}
      solid={solid}
      small={small}
    >
      {children}
    </SyncButton>
    <SyncBar m={m} pressing={pressing} now={now} t={t} locale={locale} className={barClassName} />
  </div>
);

/** One readout: a small label over its value, with an optional note and action. */
export const Readout = ({
  label,
  children,
  note,
  tone,
  action,
  ltr = false,
}: {
  label: string;
  children: ReactNode;
  note?: string | null;
  tone?: 'ok' | 'wa' | 'bad' | null;
  action?: ReactNode;
  ltr?: boolean;
}): JSX.Element => (
  <div className="flex items-start justify-between gap-3">
    <div className="min-w-0">
      <p className="fps-label">{label}</p>
      <p
        dir={ltr ? 'ltr' : undefined}
        className={cn(
          'mt-1.5 truncate text-[14.5px] font-semibold',
          ltr && 'fps-mono text-start text-[13px]',
          tone === 'ok' && 'fps-ok',
          tone === 'wa' && 'fps-wa',
          tone === 'bad' && 'fps-bad',
        )}
      >
        {children}
      </p>
      {note && <p className="fps-faint mt-0.5 truncate text-[11.5px]">{note}</p>}
    </div>
    {action}
  </div>
);

/** A memory bar: what it holds, «used / room», and the bar — amber past 75 %, red past 90 %. */
export const MemoryBar = ({
  label,
  used,
  cap,
  locale,
}: {
  label: string;
  used: number;
  cap: number;
  locale: Locale;
}): JSX.Element => {
  const pct = cap > 0 ? Math.min(100, (used / cap) * 100) : 0;
  return (
    <div>
      <div className="flex items-baseline justify-between gap-3">
        <span className="text-[12.5px] font-medium">{label}</span>
        <span className="fps-mono fps-dim text-[11.5px]" dir="ltr">
          {formatNumber(used, locale)} / {formatNumber(cap, locale)}
        </span>
      </div>
      <div
        className="fps-bar mt-1.5"
        data-s={pct >= 90 ? 'down' : pct >= 75 ? 'busy' : 'live'}
        role="img"
        aria-label={`${label}: ${formatNumber(Math.round(pct), locale)}%`}
      >
        <span style={{ transform: `scaleX(${pct / 100})` }} />
      </div>
    </div>
  );
};

// ── The map ──────────────────────────────────────────────────────────────────────────────────────

export interface Lane {
  key: string;
  label: string;
  servers: ItFpServerDto[];
  machines: ItFpMachineDto[];
}

/** The id of a branch's block, so the data-flow drawing can bring it into view. */
export const laneId = (key: string): string => `fps-lane-${key.replace(/[^A-Za-z0-9_-]/g, '_')}`;

/** The newest report of a branch's servers. */
const lastReport = (lane: Lane): string =>
  lane.servers.reduce((a, s) => (s.lastReportAt > a ? s.lastReportAt : a), '');

/** The server a branch is read from: an online one first, then the one heard from last. */
const mainServer = (lane: Lane): ItFpServerDto | undefined =>
  [...lane.servers].sort(
    (a, b) => Number(b.online) - Number(a.online) || b.lastReportAt.localeCompare(a.lastReportAt),
  )[0];

/** ECMS, at the top of the network: its mark in white, and how many machines answer. */
const CoreNode = ({
  live,
  total,
  t,
  locale,
}: {
  live: number;
  total: number;
  t: T;
  locale: Locale;
}): JSX.Element => (
  <div
    className="fps-core"
    role="img"
    aria-label={t('it.fp.sig.core', {
      live: formatNumber(live, locale),
      total: formatNumber(total, locale),
    })}
  >
    <svg viewBox={`0 0 ${String(MARK_WIDTH)} ${String(MARK_HEIGHT)}`} aria-hidden>
      <path d={MARK_RIBBON_PATH} fill="currentColor" />
      <path d={MARK_BAND_PATH} fill="currentColor" />
    </svg>
    <span className="leading-tight">
      <span className="block text-[13px] font-bold tracking-wide">ECMS</span>
      <span className="block text-[12px] text-white/70">
        {t('it.fp.sig.answering', {
          live: formatNumber(live, locale),
          total: formatNumber(total, locale),
        })}
      </span>
    </span>
  </div>
);

const MachineTile = ({
  m,
  light,
  thumb,
  why,
  found,
  now,
  canSync,
  canSettings,
  syncing,
  onSync,
  t,
  locale,
}: {
  m: ItFpMachineDto;
  light: MachineLight;
  thumb: string | null;
  why: string | null;
  found: boolean;
  now: number;
  canSync: boolean;
  canSettings: boolean;
  syncing: boolean;
  onSync: () => void;
  t: T;
  locale: Locale;
}): JSX.Element => {
  const s = stopState(light);
  const online = machineState(m).online;
  // The last sync, in the branch server's own time, and «syncing now» while one is asked for.
  const synced = serverUtc(m.lastSync?.at);
  const syncedLine = synced
    ? t('it.fp.tile.synced', {
        time: formatDateTime(new Date(synced), locale, {
          hour: '2-digit',
          minute: '2-digit',
        }),
        ago: since(synced, now, t, locale) ?? '',
      })
    : t('it.fp.tile.neverSynced');
  const working = syncing || m.busy > 0 || syncOpen(m.syncRequest);
  const line = online
    ? m.role === 'enroll'
      ? t('it.fp.role.enroll')
      : syncOpen(m.syncRequest)
        ? // Where the sync is: waiting for the branch server, or reading the machine.
          syncLine(m.syncRequest, t, locale)
        : working
          ? t('it.fp.tile.syncing')
          : syncedLine
    : (why ?? t('it.fp.state.offline'));
  const scan = since(m.lastScanAt, now, t, locale);
  return (
    <div className="fps-tile" data-state={s} data-found={found ? 'true' : undefined}>
      {/* One click opens the machine, as before — the whole tile is its link. */}
      <Link
        to={fpMachinePath(m.key)}
        className="absolute inset-0 z-[1] rounded-[inherit]"
        aria-label={`${t('it.fp.openMachine')}: ${m.name} — ${line}`}
      />
      <span className="fps-thumb">
        {thumb ? (
          <img src={thumb} alt="" draggable={false} />
        ) : (
          <span className="fps-skel h-8 w-6" aria-hidden />
        )}
        <Led s={s} />
      </span>
      <span className="min-w-0 flex-1" aria-hidden>
        <span className="block truncate text-[14px] font-semibold leading-tight">{m.name}</span>
        <span className="fps-faint mt-1 flex items-center gap-1.5 text-[11.5px]">
          <span className="fps-mono truncate" dir="ltr">
            {m.ip}
          </span>
          <span>·</span>
          <UsersIcon className="h-3.5 w-3.5 shrink-0" />
          <span className="fps-mono">{formatNumber(m.people, locale)}</span>
        </span>
        <span
          className={cn(
            'mt-0.5 block truncate text-[12px]',
            s === 'down'
              ? 'fps-bad font-medium'
              : working && online
                ? 'fps-wa font-medium'
                : 'fps-dim',
          )}
          title={scan ? t('it.fp.board.lastScan', { ago: scan }) : undefined}
        >
          {line}
        </span>
      </span>
      {(canSync || canSettings) && (
        <span className="fps-acts">
          {canSync && m.role !== 'enroll' && (
            <button
              type="button"
              className="fps-ib"
              disabled={!online || working}
              onClick={onSync}
              aria-label={t('it.fp.syncMachine', { name: m.name })}
              title={t('it.fp.syncMachine', { name: m.name })}
            >
              {working ? <span className="fps-spin" aria-hidden /> : <SyncIcon />}
            </button>
          )}
          {canSettings && (
            <Link
              to={`${fpMachinePath(m.key)}?tab=settings`}
              className="fps-ib"
              aria-label={`${t('it.fp.m.tab.settings')}: ${m.name}`}
              title={t('it.fp.m.tab.settings')}
            >
              <CogIcon />
            </Link>
          )}
        </span>
      )}
    </div>
  );
};

export const NetworkMap = ({
  lanes,
  live,
  total,
  thumbs,
  lightOf,
  why,
  found,
  now,
  canOperate,
  canManage,
  syncingKey,
  onSync,
  onSchedule,
  onLink,
  onAdd,
  flat = false,
  t,
  locale,
}: {
  lanes: Lane[];
  live: number;
  total: number;
  thumbs: Record<MachineLight, string> | null;
  lightOf: (m: ItFpMachineDto) => MachineLight;
  why: (m: ItFpMachineDto) => string | null;
  /** Machines the search found — they stay lit, the rest step back. */
  found: Set<string> | null;
  now: number;
  canOperate: boolean;
  canManage: boolean;
  syncingKey: string | null;
  onSync: (m: ItFpMachineDto) => void;
  onSchedule: (s: ItFpServerDto) => void;
  onLink: (s: ItFpServerDto) => void;
  /** «+ Add machine» on a branch whose server answers: the machine joins that server. */
  onAdd?: (s: ItFpServerDto) => void;
  /** Drawn under the data-flow picture: no ECMS chip and no tree lines, just the branch blocks. */
  flat?: boolean;
  t: T;
  locale: Locale;
}): JSX.Element => {
  const reduce = usePrefersReducedMotion();
  return (
    <div
      className="fps-net"
      data-finding={found !== null ? '' : undefined}
      data-flat={flat ? '' : undefined}
    >
      {!flat && <CoreNode live={live} total={total} t={t} locale={locale} />}
      <div className="fps-rows">
        {lanes.map((lane) => {
          const alive = lane.servers.some((s) => s.online);
          const server = mainServer(lane);
          const report = lastReport(lane);
          const ago = since(report, now, t, locale) ?? '';
          return (
            <section
              key={lane.key}
              id={laneId(lane.key)}

              className="fps-row"
              data-state={alive ? 'live' : 'down'}
              aria-label={lane.label}
            >
              <div className="fps-branch">
                <div className="fps-bhead">
                  <span className="flex min-w-0 items-center gap-2.5">
                    {/* Blinks once each time a report arrives: the branch is seen to be alive. */}
                    <span
                      key={report}
                      className={cn('fps-led', alive && !reduce && 'fps-led-once')}
                      data-s={alive ? 'live' : 'down'}
                      aria-hidden
                    />
                    <h3 className="truncate text-[15px] font-semibold">{lane.label}</h3>
                  </span>
                  <span className={cn('text-[12.5px] font-medium', alive ? 'fps-ok' : 'fps-bad')}>
                    {alive ? t('it.fp.net.reported', { ago }) : t('it.fp.net.silent', { ago })}
                  </span>
                  {server && (
                    <span className="fps-faint text-[12px]">
                      {server.name !== lane.label &&
                        `${t('it.fp.board.server', { name: server.name })} · `}
                      {server.version && <span className="fps-mono">v{server.version}</span>}
                      {lane.servers.length > 1 &&
                        ` · ${t('it.fp.sig.servers', { n: lane.servers.length })}`}
                    </span>
                  )}
                  {server && (
                    <span className="flex min-w-0 items-center gap-2 text-[12px] sm:ms-auto">
                      <CalendarIcon className="fps-faint h-3.5 w-3.5 shrink-0" aria-hidden />
                      <span className="sr-only">{t('it.fp.sched.open')}:</span>
                      <span className="fps-mono fps-dim truncate" dir="ltr">
                        {scheduleText(server.schedule, t)}
                      </span>
                      {canManage && server.online && server.schedule != null && (
                        <button
                          type="button"
                          onClick={() => onSchedule(server)}
                          className="shrink-0 font-medium text-brand-600 hover:underline dark:text-brand-400"
                          aria-label={`${t('it.fp.sched.edit')}: ${lane.label}`}
                        >
                          {t('it.fp.board.change')}
                        </button>
                      )}
                    </span>
                  )}
                  {canManage &&
                    lane.servers
                      .filter((s) => s.branch.id === null)
                      .map((s) => (
                        <FpsButton
                          key={s.serverId}
                          small
                          icon={<LinkIcon className="h-4 w-4" />}
                          onClick={() => onLink(s)}
                        >
                          {t('it.fp.net.link')}
                        </FpsButton>
                      ))}
                  {canManage && onAdd && server?.online && (
                    <FpsButton
                      small
                      icon={<PlusIcon className="h-4 w-4" />}
                      onClick={() => onAdd(server)}
                    >
                      {t('it.fp.addMachine.open')}
                    </FpsButton>
                  )}
                </div>
                <div className="fps-tiles">
                  {lane.machines.map((m) => (
                    <MachineTile
                      key={m.key}
                      m={m}
                      light={lightOf(m)}
                      thumb={thumbs?.[lightOf(m)] ?? null}
                      why={why(m)}
                      found={found?.has(m.key) === true}
                      now={now}
                      canSync={canOperate}
                      canSettings={canManage}
                      syncing={syncingKey === `sync:${m.key}`}
                      onSync={() => onSync(m)}
                      t={t}
                      locale={locale}
                    />
                  ))}
                  {lane.machines.length === 0 && (
                    <p className="fps-faint px-1 py-2 text-[13px]">{t('it.fp.board.noMachines')}</p>
                  )}
                </div>
              </div>
            </section>
          );
        })}
      </div>
    </div>
  );
};

// ── One search for people and machines ──────────────────────────────────────────────────────────

interface Person {
  id: string;
  name: string | null;
  hits: ItFpPersonHitDto[];
}

const branchOf = (b: ItFpPersonHitDto['branch'], fallback: string, locale: Locale): string =>
  b.name === null ? fallback : b.name[locale] || b.name.en;

/**
 * «Find a person or a machine». Machines whose name or IP match light up on the map as you type;
 * people (2+ letters) are looked up on every machine — pointing at one lights only the machines
 * they are enrolled on. `/` jumps here from anywhere on the page, Escape clears it.
 */
export const Finder = ({
  machines,
  canCopy,
  onCopy,
  onFound,
  t,
  locale,
}: {
  machines: ItFpMachineDto[];
  canCopy: boolean;
  onCopy: (hit: ItFpPersonHitDto) => void;
  onFound: (keys: Set<string> | null) => void;
  t: T;
  locale: Locale;
}): JSX.Element => {
  const [q, setQ] = useState('');
  const [open, setOpen] = useState(false);
  const [hover, setHover] = useState<Person | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const hits = usePeopleSearch(q);
  const query = q.trim().toLowerCase();

  const people = useMemo((): Person[] => {
    if (query.length < 2) return [];
    const map = new Map<string, Person>();
    for (const h of hits.data ?? []) {
      const k = `${h.id}|${h.name ?? ''}`;
      const p = map.get(k) ?? { id: h.id, name: h.name, hits: [] };
      p.hits.push(h);
      map.set(k, p);
    }
    return [...map.values()].slice(0, 8);
  }, [hits.data, query]);

  const machineHits = useMemo(
    () =>
      query === ''
        ? []
        : machines.filter(
            (m) =>
              m.name.toLowerCase().includes(query) ||
              m.ip.includes(query) ||
              (m.serial ?? '').toLowerCase().includes(query),
          ),
    [machines, query],
  );

  useEffect(() => {
    if (query === '') {
      onFound(null);
      return;
    }
    onFound(
      new Set<string>(
        hover
          ? hover.hits.map((h) => h.machineKey)
          : [
              ...machineHits.map((m) => m.key),
              ...people.flatMap((p) => p.hits.map((h) => h.machineKey)),
            ],
      ),
    );
  }, [query, hover, machineHits, people, onFound]);

  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key !== '/' || e.ctrlKey || e.metaKey || e.altKey) return;
      const el = document.activeElement;
      if (
        el instanceof HTMLInputElement ||
        el instanceof HTMLTextAreaElement ||
        el instanceof HTMLSelectElement ||
        (el instanceof HTMLElement && el.isContentEditable)
      )
        return;
      e.preventDefault();
      input.current?.focus();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const clear = () => {
    setQ('');
    setHover(null);
    setOpen(false);
  };
  const showDrop = open && query.length >= 2;

  return (
    <div
      ref={box}
      className="fps-find"
      onBlur={(e) => {
        if (!box.current?.contains(e.relatedTarget as Node | null)) {
          setOpen(false);
          setHover(null);
        }
      }}
    >
      <label htmlFor="fps-find" className="sr-only">
        {t('it.fp.sig.find')}
      </label>
      <SearchIcon
        className="fps-faint pointer-events-none absolute start-3.5 top-1/2 h-4 w-4 -translate-y-1/2"
        aria-hidden
      />
      <input
        ref={input}
        id="fps-find"
        type="search"
        className="fps-input"
        value={q}
        onChange={(e) => {
          setQ(e.target.value);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            e.preventDefault();
            clear();
          }
        }}
        placeholder={t('it.fp.sig.findHint')}
        autoComplete="off"
        aria-describedby="fps-find-status"
        aria-expanded={showDrop}
        aria-controls="fps-find-list"
      />
      {q === '' ? (
        <span className="fps-kbd pointer-events-none" aria-hidden>
          /
        </span>
      ) : (
        <button
          type="button"
          className="fps-kbd"
          onClick={clear}
          aria-label={t('it.fp.list.clear')}
        >
          esc
        </button>
      )}
      <div id="fps-find-status" role="status" aria-live="polite" className="sr-only">
        {query.length >= 2 && hits.data
          ? t('it.fp.find.count', { n: people.length })
          : query !== ''
            ? t('it.fp.sig.machinesFound', { n: machineHits.length })
            : ''}
      </div>
      {showDrop && (
        <ul id="fps-find-list" className="fps-drop" onMouseLeave={() => setHover(null)}>
          {hits.isLoading && (
            <li className="px-4 py-3">
              <span className="fps-skel block h-4 w-40" />
            </li>
          )}
          {!hits.isLoading && people.length === 0 && (
            <li className="fps-dim px-4 py-3 text-[13px]">{t('it.fp.find.none')}</li>
          )}
          {people.map((p) => (
            <li
              key={`${p.id}|${p.name ?? ''}`}
              className="px-4 py-3"
              onMouseEnter={() => setHover(p)}
              onFocus={() => setHover(p)}
            >
              <div className="flex items-center gap-3">
                <span
                  className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-brand-100 text-[12px] font-semibold text-brand-700 dark:bg-brand-950 dark:text-brand-300"
                  aria-hidden
                >
                  {(p.name ?? '?').trim().charAt(0).toUpperCase() || '?'}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[13.5px] font-semibold">
                    {p.name ?? t('it.fp.noName')}{' '}
                    <span className="fps-mono fps-faint text-[11px]" dir="ltr">
                      ID {p.id}
                    </span>
                  </p>
                  <p className="fps-faint text-[11.5px]">
                    {t('it.fp.sig.onMachines', { n: p.hits.length })}
                  </p>
                </div>
                {canCopy && p.hits[0] && (
                  <FpsButton small onClick={() => onCopy(p.hits[0] as ItFpPersonHitDto)}>
                    {t('it.fp.find.copy')}
                  </FpsButton>
                )}
              </div>
              <div className="mt-2 flex flex-wrap gap-1.5 ps-11">
                {p.hits.map((h) => (
                  <Link key={h.machineKey} to={fpMachinePath(h.machineKey)} className="fps-chip">
                    <span className="truncate">{h.machineName}</span>
                    <span className="fps-faint">· {branchOf(h.branch, h.serverName, locale)}</span>
                  </Link>
                ))}
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
};

// ── The status column ────────────────────────────────────────────────────────────────────────────

/** Problems, each with the one action that fixes it; the name opens that machine. */
export const IssueList = ({
  items,
  canOperate,
  canManage,
  pressing,
  onSync,
  onClock,
  onLink,
  showMachine = true,
  syncBar = true,
  now,
  t,
  locale,
}: {
  items: Attention[];
  canOperate: boolean;
  canManage: boolean;
  /** A press on its way to the API, by `kind:machineKey` (`usePresses`). */
  pressing: (key: string) => boolean;
  onSync: (m: ItFpMachineDto) => void;
  onClock: (m: ItFpMachineDto) => void;
  onLink: (s: ItFpServerDto) => void;
  showMachine?: boolean;
  /**
   * «Try again» shows its sync's bar under it, as «Sync now» does — except on the machine's own page,
   * where the bar under «Sync now» already says it (one bar, one announcement).
   */
  syncBar?: boolean;
  now: number;
  t: T;
  locale: Locale;
}): JSX.Element => (
  <ul className="-mx-2 space-y-0.5">
    {items.map((a) => {
      const m = a.machine;
      const fix =
        a.fix === 'clock' && m && canOperate ? (
          <FpsButton
            small
            icon={<HistoryIcon className="h-4 w-4" />}
            loading={pressing(`set_time:${m.key}`)}
            onClick={() => onClock(m)}
          >
            {t('it.fp.m.setClock')}
          </FpsButton>
        ) : a.fix === 'sync' && m && canOperate && m.serverOnline && m.role !== 'enroll' ? (
          syncBar ? (
            <SyncAction
              m={m}
              small
              pressing={pressing(`sync:${m.key}`)}
              onSync={() => onSync(m)}
              now={now}
              t={t}
              locale={locale}
              barClassName="w-44 max-w-full"
            >
              {t('it.fp.att.retry')}
            </SyncAction>
          ) : (
            <SyncButton m={m} small pressing={pressing(`sync:${m.key}`)} onSync={() => onSync(m)}>
              {t('it.fp.att.retry')}
            </SyncButton>
          )
        ) : a.fix === 'link' && a.server && canManage ? (
          <FpsButton
            small
            icon={<LinkIcon className="h-4 w-4" />}
            onClick={() => onLink(a.server as ItFpServerDto)}
          >
            {t('it.fp.net.link')}
          </FpsButton>
        ) : m && showMachine ? (
          <Link to={fpMachinePath(m.key)} className={LINK_BUTTON}>
            {t('it.fp.att.open')}
          </Link>
        ) : null;
      return (
        <li key={a.key} className="fps-issue" data-tone={a.tone}>
          <div className="min-w-0 flex-1">
            {showMachine && (
              <p className="truncate text-[13px] font-semibold">
                {m ? (
                  <Link to={fpMachinePath(m.key)} className="hover:underline">
                    {a.what}
                  </Link>
                ) : (
                  a.what
                )}
              </p>
            )}
            <p
              className={cn(
                'text-[12.5px] leading-snug',
                showMachine
                  ? 'fps-dim'
                  : a.tone === 'danger'
                    ? 'fps-bad font-medium'
                    : 'fps-wa font-medium',
              )}
            >
              {a.detail}
            </p>
          </div>
          {fix}
        </li>
      );
    })}
  </ul>
);

/** The whole network's state, what needs doing, and how full the machines are. */
export const FleetPanel = ({
  machines,
  live,
  lanesLive,
  lanes,
  people,
  admins,
  issues,
  issueList,
  summary = true,
  t,
  locale,
}: {
  machines: ItFpMachineDto[];
  live: number;
  lanesLive: number;
  lanes: number;
  people: number;
  admins: number;
  issues: number;
  issueList: ReactNode;
  /** false when the page's hero already says the state and the four numbers. */
  summary?: boolean;
  t: T;
  locale: Locale;
}): JSX.Element => {
  const fmt = (n: number) => formatNumber(n, locale);
  const total = machines.length;
  const mem = machines.reduce(
    (a, m) =>
      m.capacity
        ? {
            u: a.u + m.capacity.users,
            uc: a.uc + m.capacity.usersCap,
            f: a.f + m.capacity.fingers,
            fc: a.fc + m.capacity.fingersCap,
            r: a.r + m.capacity.records,
            rc: a.rc + m.capacity.recordsCap,
          }
        : a,
    { u: 0, uc: 0, f: 0, fc: 0, r: 0, rc: 0 },
  );
  if (!summary) {
    return (
      <div>
        <div className="fps-sec">
          <p className="fps-label mb-2">
            {t('it.fp.sig.needs')}
            {issues > 0 && (
              <>
                {' · '}
                <span className="fps-mono">{fmt(issues)}</span>
              </>
            )}
          </p>
          {issues > 0 ? (
            issueList
          ) : (
            <p className="fps-dim text-[14px]">
              {total === 0 ? t('it.fp.empty') : t('it.fp.sig.noNeeds')}
            </p>
          )}
        </div>
        {mem.uc > 0 && (
          <div className="fps-sec space-y-3.5">
            <p className="fps-label">{t('it.fp.sig.memory')}</p>
            <MemoryBar label={t('it.fp.cap.users')} used={mem.u} cap={mem.uc} locale={locale} />
            <MemoryBar label={t('it.fp.cap.fingers')} used={mem.f} cap={mem.fc} locale={locale} />
            <MemoryBar label={t('it.fp.cap.records')} used={mem.r} cap={mem.rc} locale={locale} />
          </div>
        )}
      </div>
    );
  }
  return (
    <div>
      <div className="fps-sec">
        <p className="fps-label">{t('it.fp.sig.status')}</p>
        <p className="mt-1.5 text-[20px] font-semibold leading-tight">
          {total === 0
            ? t('it.fp.empty')
            : issues === 0
              ? t('it.fp.hero.allGood')
              : t('it.fp.hero.issues', { n: fmt(issues) })}
        </p>
      </div>
      <div className="fps-cells">
        <div>
          <p className="fps-label">{t('it.fp.sig.machinesLive')}</p>
          <p className="fps-big mt-2" dir="ltr">
            <span
              className={
                live === total && total > 0
                  ? 'fps-ok'
                  : live === 0 && total > 0
                    ? 'fps-bad'
                    : undefined
              }
            >
              <CountUp value={live} format={fmt} />
            </span>
            <span className="fps-faint text-[1rem]">/{fmt(total)}</span>
          </p>
        </div>
        <div>
          <p className="fps-label">{t('it.fp.sig.branchesLive')}</p>
          <p className="fps-big mt-2" dir="ltr">
            <CountUp value={lanesLive} format={fmt} />
            <span className="fps-faint text-[1rem]">/{fmt(lanes)}</span>
          </p>
        </div>
        <div>
          <p className="fps-label">{t('it.fp.sig.people')}</p>
          <p className="fps-big mt-2">
            <CountUp value={people} format={fmt} />
          </p>
        </div>
        <div>
          <p className="fps-label">{t('it.fp.sig.admins')}</p>
          <p className="fps-big mt-2">
            <CountUp value={admins} format={fmt} />
          </p>
        </div>
      </div>
      {issues > 0 && (
        <div className="fps-sec">
          <p className="fps-label mb-2">
            {t('it.fp.sig.needs')} · <span className="fps-mono">{fmt(issues)}</span>
          </p>
          {issueList}
        </div>
      )}
      {mem.uc > 0 && (
        <div className="fps-sec space-y-3.5">
          <p className="fps-label">{t('it.fp.sig.memory')}</p>
          <MemoryBar label={t('it.fp.cap.users')} used={mem.u} cap={mem.uc} locale={locale} />
          <MemoryBar label={t('it.fp.cap.fingers')} used={mem.f} cap={mem.fc} locale={locale} />
          <MemoryBar label={t('it.fp.cap.records')} used={mem.r} cap={mem.rc} locale={locale} />
        </div>
      )}
    </div>
  );
};

/** The four numbers under the hero's headline: machines and branches answering, people, admins. */
export const FleetNumbers = ({
  live,
  total,
  lanesLive,
  lanes,
  people,
  admins,
  t,
  locale,
}: {
  live: number;
  total: number;
  lanesLive: number;
  lanes: number;
  people: number;
  admins: number;
  t: T;
  locale: Locale;
}): JSX.Element => {
  const fmt = (n: number) => formatNumber(n, locale);
  return (
    <div className="fps-cells" data-hero="">
      <div>
        <p className="fps-label">{t('it.fp.sig.machinesLive')}</p>
        <p className="fps-big mt-2" dir="ltr">
          <span
            className={
              live === total && total > 0
                ? 'fps-ok'
                : live === 0 && total > 0
                  ? 'fps-bad'
                  : undefined
            }
          >
            <CountUp value={live} format={fmt} />
          </span>
          <span className="fps-faint text-[1rem]">/{fmt(total)}</span>
        </p>
      </div>
      <div>
        <p className="fps-label">{t('it.fp.sig.branchesLive')}</p>
        <p className="fps-big mt-2" dir="ltr">
          <CountUp value={lanesLive} format={fmt} />
          <span className="fps-faint text-[1rem]">/{fmt(lanes)}</span>
        </p>
      </div>
      <div>
        <p className="fps-label">{t('it.fp.sig.people')}</p>
        <p className="fps-big mt-2">
          <CountUp value={people} format={fmt} />
        </p>
      </div>
      <div>
        <p className="fps-label">{t('it.fp.sig.admins')}</p>
        <p className="fps-big mt-2">
          <CountUp value={admins} format={fmt} />
        </p>
      </div>
    </div>
  );
};

// ── The log ──────────────────────────────────────────────────────────────────────────────────────

type LogTone = 'ok' | 'bad' | 'busy' | 'off';
const LOG_TONE: Record<string, LogTone> = {
  succeeded: 'ok',
  done: 'ok',
  failed: 'bad',
  cancelled: 'off',
  expired: 'off',
};
const LOG_ICON: Record<LogTone, typeof CheckIcon> = {
  ok: CheckIcon,
  bad: AlertIcon,
  busy: HistoryIcon,
  off: CloseIcon,
};

/** How long ago, in words; the exact time stays on hover. */
const agoOf = (iso: string, now: number, t: T, locale: Locale): string => {
  const at = new Date(iso).getTime();
  if (Number.isNaN(at)) return '';
  const s = Math.max(0, Math.round((now - at) / 1000));
  if (s < 60) return t('it.fp.net.secondsAgo', { n: formatNumber(s, locale) });
  if (s < 3600) return t('it.fp.net.minutesAgo', { n: formatNumber(Math.round(s / 60), locale) });
  if (s < 86400) return t('it.fp.net.hoursAgo', { n: formatNumber(Math.round(s / 3600), locale) });
  return formatDateTime(iso, locale);
};

/** A branch server's own words, in the page's language where they are known. */
const noteOf = (message: string | null, t: T): string | null =>
  message !== null && /^could not reach the machine/iu.test(message)
    ? t('it.fp.act.unreachable')
    : message;

/** What was asked of the machines and how it went — newest first; a machine's name opens it. */
export const SignalLog = ({
  commands,
  transfers,
  limit = 8,
  t,
  locale,
}: {
  commands: ItFpCommandDto[];
  transfers: ItFpTransferDto[];
  limit?: number;
  t: T;
  locale: Locale;
}): JSX.Element => {
  const now = Date.now();
  const rows = [
    ...transfers.map((tr) => ({
      id: `t-${tr.id}`,
      at: tr.createdAt,
      what: t('it.fp.activity.transfer', {
        name: tr.personName ?? t('it.fp.idOf', { id: tr.userId }),
        from: tr.from.machineName,
        to: tr.to.machineName,
      }),
      machineKey: tr.to.machineKey,
      machine: null as string | null,
      status: tr.status as string,
      message: tr.message,
      by: tr.requestedBy.name,
    })),
    ...commands
      .filter((c) => c.transferId === null)
      .map((c) => ({
        id: `c-${c.id}`,
        at: c.createdAt,
        what: `${t(`it.fp.kind.${c.kind}`)}${c.userId ? ` · ${c.personName ?? ''} (${t('it.fp.idOf', { id: c.userId })})` : ''}`,
        machineKey: c.machineKey,
        machine: c.machineName as string | null,
        status: c.status as string,
        message: commandNote(c, t, locale),
        by: c.requestedBy.name,
      })),
  ]
    .sort((a, b) => b.at.localeCompare(a.at))
    .slice(0, limit);
  if (rows.length === 0) return <p className="fpa-empty">{t('it.fp.activity.none')}</p>;
  return (
    <ol className="fpa">
      {rows.map((r) => {
        const tone = LOG_TONE[r.status] ?? 'busy';
        const Icon = LOG_ICON[tone];
        const note = noteOf(r.message, t);
        return (
          <li key={r.id} data-t={tone}>
            <span className="fpa-dot" aria-hidden>
              <Icon />
            </span>
            <div className="min-w-0">
              <p className="fpa-what">
                <b>{r.what}</b>
                {r.machine && (
                  <>
                    {' · '}
                    {/* A branch server's own command (new machine, sync times) names no machine page. */}
                    {r.machineKey.endsWith(':new') ? (
                      <span>{r.machine}</span>
                    ) : (
                      <Link to={fpMachinePath(r.machineKey)}>{r.machine}</Link>
                    )}
                  </>
                )}
              </p>
              <p className="fpa-meta">
                <time dateTime={r.at} title={formatDateTime(r.at, locale)}>
                  {agoOf(r.at, now, t, locale)}
                </time>
                {r.by ? ` · ${r.by}` : ''}
              </p>
              {note && <p className="fpa-msg">{note}</p>}
            </div>
            <span className="fpa-pill" data-t={tone}>
              {t(`it.fp.status.${r.status}`)}
            </span>
          </li>
        );
      })}
    </ol>
  );
};

// ── A machine page's trail and tabs ──────────────────────────────────────────────────────────────

/** ECMS ── branch ── this machine, drawn as the line it is on the map, each step a way back. */
export const Lineage = ({
  steps,
  label,
}: {
  steps: { label: string; to?: string; wire?: StopState }[];
  label: string;
}): JSX.Element => (
  <nav aria-label={label}>
    <ol className="fps-lineage">
      {steps.map((s, i) => (
        <li key={`${String(i)}-${s.label}`} className="flex items-center gap-2">
          {i > 0 && <span className="fps-wire" data-s={s.wire} aria-hidden />}
          {s.to ? <Link to={s.to}>{s.label}</Link> : <span aria-current="page">{s.label}</span>}
        </li>
      ))}
    </ol>
  </nav>
);

/** Tabs: one Tab stop for the row, arrows move (mirrored in Arabic), Home / End jump. */
export const SignalTabs = <K extends string>({
  value,
  onChange,
  items,
  label,
  idBase,
}: {
  value: K;
  onChange: (v: K) => void;
  items: { id: K; label: string; count?: string }[];
  label: string;
  idBase: string;
}): JSX.Element => {
  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const i = items.findIndex((x) => x.id === value);
    const rtl = document.documentElement.dir === 'rtl';
    const step =
      e.key === 'ArrowRight' ? (rtl ? -1 : 1) : e.key === 'ArrowLeft' ? (rtl ? 1 : -1) : 0;
    const to =
      e.key === 'Home'
        ? 0
        : e.key === 'End'
          ? items.length - 1
          : step !== 0
            ? (i + step + items.length) % items.length
            : -1;
    const next = items[to];
    if (to < 0 || next === undefined) return;
    e.preventDefault();
    onChange(next.id);
    document.getElementById(tabId(idBase, next.id))?.focus();
  };
  return (
    <div className="fps-tabs" role="tablist" aria-label={label} onKeyDown={onKey}>
      {items.map((x) => {
        const on = x.id === value;
        return (
          <button
            key={x.id}
            id={tabId(idBase, x.id)}
            type="button"
            role="tab"
            className="fps-tab"
            aria-selected={on}
            aria-controls={panelId(idBase, x.id)}
            tabIndex={on ? 0 : -1}
            onClick={() => onChange(x.id)}
          >
            {x.label}
            {x.count !== undefined && (
              <span className="fps-mono fps-faint text-[11px]">{x.count}</span>
            )}
          </button>
        );
      })}
    </div>
  );
};
