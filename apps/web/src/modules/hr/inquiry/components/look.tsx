// The look of «استعلام عن أشخاص»: a lavender floor with a faint grid, white rounded panels standing on it and
// ECMS indigo for whatever can be pressed. Green, amber and red only ever say how somebody stands.
// The class names are the page's own (`iq-`), so nothing outside it is touched.
import { type MouseEvent, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import '@fontsource/cairo/400.css';
import '@fontsource/cairo/600.css';
import '@fontsource/cairo/700.css';
import { useT } from '../../../../platform/localization/useT';
import { GridIcon, MenuIcon } from '../../../../shared/ui/icons';
import { useLayoutPick, type LayoutPage } from './layout-pick';
import { PageContainer } from '../../../../platform/layout/PageContainer';

const CSS = `
.iq{--bg:#e6e9ff;--p:#fff;--ln:#dde1fb;--ln2:#bfc6f3;--ink:#0c0a2e;--mute:#2b2d5c;--tint:rgba(79,70,229,.05);--tint2:rgba(79,70,229,.1);--track:#dfe2f8;
  --br:rgb(var(--brand-600));--br-ink:rgb(var(--brand-700));--ok:#03543f;--warn:#7c3205;--bad:#8a0f28;--ok-f:#10b981;--warn-f:#f59e0b;--bad-f:#d3264a;--idle:#9aa0c9;
  --lift:0 18px 34px -22px rgba(67,56,202,.45);--drop:rgba(49,46,129,.28);
  --air:radial-gradient(1000px 520px at 85% -8%,rgba(129,140,248,.55),transparent 70%),radial-gradient(800px 620px at -6% 24%,rgba(165,180,252,.6),transparent 70%);
  --cta:linear-gradient(160deg,#585aec,rgb(var(--brand-700)));
  --slate-50:247 248 255;--slate-100:238 240 255;--slate-200:221 225 251;--slate-300:191 198 243;--slate-400:66 69 120;--slate-500:58 61 110;--slate-600:43 45 92;--slate-700:20 18 63;--slate-800:16 14 52;--slate-900:12 10 46;--slate-950:11 12 42;
  color:var(--ink);background:var(--air),var(--bg);border-radius:28px;padding:18px;position:relative;isolation:isolate;display:grid;gap:14px;grid-template-columns:minmax(0,1fr)}
.dark .iq{--bg:#0b0c2a;--p:#14163f;--ln:#272b66;--ln2:#3b4190;--ink:#f3f4ff;--mute:#b6bbe6;--tint:rgba(129,140,248,.09);--tint2:rgba(129,140,248,.18);--track:#2b2f6b;
  --br:rgb(var(--brand-400));--br-ink:rgb(var(--brand-300));--ok:#34d399;--warn:#fbbf24;--bad:#ff8093;--ok-f:#34d399;--warn-f:#fbbf24;--bad-f:#ff5d70;--idle:#6b71a8;
  --lift:0 22px 40px -22px rgba(0,0,0,.8);--drop:rgba(0,0,10,.55);
  --air:radial-gradient(1000px 560px at 85% -8%,rgba(79,70,229,.5),transparent 70%),radial-gradient(800px 620px at -6% 26%,rgba(67,56,202,.42),transparent 70%);
  --slate-100:243 244 255;--slate-200:214 217 247;--slate-300:182 187 230;--slate-400:154 159 208;--slate-500:125 131 184;--slate-600:69 75 154;--slate-700:47 52 120;--slate-800:31 34 89;--slate-900:20 22 63}
/* The shared fact rows are drawn small and thin; here they are read, not glanced at. */
.iq .text-xs{font-size:14px;line-height:1.6}
.iq .text-sm{font-size:15.5px;line-height:1.6}
.iq dt,.iq dd,.iq-where,.iq-code,.iq-stop p{font-weight:600}
[dir=rtl] .iq{font-family:Cairo,"Noto Sans Arabic",system-ui,sans-serif}
.iq::before{content:"";position:absolute;inset:0;z-index:-1;pointer-events:none;opacity:.5;border-radius:inherit;
  background-image:linear-gradient(var(--ln) 1px,transparent 1px),linear-gradient(90deg,var(--ln) 1px,transparent 1px);background-size:44px 44px;mask-image:linear-gradient(to bottom,#000,transparent 640px)}
.iq :is(a,button):focus-visible{outline:2px solid var(--br);outline-offset:2px}
.iq-panel{background:var(--p);border:1px solid var(--ln);border-radius:22px;box-shadow:var(--lift);min-width:0}
.iq-bar{display:flex;flex-wrap:wrap;align-items:center;gap:12px 16px;padding:2px 4px 4px}
.iq-h1{font-size:clamp(22px,2.4vw,30px);font-weight:800;line-height:1.3}
.iq-back{display:inline-flex;align-items:center;gap:8px;height:42px;padding-inline:14px 18px;border-radius:99px;border:1px solid var(--ln2);background:var(--p);font-size:14px;font-weight:700;transition:border-color .15s,color .15s}
.iq-back:hover{border-color:var(--br);color:var(--br-ink)}
.iq-back svg{width:18px;height:18px;transition:transform .2s}
.iq-back:hover svg{transform:translateX(-3px)}
[dir=rtl] .iq-back svg{transform:scaleX(-1)}
[dir=rtl] .iq-back:hover svg{transform:translateX(3px) scaleX(-1)}
.iq-cta{display:inline-flex;align-items:center;justify-content:center;gap:8px;height:42px;padding:0 20px;border-radius:14px;background:var(--cta);color:#fff;font-size:14px;font-weight:700;box-shadow:0 12px 26px -12px rgb(var(--brand-600)/.8);transition:transform .15s}
.iq-cta:hover{transform:translateY(-1px)}

/* One search box, the first thing on the page. */
.iq-search input{height:58px;border-radius:20px;border:1px solid var(--ln2);background:var(--p);color:var(--ink);font-size:17px;box-shadow:var(--lift);padding-inline-start:52px}
.iq-search input::placeholder{color:var(--mute)}
.iq-search input:focus{border-color:var(--br);box-shadow:0 0 0 4px color-mix(in srgb,var(--br) 22%,transparent)}
.iq-search>span:first-child{padding-inline-start:18px;color:var(--br)}
.iq-search>span:first-child svg{width:22px;height:22px}

/* The four doors: everybody, and each group. */
.iq-doors{display:grid;grid-template-columns:repeat(auto-fit,minmax(210px,1fr));padding:8px;gap:8px}
.iq-door{display:flex;align-items:center;gap:12px;padding:12px 14px;border-radius:16px;text-align:start;border:1.5px solid transparent;transition:background .15s,border-color .15s}
.iq-door:hover{background:var(--tint)}
.iq-door[aria-pressed=true]{background:var(--tint2);border-color:var(--br)}
.iq-door>svg{flex:none;transition:transform .25s cubic-bezier(.2,.7,.3,1)}
.iq-door:hover>svg{transform:translateY(-3px) scale(1.04)}
.iq-door b{display:block;font-size:30px;font-weight:800;line-height:1.1;font-variant-numeric:tabular-nums}
.iq-door i{display:block;font-style:normal;font-size:14px;font-weight:700;color:var(--mute)}
.iq-door[aria-pressed=true] i{color:var(--br-ink)}

/* What the open group splits into, and what is filtering the list now. */
.iq-chips{display:flex;flex-wrap:wrap;gap:8px;padding:12px;border-top:1px solid var(--ln)}
.iq-chip{display:inline-flex;align-items:center;gap:8px;height:38px;padding:0 14px;border-radius:12px;border:1px solid var(--ln2);font-size:13.5px;font-weight:700;color:var(--mute);transition:border-color .15s,color .15s}
.iq-chip:hover{border-color:var(--br);color:var(--ink)}
.iq-chip[aria-pressed=true]{background:var(--cta);border-color:transparent;color:#fff}
.iq-chip .n{font-variant-numeric:tabular-nums}
.iq-now{display:flex;flex-wrap:wrap;align-items:center;gap:8px;min-height:36px;padding:0 6px}
.iq-now strong{font-size:16px;font-weight:800;margin-inline-end:6px}
.iq-on{display:inline-flex;align-items:center;gap:8px;height:36px;padding-inline:14px 10px;border-radius:99px;background:var(--p);border:1px solid var(--br);color:var(--br-ink);font-size:13.5px;font-weight:700;max-width:100%}
.iq-on span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.iq-on svg{flex:none;width:16px;height:16px}
.iq-on:hover{background:var(--br);color:var(--p)}
.iq-clear{height:36px;padding:0 14px;border-radius:99px;font-size:13.5px;font-weight:700;color:var(--bad)}
.iq-clear:hover{text-decoration:underline}

/* A person. The ring round the face is how far they went; where it is red, they stopped. */
.iq-people{display:grid;gap:12px;grid-template-columns:repeat(auto-fill,minmax(min(100%,290px),1fr))}
.iq-groups{display:grid;gap:18px;grid-template-columns:minmax(0,1fr)}
.iq-groups[data-stale=true]{opacity:.55}
.iq-title{display:flex;align-items:center;gap:10px;padding:0 6px 8px;font-size:20px;font-weight:800}
.iq-title svg{width:46px;height:44px}
.iq-cols{display:none;font-size:14px;font-weight:700;color:var(--mute)}
.iq-where:empty{display:none}
.iq-card{display:grid;grid-template-columns:66px minmax(0,1fr);align-content:center;justify-items:start;gap:5px 14px;height:100%;padding:16px;border-radius:20px;background:var(--p);border:1px solid var(--ln);transition:transform .2s cubic-bezier(.2,.7,.3,1),border-color .2s,box-shadow .2s,background .15s}
.iq-card>.iq-ring{grid-row:1/6;align-self:center}
.iq-card>:not(.iq-ring,.iq-go){grid-column:2}
.iq-card:hover{border-color:var(--br);box-shadow:var(--lift);transform:translateY(-3px)}
.iq-id{min-width:0}
.iq-code{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:13.5px;color:var(--mute)}
.iq-go{display:none;width:20px;height:20px;color:var(--idle)}
[dir=rtl] .iq-go{transform:scaleX(-1)}
.iq-tag{display:inline-flex;align-items:center;gap:7px;height:30px;padding-inline:10px 13px;border-radius:10px;font-size:13px;font-weight:700;white-space:nowrap;border:1px solid var(--ln2);color:var(--mute)}
.iq-tag svg{flex:none;width:16px;height:16px}
.iq-tag[data-g=employees]{background:var(--cta);border-color:transparent;color:#fff}
.iq-tag[data-g=applicants]{background:var(--tint2);border-color:var(--br);color:var(--br-ink)}

/* Line by line: everybody in one panel, each fact under the one above it. */
@media (min-width:900px){
  .iq[data-layout=lines] .iq-card{grid-template-columns:var(--row);align-items:center;gap:18px;padding:11px 18px}
  .iq[data-layout=lines]{--row:66px minmax(150px,1.5fr) minmax(90px,1fr) minmax(90px,1fr) minmax(190px,1.4fr) 20px}
  .iq[data-layout=lines] .iq-group .iq-cols{display:grid;grid-template-columns:var(--row);gap:18px;padding:11px 19px}
  .iq-cols .iq-first{grid-column:1/3}
  .iq[data-layout=lines] .iq-where:empty{display:block}
  .iq[data-layout=lines] .iq-card>*{grid-column:auto!important;grid-row:auto;margin:0}
  .iq[data-layout=lines] .iq-go{display:block}
  .iq[data-layout=lines] .iq-where{font-size:15px}
  .iq[data-layout=lines] .iq-says{font-size:15px}
}
.iq[data-layout=lines] .iq-people{grid-template-columns:minmax(0,1fr);gap:0;border-top:1px solid var(--ln)}
.iq[data-layout=lines] .iq-group{background:var(--p);border:1px solid var(--ln);border-radius:22px;box-shadow:var(--lift);overflow:hidden}
.iq[data-layout=lines] .iq-title{padding:14px 18px 10px}
.iq[data-layout=lines] .iq-cols{background:var(--tint);border-top:1px solid var(--ln)}
.iq[data-layout=lines] .iq-people>li+li{border-top:1px solid var(--ln)}
.iq[data-layout=lines] .iq-card{border:0;border-radius:0;background:none}
.iq[data-layout=lines] .iq-card:hover{transform:none;box-shadow:none;background:var(--tint2)}
.iq[data-layout=lines] .iq-card:focus-visible{outline-offset:-3px}
.iq-seg{display:inline-flex;margin-inline-start:auto;padding:4px;border-radius:14px;border:1px solid var(--ln2);background:var(--p)}
.iq-seg button{display:inline-flex;align-items:center;gap:7px;height:34px;padding:0 14px;border-radius:10px;font-size:13.5px;font-weight:700;color:var(--mute)}
.iq-seg button:hover{color:var(--ink)}
.iq-seg button[aria-pressed=true]{background:var(--cta);color:#fff}
.iq-seg svg{width:16px;height:16px}
.iq-name{font-size:16.5px;font-weight:800;line-height:1.45;overflow-wrap:anywhere}
.iq-where{font-size:14px;color:var(--mute);line-height:1.5;overflow-wrap:anywhere}
.iq-says{display:flex;align-items:baseline;gap:7px;font-size:14.5px;font-weight:700;color:var(--c);line-height:1.5}
.iq-says::before{content:"";flex:none;width:8px;height:8px;border-radius:99px;background:var(--f)}
.iq [data-tone=ok]{--c:var(--ok);--f:var(--ok-f)}.iq [data-tone=bad]{--c:var(--bad);--f:var(--bad-f)}.iq [data-tone=warn]{--c:var(--warn);--f:var(--warn-f)}
.iq [data-tone=go]{--c:var(--br-ink);--f:var(--br)}.iq [data-tone=off]{--c:var(--mute);--f:var(--idle)}
.iq-ring{position:relative;flex:none;display:grid;place-items:center}
.iq-ring>svg{position:absolute;inset:0;width:100%;height:100%}
[dir=rtl] .iq-ring>svg{transform:scaleX(-1)}
.iq-ring path{fill:none;stroke:var(--track);stroke-linecap:round}
.iq-ring path[data-on=true]{stroke:var(--br)}.iq-ring path[data-tone]{stroke:var(--f)}
.iq-ring>span{background:var(--tint2);color:var(--br-ink);font-weight:800}

/* The person's page. */
.iq-hero{display:grid;gap:18px;padding:20px;align-items:center}
@media (min-width:900px){.iq-hero[data-why=true]{grid-template-columns:minmax(0,1fr) minmax(0,1fr)}}
.iq-who{display:flex;flex-wrap:wrap;align-items:center;gap:18px;min-width:0}
.iq-pill{display:inline-flex;align-items:center;gap:7px;min-height:28px;padding:2px 12px;border-radius:99px;border:1px solid var(--ln2);font-size:13px;font-weight:700;color:var(--c,var(--mute))}
.iq-pill[data-tone]::before{content:"";width:8px;height:8px;border-radius:99px;background:var(--f)}
.iq-why{border-radius:18px;border:1.5px solid var(--bad-f);padding:16px 18px;min-width:0}
.iq-why h2{display:flex;align-items:center;gap:10px;font-size:14px;font-weight:800;color:var(--bad)}
.iq-why h2 span{display:grid;place-items:center;flex:none;width:26px;height:26px;border-radius:99px;background:var(--bad-f);color:#fff}
.iq-why p{margin-top:8px;font-size:19px;font-weight:700;line-height:1.6;white-space:pre-line;overflow-wrap:anywhere}
.iq-why small{display:block;margin-top:4px;font-size:13px;color:var(--mute)}
.iq-head{display:flex;flex-wrap:wrap;align-items:center;gap:8px 12px;padding:16px 20px 0}
.iq-h2{font-size:17px;font-weight:800}
.iq-link{display:inline-flex;align-items:center;height:34px;padding:0 14px;border-radius:99px;border:1px solid var(--ln2);font-size:13px;font-weight:700;color:var(--br-ink)}
.iq-link:hover{border-color:var(--br)}
.iq-body{padding:18px 20px}
.iq-body+.iq-body{border-top:1px solid var(--ln)}

/* The road: one stop per phase, joined by the line they walked. */
/* Always one row: the stops draw closer together, and past that the row scrolls. */
.iq-road{display:grid;grid-auto-flow:column;grid-auto-columns:minmax(94px,240px);padding:20px;overflow-x:auto;scrollbar-width:thin}
.iq-stop{position:relative;padding-inline-end:14px;min-width:0}
.iq-stop:not(:last-child)::before{content:"";position:absolute;top:20px;inset-inline:44px 2px;height:4px;border-radius:9px;background:var(--track)}
.iq-stop[data-walked=true]:not(:last-child)::before{background:var(--ok-f)}
.iq-dot{position:relative;display:grid;place-items:center;width:44px;height:44px;border-radius:99px;background:var(--f);color:#fff;box-shadow:0 10px 16px -8px var(--drop),inset 0 2px 0 rgba(255,255,255,.35)}
.dark .iq-dot{color:#0b0c2a}
.iq-dot svg{width:20px;height:20px}
.iq-dot[data-now=true]::after{content:"";position:absolute;inset:-5px;border-radius:inherit;border:2px solid var(--f);animation:iq-now 1.8s ease-out infinite}
@keyframes iq-now{from{transform:scale(.92);opacity:.9}to{transform:scale(1.22);opacity:0}}
.iq-stop h3{margin-top:10px;font-size:14.5px;font-weight:800;line-height:1.4}
.iq-stop p{font-size:14px;color:var(--mute);line-height:1.6;overflow-wrap:anywhere}
.iq-stop .is{color:var(--c);font-weight:700}
.iq-stop p:empty{display:none}
.iq-stop .why{color:var(--ink);font-weight:600;white-space:pre-line}
@media (min-width:641px){
  .iq[data-layout=lines] .iq-road{grid-auto-flow:row;grid-template-columns:minmax(0,1fr);padding:12px 20px}
  .iq[data-layout=lines]{--stop:44px minmax(140px,1.1fr) minmax(110px,.8fr) minmax(110px,.9fr) 100px minmax(0,1.6fr)}
  .iq[data-layout=lines] .iq-stops{display:grid;grid-template-columns:var(--stop);gap:0 16px;margin-top:14px;padding:10px 20px;border-bottom:1px solid var(--ln)}
  .iq[data-layout=lines] .iq-stop{display:grid;grid-template-columns:var(--stop);align-items:center;gap:0 16px;padding:9px 0}
  .iq[data-layout=lines] .iq-stop:not(:last-child)::before{top:53px;bottom:-9px;height:auto;width:4px;inset-inline:20px auto}
  .iq[data-layout=lines] .iq-stop h3{margin:0;font-size:15px}
  .iq[data-layout=lines] .iq-stop p:empty{display:block}
  .iq[data-layout=lines] .iq-stop p{font-size:15px}
}
@media (max-width:640px){
  .iq{padding:12px;border-radius:22px;margin-inline:-6px}
  .iq-search input{font-size:14px;height:52px;padding-inline-start:46px}
  .iq-doors{grid-template-columns:repeat(2,minmax(0,1fr))}
  .iq-door{padding:10px;gap:8px}.iq-door>svg{width:44px;height:44px}.iq-door b{font-size:23px}.iq-door i{font-size:12.5px}
  .iq-road{grid-auto-flow:row;grid-template-columns:minmax(0,1fr)}
  .iq-stop{padding-inline-start:58px;padding-bottom:22px;min-height:66px}
  .iq-stop:last-child{padding-bottom:0}
  .iq-stop .iq-dot{position:absolute;top:0;inset-inline-start:0}
  .iq-stop h3{margin-top:0}
  .iq-stop:not(:last-child)::before{top:46px;bottom:2px;height:auto;width:4px;inset-inline:20px auto}
}
@media (prefers-reduced-motion:reduce){.iq *,.iq *::after{animation:none!important;transition:none!important}}
`;

/** The way back: the page the reader came from, or `fallback` when the link was opened on its own. */
const BackButton = ({ fallback }: { fallback: string }): JSX.Element => {
  const t = useT();
  const navigate = useNavigate();
  const back = (e: MouseEvent): void => {
    if (e.metaKey || e.ctrlKey || e.shiftKey) return;
    e.preventDefault();
    const { idx = 0 } = (window.history.state ?? {}) as { idx?: number };
    if (idx > 0) navigate(-1);
    else navigate(fallback);
  };
  return (
    <a href={fallback} className="iq-back" onClick={back}>
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.4"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden
      >
        <path d="M19 12H5M11 6l-6 6 6 6" />
      </svg>
      {t('inquiry.back')}
    </a>
  );
};

/** The page itself: the floor, the way back and the title. */
export const InquiryFloor = ({
  title,
  back,
  cards,
  children,
}: {
  title: string;
  back: string;
  /** What the other layout is called here: cards of people, or the path of one. */
  cards?: LayoutPage;
  children: ReactNode;
}): JSX.Element => {
  const t = useT();
  const [layout, setLayout] = useLayoutPick(cards ?? 'cards');
  return (
    <PageContainer>
      <style>{CSS}</style>
      <div className="iq" data-layout={layout}>
        <header className="iq-bar">
          <BackButton fallback={back} />
          <h1 className="iq-h1">{title}</h1>
          {cards !== undefined && (
            <span className="iq-seg" role="group" aria-label={t('inquiry.layout')}>
              {(['lines', 'cards'] as const).map((pick) => (
                <button
                  key={pick}
                  type="button"
                  aria-pressed={layout === pick}
                  onClick={() => setLayout(pick)}
                >
                  {pick === 'lines' ? <MenuIcon /> : <GridIcon />}
                  {t(`inquiry.layout.${pick === 'lines' ? 'lines' : cards}`)}
                </button>
              ))}
            </span>
          )}
        </header>
        {children}
      </div>
    </PageContainer>
  );
};
