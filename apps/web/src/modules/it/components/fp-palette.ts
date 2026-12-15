// The one set of colours every fingerprint page draws from: the network, one machine, the leavers
// check and the copy dialog. Nothing else in these pages writes a colour of its own.
//
//   --fp-br   ECMS indigo, light to deep. It is the light of the place: the sky behind the
//             network, surfaces and lines tinted with it, the main action, data on its way
//   status    --fp-ok working · --fp-warn needs watching · --fp-bad needs action
//   warm      lamplight in the windows of the 3D buildings only (terminal3d/props.ts)
//
// Each status has three shades of the one hue: the plain name for words, `-mark` for large figures
// (its soft box and line are mixed from that) and `-fill` for bars, rings and lamps. A status colour
// appears only where it reports a real state, never to decorate.
//
// The variables sit on the root (the pages' dialogs are drawn outside the page), and only while a
// page that loads `SignalStyles` is open.

/** The state lamps: the same green, amber and red on the 3D objects and on dark surfaces. */
export const LAMP = { ok: '#34d399', warn: '#fbbf24', bad: '#ff5d70', idle: '#94a3b8' } as const;

export const FP_PALETTE = `
:root{
  --fp-bg:#e6e9ff;--fp-s1:#fff;--fp-s2:#f7f8ff;--fp-line:#dde1fb;--fp-line2:#bfc6f3;
  --fp-ink:#14123f;--fp-mute:#4a4d7c;--fp-dim:#5c6090;--fp-idle:#9aa0c9;
  --fp-tint:rgba(79,70,229,.045);--fp-tint2:rgba(79,70,229,.09);--fp-track:rgba(79,70,229,.13);
  --fp-lift:0 18px 34px -22px rgba(67,56,202,.45);--fp-drop:rgba(49,46,129,.28);
  --fp-air:radial-gradient(1000px 520px at 85% -8%,rgba(129,140,248,.6),transparent 70%),radial-gradient(800px 620px at -6% 24%,rgba(165,180,252,.65),transparent 70%);
  --fp-sky:radial-gradient(620px 420px at 56% 52%,rgba(255,255,255,.95),transparent 72%),linear-gradient(180deg,#b9c2ff 0%,#dbe0ff 48%,#f4f5ff 100%);
  --fp-stage:radial-gradient(70% 55% at 50% 58%,rgba(255,255,255,.9),transparent),linear-gradient(180deg,#c3cbff,#e9ecff);--fp-stage-s:linear-gradient(180deg,#e3e7ff,#f7f8ff);
  --fp-br:rgb(var(--brand-500));--fp-br-ink:rgb(var(--brand-700));--fp-br-solid:rgb(var(--brand-600));--fp-br-press:rgb(var(--brand-700));
  --fp-ok:#046c4e;--fp-warn:#a14408;--fp-bad:#a1122f;
  --fp-ok-mark:#059669;--fp-warn-mark:#d46a00;--fp-bad-mark:#b5163a;
  --fp-hub:#fff;--fp-packet:#fff;
  --fp-ok-fill:#10b981;--fp-warn-fill:#f59e0b;--fp-bad-fill:#c41e3f}
.dark{
  --fp-bg:#0b0c2a;--fp-s1:#14163f;--fp-s2:#1a1d4f;--fp-line:#272b66;--fp-line2:#3b4190;
  --fp-ink:#f3f4ff;--fp-mute:#b6bbe6;--fp-dim:#9a9fd0;--fp-idle:#6b71a8;
  --fp-tint:rgba(129,140,248,.09);--fp-tint2:rgba(129,140,248,.17);--fp-track:rgba(165,180,252,.2);
  --fp-lift:0 22px 40px -22px rgba(0,0,0,.8);--fp-drop:rgba(0,0,10,.55);
  --fp-air:radial-gradient(1000px 560px at 85% -8%,rgba(79,70,229,.5),transparent 70%),radial-gradient(800px 620px at -6% 26%,rgba(67,56,202,.42),transparent 70%);
  --fp-sky:radial-gradient(560px 400px at 56% 52%,rgba(99,102,241,.55),transparent 72%),linear-gradient(180deg,#0f1036 0%,#1d1f63 60%,#2a2b84 100%);
  --fp-stage:radial-gradient(70% 60% at 50% 60%,rgba(129,140,248,.45),transparent),linear-gradient(180deg,#1b1d58,#23256f);--fp-stage-s:linear-gradient(180deg,#24276b,#1a1d4f);
  --fp-br:rgb(var(--brand-400));--fp-br-ink:rgb(var(--brand-300));--fp-br-solid:rgb(var(--brand-600));--fp-br-press:rgb(var(--brand-500));
  --fp-ok:${LAMP.ok};--fp-warn:${LAMP.warn};--fp-bad:${LAMP.bad};
  --fp-ok-mark:${LAMP.ok};--fp-warn-mark:${LAMP.warn};--fp-bad-mark:${LAMP.bad};
  --fp-hub:#eef0ff;--fp-packet:#fff;
  --fp-ok-fill:${LAMP.ok};--fp-warn-fill:${LAMP.warn};--fp-bad-fill:#e0314d}
:root,.dark{
  --fp-cta:linear-gradient(160deg,#585aec,rgb(var(--brand-700)));--fp-cta-glow:0 12px 26px -10px rgb(var(--brand-600)/.75);
  --fp-fill:linear-gradient(90deg,rgb(var(--brand-400)),rgb(var(--brand-600)));
  --fp-br-soft:color-mix(in srgb,var(--fp-br) 13%,transparent);--fp-br-line:color-mix(in srgb,var(--fp-br) 45%,transparent);
  /* A status is said by its lamp and its word. The box behind it stays the page's own colour: a red
     tint at any strength turns pink. */
  --fp-ok-soft:var(--fp-s1);--fp-ok-line:var(--fp-line2);--fp-warn-soft:var(--fp-s1);--fp-warn-line:var(--fp-line2);
  --fp-bad-soft:var(--fp-s1);--fp-bad-line:var(--fp-line2);--fp-danger:#b5163a;--fp-danger-press:#930f2e}
/* The app's shared parts (buttons, inputs, tables, dialogs) take their greys from these variables, so
   inside these pages they carry the same indigo tint as everything else. */
.fpo,[role=dialog]{--slate-50:247 248 255;--slate-100:238 240 255;--slate-200:221 225 251;--slate-300:191 198 243;--slate-400:138 144 191;--slate-500:92 96 144;--slate-600:74 77 124;--slate-700:53 56 106;--slate-800:35 37 86;--slate-900:20 18 63;--slate-950:11 12 42}
:is(.fpo,[role=dialog]) .bg-red-600{background-color:var(--fp-danger)}:is(.fpo,[role=dialog]) .hover\\:bg-red-700:hover{background-color:var(--fp-danger-press)}
:is(.fpo,[role=dialog]) .disabled\\:bg-red-400:disabled{background-color:var(--fp-danger);opacity:.45}
:is(.fpo,[role=dialog]) .text-red-600{color:var(--fp-bad)}:is(.fpo,[role=dialog]) .hover\\:bg-red-50:hover{background-color:var(--fp-tint2)}
.dark .fpo,.dark [role=dialog]{--slate-50:247 248 255;--slate-100:243 244 255;--slate-200:214 217 247;--slate-300:182 187 230;--slate-400:154 159 208;--slate-500:125 131 184;--slate-600:69 75 154;--slate-700:47 52 120;--slate-800:31 34 89;--slate-900:20 22 63;--slate-950:11 12 42}
/* The same set as classes, for parts laid out with utility classes: words, a soft box, a filled mark. */
.fp-ok{color:var(--fp-ok)}.fp-warn{color:var(--fp-warn)}.fp-bad{color:var(--fp-bad)}.fp-br{color:var(--fp-br-ink)}
.fp-box{color:var(--fp-mute);background:var(--fp-tint2);border-color:var(--fp-line2)}
.fp-box[data-t=ok]{color:var(--fp-ok);background:var(--fp-ok-soft);border-color:var(--fp-ok-line)}
.fp-box[data-t=warn]{color:var(--fp-warn);background:var(--fp-warn-soft);border-color:var(--fp-warn-line)}
.fp-box[data-t=bad]{color:var(--fp-bad);background:var(--fp-bad-soft);border-color:var(--fp-bad-line)}
.fp-box[data-t=br]{color:var(--fp-br-ink);background:var(--fp-br-soft);border-color:var(--fp-br-line)}
.fp-mark{background:var(--fp-track)}
.fp-mark[data-t=ok]{background:var(--fp-ok-fill)}.fp-mark[data-t=warn]{background:var(--fp-warn-fill)}.fp-mark[data-t=bad]{background:var(--fp-bad-fill)}.fp-mark[data-t=br]{background:var(--fp-fill)}
/* Something to pick: accent when picked, accent edge on the way there. */
.fp-pick{border-color:var(--fp-line2)}
.fp-pick:hover:not(:disabled){border-color:var(--fp-br-line);background:var(--fp-tint)}
.fp-pick[aria-checked=true],.fp-pick[data-on=true]{border-color:var(--fp-br);background:var(--fp-br-soft);box-shadow:0 0 0 1px var(--fp-br)}
.fp-tick{border-color:var(--fp-line2)}.fp-tick[data-on=true]{border-color:var(--fp-br-solid);background:var(--fp-br-solid)}
`;
