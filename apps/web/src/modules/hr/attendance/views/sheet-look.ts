// The look of «الحضور اليومي»: when people came, as a wave, and under it the people. The class names are
// the page's own (`ds-`, `aw-` the wave, `pr-` a row, `pc-` a punch card).
export const SHEET_CSS = `
.fpo.ds{display:flex;flex:1 1 auto;flex-direction:column;gap:16px;padding:0;background:none;overflow:visible;
  --att-sheet:var(--fp-s1);--att-sheet-2:var(--fp-tint2);--att-line:var(--fp-line);--att-line-strong:var(--fp-line2);
  --att-ink:var(--fp-ink);--att-ink-2:var(--fp-mute);--att-ink-3:var(--fp-mute);
  --att-accent:var(--fp-br-ink);--att-accent-soft:var(--fp-br-soft);
  --att-ok:var(--fp-ok);--att-warn:var(--fp-warn);--att-bad:var(--fp-bad);--att-early:var(--fp-warn);--att-info:var(--fp-br-ink);--att-muted:var(--fp-idle);
  --att-ok-soft:var(--fp-tint);--att-warn-soft:var(--fp-tint);--att-bad-soft:var(--fp-tint);--att-info-soft:var(--fp-tint);--att-muted-soft:var(--fp-tint)}
.fpo.ds{--ln:color-mix(in srgb,var(--fp-ink) 13%,transparent);--ln2:color-mix(in srgb,var(--fp-ink) 32%,transparent);
  --tint:color-mix(in srgb,var(--fp-ink) 4%,transparent);--tint2:color-mix(in srgb,var(--fp-ink) 8%,transparent);
  --mute:color-mix(in srgb,var(--fp-ink) 68%,var(--fp-s1));--fp-mute:var(--mute)}
.fpo.ds::before{display:none}
.ds [data-tone]{color:var(--ink)}.ds [data-tone=warn]{color:var(--fp-warn)}.ds [data-tone=bad]{color:var(--fp-bad)}.ds [data-tone=muted]{color:var(--mute)}

/* The day: how many came, and when. */
.fpo.ds{--st-ok:#12805c;--st-late:#e2711d;--st-done:#7a55d1;--st-early:#a37a08;--st-scan:#2f72bd;--st-absent:#c62f45;--st-leave:#147c86;--st-plain:#767da3}
.dark .fpo.ds{--st-ok:#2fa37a;--st-late:#d9742c;--st-done:#a688f0;--st-early:#c79c1c;--st-scan:#5b9ce6;--st-absent:#e85a6d;--st-leave:#36aab5;--st-plain:#949ac2}
.ds-stage{--ink:#fff;--mute:#c9caf0;--tint2:rgba(255,255,255,.14);--ln2:rgba(255,255,255,.4);--floor:#1a1849;--sea-ok:#4fd1a1;--sea-late:#ff9a4d;--sea-done:#b79cff;
  position:relative;display:flex;flex-direction:column;min-height:492px;border-radius:24px;--card:#24225f;background:var(--card);color:#fff}
/* In dark, ECMS's own greys: the page's surfaces are its cards, and its main button is the brand's. The
   fingerprint pages' set (fp-palette.ts) tints them indigo, and the dialogs open over this page with them. */
html.dark .fpo.ds,html.dark [role=dialog]{--slate-50:248 250 252;--slate-100:241 245 249;--slate-200:226 232 240;--slate-300:203 213 225;--slate-400:148 163 184;--slate-500:100 116 139;--slate-600:71 85 105;--slate-700:51 65 85;--slate-800:30 41 59;--slate-900:15 23 42;--slate-950:2 6 23}
html.dark .fpo.ds{--fp-s1:rgb(var(--slate-900));--fp-s2:rgb(var(--slate-800));--fp-line:rgb(var(--slate-800));--fp-line2:rgb(var(--slate-700));
  --fp-ink:rgb(var(--slate-100));--fp-idle:rgb(var(--slate-500));--ln:rgb(var(--slate-800));--ln2:rgb(var(--slate-700));--mute:rgb(var(--slate-400));
  --tint:rgb(var(--slate-800)/.45);--tint2:rgb(var(--slate-800));--fp-tint:var(--tint);--fp-tint2:var(--tint2);--st-plain:rgb(var(--slate-400))}
.dark .ds-stage{--card:rgb(var(--slate-900));--floor:rgb(var(--slate-900));--ink:rgb(var(--slate-100));--mute:rgb(var(--slate-400));--tint2:rgb(var(--slate-800));--ln2:rgb(var(--slate-700));
  color:var(--ink);box-shadow:inset 0 0 0 1px rgb(var(--slate-800))}
.dark .aw-floor{border-top:1px solid rgb(var(--slate-700));background:none}
.dark :is(.aw-scale span,.aw-floor div>span:not([data-start=true])){color:rgb(var(--slate-400))}.dark .aw-scale span{border-color:rgb(var(--slate-800))}
.dark .aw-floor i{border-color:rgb(var(--slate-500))}
.dark .aw-tip{background:rgb(var(--slate-800));color:rgb(var(--slate-100));box-shadow:0 0 0 1px rgb(var(--slate-600)),0 12px 28px -8px #000}
.ds-stage [role=menu]{--ink:var(--fp-ink);--tint2:color-mix(in srgb,var(--fp-ink) 8%,transparent);--mute:color-mix(in srgb,var(--fp-ink) 68%,var(--fp-s1))}
.ds-top{position:relative;z-index:4;display:flex;flex-wrap:wrap;align-items:center;gap:8px 20px;padding:22px 32px 0}
.ds-day{display:inline-flex;align-items:center;max-width:100%}
.ds-step{flex:none;display:grid;place-items:center;width:40px;height:40px;border-radius:50%;color:var(--mute)}
.ds-step:hover{background:var(--tint2);color:var(--ink)}
.ds-date{position:relative;display:flex;align-items:center;justify-content:center;min-height:40px;padding-inline:8px;border-radius:8px;font-size:16.5px;font-weight:600;line-height:1.3;text-align:center}
.ds-date:hover{text-decoration:underline;text-decoration-thickness:1px;text-underline-offset:6px}
.ds-date:focus-within{outline:2px solid var(--br);outline-offset:1px}
.ds-date input{position:absolute;inset:0;width:100%;height:100%;opacity:0;cursor:pointer}
.ds-link{display:inline-flex;align-items:center;min-height:40px;padding:0 6px;font-size:14.5px;font-weight:600;color:inherit;text-decoration:underline;text-underline-offset:5px;white-space:nowrap}
.ds-say{position:relative;z-index:2;align-self:flex-end;display:flex;align-items:flex-end;gap:16px;margin:14px 32px 0;font-size:18px;font-weight:600;line-height:1.5;text-align:start}
.ds-say b{font-size:clamp(80px,7.6vw,112px);font-weight:800;line-height:1;letter-spacing:-.04em;font-variant-numeric:tabular-nums}
.ds-say span{padding-bottom:7px}.ds-say strong{display:block;font-size:24px;font-weight:800;line-height:1.3}
/* One person: who, how their day stands, and its times, where the graph would be. */
.ds-stage:has(.d1){min-height:0}
.d1{padding:26px 32px 32px}
.d1-who{display:flex;flex-wrap:wrap;align-items:center;gap:12px 16px}.d1-who>div{min-width:0;flex:1 1 200px}
.d1-who b{display:block;font-size:24px;font-weight:800;line-height:1.4}.d1-who small{font-size:15px;line-height:1.5;color:var(--mute)}
.d1-who em{display:flex;align-items:center;gap:10px;font-size:18px;font-style:normal;font-weight:700}
.d1-who i{width:12px;height:12px;border-radius:50%;background:var(--lamp)}
.d1 dl{display:flex;flex-wrap:wrap;gap:20px 64px;margin-top:26px}
.d1 dt{font-size:15px;color:var(--mute)}.d1 .ds-by[data-by]{color:var(--mute)}
.d1-who>span *{color:var(--ink)}.d1-who>span>*{background:var(--tint2)}
.d1 dd{font-size:44px;font-weight:800;line-height:1.25;font-variant-numeric:tabular-nums}.d1 dd[data-empty=true]{color:var(--mute)}
.ds-say[aria-pressed=false]:hover{text-decoration:underline;text-underline-offset:6px}
/* The wave. Its shape reaches the card's edges; the times and the presses keep to the padding. */
.aw{--h:252px;--pad:42px;--side:1;margin-top:auto}[dir=rtl] .aw{--side:-1}
.aw [data-kind=onTime]{--c:var(--sea-ok)}.aw [data-kind=late]{--c:var(--sea-late)}.aw [data-kind=lateDone]{--c:var(--sea-done)}
.aw-plot{position:relative;height:var(--h);margin-inline:var(--pad)}
.aw-sea{position:absolute;inset:0 calc(var(--pad)*-1);overflow:hidden;padding-inline:var(--pad);transform:scaleX(var(--side))}
/* A line at nothing lies just under the edge. It comes up once, moved whole, which costs the browser no redrawing. */
.aw-sea svg{display:block;width:100%;height:calc(100% + 2px);overflow:visible;animation:aw-rise .5s cubic-bezier(.2,.75,.2,1) both}
@keyframes aw-rise{from{transform:translateY(100%)}}
.aw-sea path{transition:d .35s cubic-bezier(.2,.75,.2,1),opacity .2s}.aw-sea stop{stop-color:var(--c)}
.aw-sea .aw-line{fill:none;stroke:var(--c);stroke-width:3px;stroke-linejoin:round;stroke-linecap:round;vector-effect:non-scaling-stroke}
/* How many: a light line across at each round count, and the count at its start. */
.aw-scale span{position:absolute;inset-inline:0;bottom:calc(var(--y)*100%);border-bottom:1px solid rgba(255,255,255,.13);pointer-events:none;font-size:13px;font-weight:600;line-height:0;color:#c9caf0;font-variant-numeric:tabular-nums;text-indent:calc(var(--pad)*-1 + 14px)}
.aw[data-came=true] .aw-sea path{opacity:.4}
.aw-plot>button{position:absolute;inset-block:0;inset-inline-start:calc(var(--x)*100% - var(--one)/2);width:var(--one)}
/* The time under the pointer: a line up to the wave, and a point on it. */
.aw-plot>button::before,.aw-plot>button::after{content:"";position:absolute;inset-inline-start:50%;opacity:0;transform:translateX(calc(-50%*var(--side)));transition:opacity .12s}
.aw-plot>button::before{bottom:0;width:3px;height:calc(var(--y)*100%);background:#fff}
.aw-plot>button::after{bottom:calc(var(--y)*100% - 9px);width:18px;height:18px;border:4px solid #fff;border-radius:50%;background:var(--card)}
.aw-plot>button:is(:hover,:focus-visible,[aria-pressed=true])::before,.aw-plot>button:is(:hover,:focus-visible,[aria-pressed=true])::after{opacity:1}
.aw-plot>button:focus-visible{outline:none!important}
.aw-tip{position:absolute;z-index:6;bottom:calc(var(--y)*100% + 20px);inset-inline-start:50%;display:none;gap:2px;width:max-content;padding:9px 14px;border-radius:12px;background:#fff;color:#14123f;font-size:14px;line-height:1.55;text-align:start;pointer-events:none;transform:translateX(calc(var(--x)*-100%*var(--side)));box-shadow:0 12px 28px -8px rgba(8,6,40,.6)}
.aw-tip>b{font-size:15px;font-weight:800}.aw-tip>span{display:flex;align-items:center;gap:7px}
.aw-tip i{width:10px;height:10px;border-radius:50%;background:var(--c)}
.aw-plot>button:is(:hover,:focus-visible,[aria-pressed=true]) .aw-tip{display:grid}
.aw-plot:has(>button:hover)>button[aria-pressed=true]:not(:hover) .aw-tip{display:none}
.aw-plot>button:is(:hover,:focus-visible){z-index:3}
.aw-floor{height:70px;padding-inline:var(--pad);border-radius:0 0 24px 24px;background:var(--floor)}
.aw-floor>div{position:relative;height:100%}
.aw-floor[data-low=true]{height:90px}
.aw-floor div>span{position:absolute;top:11px;inset-inline-start:calc(var(--x)*100%);transform:translateX(calc(var(--x)*-100%*var(--side)));font-size:14px;font-weight:600;line-height:1.5;color:#dcdcf7;white-space:nowrap}
/* A cut in the time, where nobody came for hours. */
.aw-floor div>span[data-start]{text-align:center}.aw-floor div>span[data-edge=start]{text-align:start}.aw-floor div>span[data-edge=end]{text-align:end}
.aw-floor div>span[data-start=true]{font-size:15px;font-weight:800;color:var(--ink)}.aw-floor small{display:block;font-size:13px;font-weight:600;color:var(--mute)}.aw-floor [data-low=true] small{padding-top:19px}
.aw-floor i{position:absolute;top:-7px;inset-inline-start:calc(var(--x)*100% - 5px);width:11px;height:14px;border-inline:2px solid #dcdcf7;background:var(--floor);transform:skewX(-18deg)}
/* The same graph for people who have no time to draw: a column to a branch, named on the floor. */
.pb{position:relative}.pb::after{content:"";position:absolute;inset:var(--h) 0 0;border-radius:0 0 24px 24px;background:var(--floor)}
.dark .pb::after{border-top:1px solid rgb(var(--slate-700));background:none}
.pb-columns{position:relative;z-index:1;display:grid;grid-auto-flow:column;grid-auto-columns:minmax(0,1fr);margin-top:calc(var(--h)*-1);padding-inline:var(--pad)}
.pb-columns>*{display:grid;grid-template-rows:var(--h) auto;justify-items:center;min-width:0;padding-inline:4px;text-align:center}
.pb-columns i{position:relative;align-self:end;width:min(92px,72%);height:calc(var(--y)*100%);border-top:3px solid var(--c);border-radius:8px 8px 0 0;background:linear-gradient(color-mix(in srgb,var(--c) 85%,transparent),color-mix(in srgb,var(--c) 22%,transparent));font-style:normal;transform-origin:50% 100%;animation:pb-grow .5s cubic-bezier(.2,.75,.2,1) both}
@keyframes pb-grow{from{transform:scaleY(0)}}
.pb-columns b{position:absolute;inset:-42px 0 auto;font-size:26px;font-weight:800;line-height:1.3;color:var(--ink);font-variant-numeric:tabular-nums}
.pb-columns span{padding:11px 0 14px;font-size:15px;font-weight:700;line-height:1.4;color:var(--ink)}
.pb-columns small{display:block;font-size:13px;font-weight:600;color:var(--mute)}
.pb-columns>button:is(:hover,:focus-visible) i{background:var(--c)}.pb-columns>button:is(:hover,:focus-visible) span{text-decoration:underline;text-underline-offset:5px}
.pb>p{position:relative;z-index:1;padding:0 var(--pad) 14px;color:var(--mute);font-size:14px}
.aw-none{padding:52px 32px 64px;text-align:center;font-size:16px;color:var(--mute)}
.ds-tabs{display:flex;flex-wrap:wrap;gap:10px}
.ds-tabs button{display:inline-flex;align-items:center;gap:10px;height:50px;padding:0 18px;border-radius:14px;font-size:15.5px;font-weight:600;background:var(--p1);box-shadow:inset 0 0 0 1px var(--ln)}
.ds-tabs button:hover{box-shadow:inset 0 0 0 2px var(--ln2)}
.ds-tabs button[aria-pressed=true]{background:#24225f;color:#fff;box-shadow:none}
.dark .ds-tabs button[aria-pressed=true]{background:rgb(var(--brand-600))}
.ds-tabs i{width:12px;height:12px;border-radius:50%}.ds-tabs button[aria-pressed=true] i{box-shadow:0 0 0 2px #fff}
.ds-tabs b{font-size:20px;font-weight:800;font-variant-numeric:tabular-nums}
@media (prefers-reduced-motion:reduce){.aw-sea svg,.pb i{animation:none}.aw-sea path{transition:none}}
.ds-btn{display:inline-flex;align-items:center;gap:9px;height:42px;padding:0 16px;border:1px solid var(--ln2);border-radius:10px;background:var(--tint2);color:var(--ink);font-size:14.5px;font-weight:700;white-space:nowrap;transition:border-color .15s}
.ds-btn:hover{border-color:currentColor}.ds-btn svg{flex:none;opacity:.8}
.ds-hours{margin-inline-start:auto}.ds-hours+.ds-export{margin-inline-start:0}
.ds-export{margin-inline-start:auto;position:relative;z-index:5}
.ds-export>div>button{height:42px;padding:0 16px;gap:9px;border-radius:10px;border:0;background:#fff;color:#24225f!important;font-size:14.5px;font-weight:700}
.ds-export>div>button:hover{background:#dfe0ff}
.dark .ds-export>div>button{background:rgb(var(--brand-600));color:#fff!important}.dark .ds-export>div>button:hover{background:rgb(var(--brand-500))}
.ds-export [role=menu]{color:var(--ink);border-radius:6px}
.ds-export[aria-busy=true]{opacity:.55;pointer-events:none}
.ds-export [role=menuitem]{display:grid;gap:2px;min-width:290px;padding:10px 12px;border-radius:4px;text-align:start}
.ds-export [role=menuitem]:hover{background:var(--tint2)}
.ds-export [role=menuitem] b{font-size:14.5px;font-weight:700}
.ds-export [role=menuitem] small{font-size:13px;line-height:1.6;color:var(--mute)}

/* Search, branch, section, method: one row, each with its name above it. */
.ds-filters{display:flex;flex-wrap:wrap;align-items:end;gap:12px;padding:6px 2px 4px}
.ds-filters>*{flex:1 1 150px;min-width:0}.ds-filters>.ds-find{flex:1.5 1 200px}.ds-filters>:last-child{flex:0 0 auto}
.ds-list{display:flex;flex-wrap:wrap;align-items:center;gap:10px 14px;padding:18px 2px 12px}
.ds-list h2{font-size:21px;font-weight:800;line-height:1.3;margin-inline-end:auto}.ds-list h2 b{margin-inline-start:4px;color:var(--mute);font-variant-numeric:tabular-nums}
.ds-sheet{border-radius:0!important;border:0!important;background:none!important;box-shadow:none!important;container-type:inline-size}
.ds-field{position:relative;display:grid;gap:6px;min-width:0}
.ds-field>span{font-size:13px;font-weight:600;color:var(--mute)}
.ds-field button[aria-haspopup=listbox]{border-color:var(--ln2)!important}
.ds-field button[aria-haspopup=listbox],.ds-find input{height:44px!important;border-radius:6px;font-size:14.5px}
.ds-find input{border:1px solid var(--ln2);background:var(--p1);color:var(--ink);padding-inline-start:40px}
.ds-find input::placeholder{color:var(--mute)}
.ds-find input:focus{border-color:var(--br);box-shadow:0 0 0 3px color-mix(in srgb,var(--br) 25%,transparent)}
.ds-find>svg{position:absolute;inset-inline-start:12px;bottom:12.5px;width:19px;height:19px;color:var(--mute);pointer-events:none}
.ds-order>div{height:44px;border-color:var(--ln2);border-radius:6px;background:var(--p1)}
.ds-order>div>.relative{flex:1;min-width:0}
.ds-order>div>.relative>button{width:100%;font-size:14.5px}
.ds-order>div>.relative>button>span:first-of-type{display:none}
.ds-order>div>.relative>button>span{flex:1;text-align:start;overflow:hidden;text-overflow:ellipsis}

.ds-seg{display:inline-flex;height:44px;padding:4px;border:1px solid var(--ln2);border-radius:8px;background:var(--p1)}
.ds-seg button{display:inline-flex;align-items:center;gap:7px;padding:0 13px;border-radius:5px;font-size:14px;font-weight:700;color:var(--mute);white-space:nowrap}
.ds-seg button:hover{color:var(--ink)}.ds-seg button[aria-pressed=true]{background:#2e2e74;color:#fff}
.dark .ds-seg button[aria-pressed=true]{background:rgb(var(--slate-700))}
.ds-seg svg{width:16px;height:16px}.ds-seg b{font-weight:800;font-variant-numeric:tabular-nums}
.ds-by{display:flex;flex-wrap:wrap;align-items:center;gap:1px 4px;font-size:13px;line-height:1.5;color:var(--mute)}
.ds-by svg{flex:none;width:14px;height:14px}
.ds-by>span{display:inline-flex;align-items:center;gap:2px;min-width:0}
.ds-by[data-by=mobile]{font-weight:600;color:var(--fp-br-ink)}

/* The people, one to a row. */
.pr-sheet{align-self:stretch;border:1px solid var(--ln);border-radius:16px;background:var(--p1);transition:opacity .2s}
.pr-sheet[data-stale=true]{opacity:.55}
.pr-head,.pr{display:grid;grid-template-columns:minmax(210px,1.7fr) minmax(112px,.95fr) minmax(112px,.95fr) 86px minmax(116px,1fr) 184px;align-items:center;gap:0 16px;padding-inline:20px 14px}
.pr-head{min-height:42px;font-size:13px;font-weight:600;color:var(--mute);border-bottom:1px solid var(--ln)}
.pr{position:relative;min-height:72px;padding-block:10px}
.pr+.pr{border-top:1px solid var(--ln)}
.pr:hover{background:var(--tint)}.pr:last-child{border-radius:0 0 15px 15px}
.pr:has([aria-expanded=true]){z-index:30}
.pr-face{flex:none;display:grid;padding:5px;border-radius:50%;background:radial-gradient(circle,var(--p1) 0 20.5px,transparent 21px),conic-gradient(var(--lamp) var(--done),color-mix(in srgb,var(--lamp) 24%,var(--p1)) 0)}
[dir=rtl] .pr-face{background:radial-gradient(circle,var(--p1) 0 20.5px,transparent 21px),conic-gradient(color-mix(in srgb,var(--lamp) 24%,var(--p1)) calc(100% - var(--done)),var(--lamp) 0)}
.pr-who{display:flex;align-items:center;gap:12px;min-width:0;text-align:start}
.pr-who::after{content:"";position:absolute;inset:0}
.pr-who:focus-visible{outline:none!important}.pr-who:focus-visible::after{outline:2px solid var(--br);outline-offset:-2px}
.pr-who>span:last-child{min-width:0}
.pr-who b{display:block;font-size:15.5px;font-weight:700;line-height:1.45;overflow-wrap:anywhere}
.pr-who small{display:block;font-size:13px;line-height:1.5;color:var(--mute)}
.pr-time b,.pr-hours b{font-size:18px;font-weight:800;line-height:1.4;white-space:nowrap;font-variant-numeric:tabular-nums}
.pr [data-empty=true] b{font-weight:400;color:var(--mute)}
.pr-hours bdi{display:block;width:max-content;font-size:13px;font-weight:700;color:var(--fp-warn)}
.pr-state em{display:flex;align-items:center;gap:8px;font-size:14px;font-style:normal;font-weight:700;line-height:1.45}
.pr-state em i{flex:none;width:10px;height:10px;border-radius:50%;background:var(--lamp);box-shadow:0 0 0 1px color-mix(in srgb,var(--lamp) 60%,#14123f 25%)}
.pr-state small{display:block;font-size:13px;color:var(--mute)}
/* What was written of an «أخرى» day can be long: three lines here, all of it in the pop-up. */
.pr-state small,.pc-foot small:not(.pc-done){display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:3;overflow:hidden;overflow-wrap:anywhere}
.pr-act{position:relative;z-index:1;display:flex;justify-content:flex-end;align-items:center;gap:4px}
.pr-act button{border-radius:8px;font-weight:600;white-space:nowrap}
@container (max-width:1020px){
  .pr-head{display:none}
  .pr{grid-template-columns:repeat(3,minmax(0,1fr));align-items:start;gap:12px 14px;padding:14px 18px}
  .pr-who{grid-column:1/-1}
  .pr-time::before,.pr-hours::before{content:attr(data-label);display:block;font-size:13px;color:var(--mute)}
  .pr-state{grid-column:1/3}.pr-act:empty{display:none}
}
@container (max-width:560px){.pr-state{grid-column:1/-1}.pr-act{grid-column:1/-1;justify-content:flex-start}}

/* The people: a rack of punch cards. */
.pc-rack{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(100%,268px),1fr));align-content:start;gap:18px 16px;padding:2px;transition:opacity .2s}
.pc-rack[data-stale=true]{opacity:.55}
.pc{position:relative;perspective:900px;filter:drop-shadow(0 1px 0 var(--ln2)) drop-shadow(0 12px 14px color-mix(in srgb,#14123f 13%,transparent))}
.pc:has([aria-expanded=true]){z-index:30}
.pc-card{position:relative;display:flex;flex-direction:column;height:100%;padding:18px 16px 12px;border-radius:12px;isolation:isolate;transform:rotateX(var(--rx,0deg)) rotateY(var(--ry,0deg));transition:transform .16s ease-out}
/* The lit window at the card's head, and the notch the clock reads it by. */
.pc-card::before{content:"";position:absolute;top:0;inset-inline-start:18px;width:46px;height:5px;border-radius:0 0 5px 5px;background:var(--lamp);box-shadow:0 0 0 1px color-mix(in srgb,var(--lamp) 60%,#14123f 25%)}
.pc-card::after{content:"";position:absolute;inset:0;z-index:-1;border-radius:12px;background:var(--p1);
  -webkit-mask:radial-gradient(circle 11px at 50% 0,transparent 96%,#000),linear-gradient(var(--cut),transparent 15px,#000 15.5px);-webkit-mask-composite:source-in;
  mask:radial-gradient(circle 11px at 50% 0,transparent 96%,#000),linear-gradient(var(--cut),transparent 15px,#000 15.5px);mask-composite:intersect}
.pc-card{--cut:225deg}[dir=rtl] .pc-card{--cut:135deg}
.pc-who{display:flex;align-items:center;gap:11px;min-width:0;text-align:start}
.pc-who::after{content:"";position:absolute;inset:0;border-radius:12px}
.pc-who:focus-visible{outline:none!important}.pc-who:focus-visible::after{outline:2px solid var(--br);outline-offset:2px}
.pc-who b{display:block;font-size:15.5px;font-weight:700;line-height:1.45;overflow-wrap:anywhere}
.pc-who small{display:block;font-size:13px;line-height:1.5;color:var(--mute)}
.pc-times{position:relative;display:grid;grid-template-columns:1fr 1fr;margin:14px 0 10px;border-block:1.5px dashed var(--ln2)}
.pc-times>div{padding:9px 0 10px}
.pc-times>div+div{padding-inline-start:14px;border-inline-start:1.5px dashed var(--ln2)}
.pc-times>div>span:first-child{display:block;font-size:13px;color:var(--mute)}
.pc-times b{display:block;font-size:23px;font-weight:800;line-height:1.35;letter-spacing:-.01em;font-variant-numeric:tabular-nums;white-space:nowrap}
.pc-times [data-empty=true] b{font-weight:400;color:var(--mute)}
.pc-stamp{position:absolute;inset-inline-end:2px;bottom:-9px;padding:2px 10px;border:2.5px solid currentColor;border-radius:6px;font-size:14.5px;font-style:normal;font-weight:800;line-height:1.5;white-space:nowrap;background:color-mix(in srgb,var(--p1) 86%,transparent);transform:rotate(-6deg);pointer-events:none}
.pc-stamp[data-at]{bottom:auto;top:5px;padding:0 6px;border-width:2px;font-size:13px;transform:rotate(-4deg)}.pc-stamp[data-at=in]{inset-inline-end:calc(50% + 6px)}.pc-stamp[data-at=out]{inset-inline-end:0}
.pc-stamp[data-tone=warn]{color:var(--fp-warn)}.pc-stamp[data-tone=bad]{color:var(--fp-bad);font-size:19px}.pc-stamp[data-tone=calm]{color:var(--fp-br-ink)}
.pc-foot{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:6px 10px;min-height:38px;margin-top:auto;padding-top:6px;font-size:13.5px;color:var(--mute)}
.pc-foot b{font-size:15px;color:var(--ink);font-variant-numeric:tabular-nums}
.pc-foot .pc-done{width:100%;font-size:13px}.pc-foot .pc-done b{font-size:inherit;color:var(--lamp)}
.pc-foot bdi[data-tone]{margin-inline:6px;color:var(--fp-warn);font-weight:700}
.pc-act{position:relative;z-index:1;display:flex;align-items:center;gap:4px;margin-inline-start:auto}
.pc-act button,.dsq-do button{border-radius:8px;font-weight:600}
.ds-fact{display:grid;justify-items:start;font-variant-numeric:tabular-nums}
.ds-fact b{font-size:15.5px;font-weight:600;line-height:1.45;white-space:nowrap}
.ds-fact[data-open=true] b{font-weight:400;color:var(--mute)}
.ds-fact small{font-size:13px;line-height:1.4;color:var(--mute)}
.ds-fact[data-tone=warn] small{color:inherit}.ds-fact small[data-tone=warn]{color:var(--fp-warn)}
.dsq-facts .ds-in b{color:var(--ink)}
@media (prefers-reduced-motion:reduce){.pc-card{transform:none}}
@media (max-width:640px){
  .d1{padding:16px 14px 20px}.d1 dl{gap:14px 28px;margin-top:16px}.d1 dd{font-size:30px}.d1-who b{font-size:20px}
  .ds-top{padding:16px 14px 0;gap:4px 10px}.ds-day{order:3;flex:1 0 100%;justify-content:space-between}
  .ds-stage{min-height:356px}.aw.pb{margin-top:40px;padding-top:0}.pb-columns>*{padding-inline:2px}.pb-columns span{font-size:12.5px}.pb-columns small{font-size:12px}.pb-columns b{inset:-32px 0 auto;font-size:20px}.ds-say{align-self:flex-start;margin:4px 16px 0;gap:10px;font-size:16px}.ds-say b{font-size:68px}
  .aw{--h:170px;--pad:30px}.aw{padding-top:40px}.aw-floor div>span,.aw-floor div>span[data-start=true]{font-size:12.5px;top:12px}.aw-floor small{font-size:12px}.ds-tabs{gap:8px}.ds-tabs button{height:44px;padding:0 12px;gap:7px;font-size:14px}.ds-tabs b{font-size:17px}
  .ds-top .fpo-h1{font-size:20px}.ds-btn{padding:0 12px}
  .ds-seg{justify-self:stretch}.ds-seg button{flex:1;justify-content:center;padding:0 8px}
  .ds-list .ds-order,.ds-list .ds-seg{flex:1 1 100%}
}
.ds-none{display:grid;justify-items:center;padding:52px 16px;text-align:center;font-size:15px;color:var(--mute)}
.ds-note{padding:0 2px 14px;font-size:13.5px;line-height:1.7;color:var(--fp-warn)}
.ds-foot{margin-top:auto;padding:16px 2px;font-size:14px}
/* One person, over the list. */
.fpo.ds.dsq{position:fixed;inset:0;z-index:50;display:grid;place-items:center;padding:16px;border-radius:0}
.dsq-shade{position:absolute;inset:0;background:rgba(2,6,23,.6);cursor:default}
.dsq-box{position:relative;display:flex;flex-direction:column;width:100%;max-width:760px;max-height:calc(100dvh - 32px);border-radius:18px;border:1px solid var(--ln2);background:var(--p1);overflow:hidden;box-shadow:0 30px 80px -20px rgba(2,6,23,.6)}
.dsq-top{display:flex;align-items:center;gap:16px;padding:20px 28px}
.dsq-top{color:#fff;background:#24225f}.dark .dsq-top{background:rgb(var(--slate-900))}
.dsq-top>div{flex:1;min-width:0}
.dsq-top h2{font-size:21px;font-weight:800;line-height:1.4;overflow-wrap:anywhere}
.dsq-top p{font-size:14.5px;line-height:1.6;color:#d5d8ff}.dark .dsq-top p{color:var(--mute)}
.dsq-x{flex:none;display:grid;place-items:center;width:40px;height:40px;border-radius:6px;color:var(--mute)}
.dsq-x:hover{background:var(--tint2);color:var(--ink)}
.dsq-top .dsq-x{color:#fff}.dsq-top .dsq-x:hover{background:rgba(255,255,255,.18)}
.dsq-top>:nth-last-child(3){background:#fff;color:#14123f}.dark .dsq-top>:nth-last-child(3){background:rgb(var(--slate-800));color:rgb(var(--slate-100))}
.dsq-body{overflow-y:auto;scrollbar-width:thin;scrollbar-color:var(--ln2) transparent;border-top:1px solid var(--ln)}
.dsq-body>section{padding:24px 28px}
.dsq-body>section+section{border-top:1px solid var(--ln)}
.dsq-line{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:12px 16px;margin-bottom:18px}
.dsq-state{display:inline-flex;align-items:center;gap:9px;padding:6px 14px;border-radius:99px;font-size:15px;font-weight:700;background:color-mix(in srgb,var(--lamp) 13%,var(--p1))}
.dsq-state::before{content:"";width:11px;height:11px;border-radius:50%;background:var(--lamp)}
.dsq-body h3{font-size:18px;font-weight:800;line-height:1.4}
.dsq-line h3 small{display:block;margin-top:2px;font-size:14.5px;font-weight:500;color:var(--mute)}
.dsq-facts{display:grid;grid-template-columns:repeat(3,1fr);gap:20px}
.dsq-facts>div>span:first-child{display:block;margin-bottom:4px;font-size:14.5px;color:var(--mute)}
.dsq-facts .ds-fact>b{font-size:26px;font-weight:800}
.dsq-facts .ds-fact>small{display:none}
.dsq-due{margin-top:10px;font-size:13.5px;color:var(--mute);overflow-wrap:anywhere}
.dsq-do{display:flex;flex-wrap:wrap;gap:10px;margin-top:20px}
.dsq-save{display:flex;gap:8px}
.dsq-save button{display:inline-flex;align-items:center;gap:8px;height:44px;padding:0 18px;border-radius:10px;font-size:14.5px;font-weight:700;box-shadow:inset 0 0 0 1px var(--ln2)}
.dsq-save button:first-child{background:#24225f;color:#fff;box-shadow:none}.dark .dsq-save button:first-child{background:rgb(var(--brand-600))}
.dsq-save button:hover{box-shadow:inset 0 0 0 2px var(--ln2)}.dsq-save button:first-child:hover{background:#38359a}.dark .dsq-save button:first-child:hover{background:rgb(var(--brand-500))}
.dsq-save button:disabled{opacity:.55}.dsq-save svg{width:17px;height:17px}
.dsq-error{margin-block:12px;font-size:14px;color:var(--fp-bad)}
.dsq-when{display:flex;flex-wrap:wrap;gap:12px 20px;margin-bottom:20px}
.dsq-when label{display:flex;align-items:center;gap:10px;font-size:15px;color:var(--mute)}
.dsq-when input{width:170px;height:46px;border-color:var(--ln2);border-radius:8px;font-size:15px}
.dsq-sums{display:grid;grid-auto-flow:column;grid-auto-columns:1fr;align-items:start;gap:16px;margin-bottom:12px;padding:18px 0;border-block:1px solid var(--ln)}
.dsq-sums span{display:block;font-size:14.5px;line-height:1.5;color:var(--mute)}
.dsq-sums b{font-size:30px;font-weight:800;line-height:1.3;font-variant-numeric:tabular-nums}
.dsq-sums small{display:block;font-size:14px;color:var(--mute)}
.dsq-sums [data-tone=warn] b{color:var(--fp-warn)}.dsq-sums [data-tone=bad] b{color:var(--fp-bad)}
.dsq-days{width:100%;border-collapse:collapse;font-size:15.5px;font-variant-numeric:tabular-nums}
.dsq-days th{padding:8px 0;padding-inline-end:12px;font-size:14px;font-weight:600;text-align:start;color:var(--mute)}
.dsq-days td{padding:14px 0;padding-inline-end:12px;border-top:1px solid var(--ln);line-height:1.5}
.dsq-days td:first-child{font-weight:700}.dsq-days td:nth-child(2),.dsq-days td:nth-child(3){white-space:nowrap}
.dsq-days td>span{display:inline-flex;align-items:center;gap:9px;font-weight:600}
.dsq-days td>span::before{content:"";flex:none;width:9px;height:9px;border-radius:50%;background:var(--lamp)}
.dsq-pin{display:inline-grid;place-items:center;width:28px;height:28px;margin-block:-4px;margin-inline-start:4px;vertical-align:middle;border-radius:8px;color:var(--br)}.dsq-pin svg{width:17px;height:17px}.dsq-pin:hover{background:color-mix(in srgb,var(--br) 14%,transparent)}
.dsq-days td small{display:block;margin-top:2px;font-size:13.5px;color:var(--mute);overflow-wrap:anywhere}
.dsq-days tr[data-quiet=true] td,.dsq-days tr[data-quiet=true] td>span{color:var(--mute);font-weight:500}
.dsq-foot{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:12px;padding:16px 28px;border-top:1px solid var(--ln);font-size:14.5px;color:var(--mute)}
.dsq-walk{display:flex;align-items:center;gap:4px}
.dsq-save{margin-inline-start:auto}
.dsq-box[data-lists=true]{max-width:640px}
.dsq-pick{display:grid;grid-template-columns:repeat(4,1fr);gap:10px;margin-top:14px}
.dsq-pick button{min-height:52px;padding:6px 8px;border-radius:10px;font-size:15px;font-weight:700;box-shadow:inset 0 0 0 1px var(--ln2)}
.dsq-pick button:hover{background:var(--tint)}
.dsq-pick button[aria-pressed=true]{background:#24225f;color:#fff;box-shadow:none}.dark .dsq-pick button[aria-pressed=true]{background:rgb(var(--brand-600))}
.dsq-pick+.dsq-when{margin:16px 0 0}
.dsq-where{display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:16px;margin-top:14px}
.dsq-where>div>span:first-child{display:block;margin-bottom:6px;font-size:14.5px;color:var(--mute)}
.dsq-get{flex:1;display:grid;grid-template-columns:1fr 1fr;gap:12px}
.dsq-get button{display:flex;align-items:center;gap:14px;padding:14px 18px;border-radius:12px;text-align:start;color:var(--ink);box-shadow:inset 0 0 0 1px var(--ln2)}
.dsq-get button:hover{background:var(--tint)}
.dsq-get button:first-child{background:#24225f;color:#fff;box-shadow:none}.dark .dsq-get button:first-child{background:rgb(var(--brand-600))}
.dsq-get button:first-child:hover{background:#38359a}.dark .dsq-get button:first-child:hover{background:rgb(var(--brand-500))}
.dsq-get button:disabled{opacity:.55}.dsq-get svg{flex:none;width:22px;height:22px}
.dsq-get b{display:block;font-size:16px;font-weight:800}.dsq-get small{display:block;margin-top:2px;font-size:13.5px;line-height:1.5}
@media (min-width:641px) and (min-height:680px){.dsq-box[data-lists=true],.dsq-box[data-lists=true] .dsq-body{overflow:visible}.dsq-box[data-lists=true] .dsq-top{border-radius:17px 17px 0 0}}
.dsq-walk button:disabled{opacity:.35}

@media (max-width:900px){.aw-floor [data-minor=true]{display:none}}
@media (max-width:640px){
  .ds-day{width:100%}.ds-date{flex:1;min-width:0}
  .ds-export>div>button{padding:0 12px}
  .ds-export [role=menu]{inset-inline:auto 0}
  .ds-filters{display:grid;grid-template-columns:repeat(2,minmax(0,1fr))}.ds-find,.ds-filters>:last-child{grid-column:1/-1}
  .fpo.ds.dsq{padding:0;place-items:end stretch}
  .dsq-box{max-height:94dvh;border-radius:10px 10px 0 0}
  .dsq-top,.dsq-body>section,.dsq-foot{padding-inline:18px}
  .dsq-facts{gap:12px}.dsq-facts .ds-fact>b{font-size:20px}.dsq-sums{gap:10px}.dsq-sums b{font-size:25px}.dsq-facts>div>span:first-child,.dsq-sums span,.dsq-sums small{font-size:13.5px}
  .dsq-line .ds-seg{flex:1 0 100%}.dsq-line .ds-seg button{padding:0 4px;font-size:13px}
  .dsq-when{gap:12px}.dsq-when label{flex:1;min-width:0;display:grid;gap:4px}.dsq-when input{width:100%;min-width:0;padding-inline:8px}
  .dsq-save{flex:1}.dsq-save button{flex:1;justify-content:center;padding:0 8px;white-space:nowrap}.dsq-foot{padding-block:12px}
  .aw-floor small span{display:none}
  .dsq-days{font-size:14.5px}.dsq-days td,.dsq-days th{padding-inline-end:8px}
  .dsq-box[data-lists=true]{overflow-y:auto}.dsq-box[data-lists=true]>*{flex:none}.dsq-box[data-lists=true] .dsq-body{overflow:visible}
  .dsq-pick{grid-template-columns:1fr 1fr}.dsq-get{grid-template-columns:1fr}.dsq-get button{padding:12px 16px}
}
`;
