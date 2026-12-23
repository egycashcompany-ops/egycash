// The look of «استعلام عن أشخاص»: ECMS's own (the owner, 2026-12-23: «يبقي ماشى مع باقي الشركة من حيث الألوان
// والتصميم .. مع الحفاظ على الـ UI») — the app's slate, its cards and corners, and its indigo for whatever can
// be pressed, light and dark. Green, amber and red only ever say how somebody stands. The class
// names are the page's own (`iq-`), so nothing outside it is touched.
import { type MouseEvent, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { useT } from '../../../../platform/localization/useT';
import { GridIcon, MenuIcon } from '../../../../shared/ui/icons';
import { useLayoutPick, type LayoutPage } from './layout-pick';
import { PageContainer } from '../../../../platform/layout/PageContainer';

const CSS = `
.iq{--p:#fff;--ln:rgb(var(--slate-200));--ln2:rgb(var(--slate-300));--ink:rgb(var(--slate-900));--mute:rgb(var(--slate-600));--soft:rgb(var(--slate-500));
  --tint:rgb(var(--slate-50));--tint2:rgb(var(--brand-50));--track:rgb(var(--slate-200));--tile:rgb(var(--slate-100));--face:rgb(var(--brand-100));--on:rgb(var(--brand-300));
  --br:rgb(var(--brand-600));--br-ink:rgb(var(--brand-700));--cta:rgb(var(--brand-600));
  --ok:#047857;--warn:#b45309;--bad:#b91c1c;--ok-f:#10b981;--warn-f:#f59e0b;--bad-f:#dc2626;--idle:rgb(var(--slate-400));--bad-ln:#fecaca;--bad-p:#fef2f2;
  --lift:0 1px 2px 0 rgb(15 23 42/.04),0 1px 3px 0 rgb(15 23 42/.06);
  color:var(--ink);position:relative;display:grid;gap:16px;grid-template-columns:minmax(0,1fr)}
.dark .iq{--p:rgb(var(--slate-900));--ln:rgb(var(--slate-800));--ln2:rgb(var(--slate-700));--ink:rgb(var(--slate-100));--mute:rgb(var(--slate-400));--soft:rgb(var(--slate-400));
  --tint:rgb(var(--slate-800)/.5);--tint2:rgb(var(--brand-950));--track:rgb(var(--slate-700));--tile:rgb(var(--slate-800));--face:rgb(var(--brand-900));--on:rgb(var(--brand-700));
  --br:rgb(var(--brand-400));--br-ink:rgb(var(--brand-300));
  --ok:#34d399;--warn:#fbbf24;--bad:#f87171;--bad-f:#ef4444;--idle:rgb(var(--slate-500));--bad-ln:#7f1d1d;--bad-p:rgb(69 10 10/.45);--lift:none}
/* The shared fact rows are drawn small and thin; here they are read, not glanced at. */
.iq .text-xs{font-size:14px;line-height:1.6}
.iq .text-sm{font-size:15.5px;line-height:1.6}
.iq dd{font-weight:500}
.iq :is(a,button):focus-visible{outline:2px solid var(--br);outline-offset:2px}
.iq-panel{background:var(--p);border:1px solid var(--ln);border-radius:8px;box-shadow:var(--lift);min-width:0}
.iq-bar{display:flex;flex-wrap:wrap;align-items:center;gap:12px 16px;padding-bottom:20px;border-bottom:1px solid var(--ln)}
.iq-h1{font-size:24px;font-weight:600;line-height:1.3;overflow-wrap:anywhere}
.iq-back{display:inline-flex;align-items:center;gap:8px;height:38px;padding-inline:12px 14px;border-radius:8px;border:1px solid var(--ln2);background:var(--p);font-size:14px;font-weight:500;transition:border-color .15s,color .15s}
.iq-back:hover{border-color:var(--br);color:var(--br-ink)}
.iq-back svg{width:18px;height:18px;transition:transform .2s}
.iq-back:hover svg{transform:translateX(-3px)}
[dir=rtl] .iq-back svg{transform:scaleX(-1)}
[dir=rtl] .iq-back:hover svg{transform:translateX(3px) scaleX(-1)}

/* One search box, the first thing on the page. */
.iq-search input{height:46px;border-radius:8px;border:1px solid var(--ln2);background:var(--p);color:var(--ink);font-size:15px;box-shadow:var(--lift);padding-inline-start:44px}
.iq-search input::placeholder{color:var(--idle)}
.iq-search input:focus{border-color:var(--br);box-shadow:0 0 0 4px color-mix(in srgb,var(--br) 22%,transparent)}
.iq-search>span:first-child{padding-inline-start:14px;color:var(--idle)}
.iq-search>span:first-child svg{width:20px;height:20px}

/* The four doors: everybody, and each group. */
.iq-doors{display:grid;grid-template-columns:repeat(auto-fit,minmax(210px,1fr));padding:8px;gap:8px}
.iq-door{display:flex;align-items:center;gap:12px;padding:12px 14px;border-radius:8px;text-align:start;border:1px solid transparent;transition:background .15s,border-color .15s}
.iq-door:hover{background:var(--tint)}
.iq-door[aria-pressed=true]{background:var(--tint2);border-color:var(--on)}
.iq-tile{display:grid;place-items:center;flex:none;width:44px;height:44px;border-radius:8px;background:var(--tile);color:var(--soft)}
.iq-tile svg{width:22px;height:22px}
.iq-door[aria-pressed=true] .iq-tile{background:var(--face);color:var(--br-ink)}
.iq-door b{display:block;font-size:24px;font-weight:600;line-height:1.2;font-variant-numeric:tabular-nums}
.iq-door i{display:block;font-style:normal;font-size:14px;font-weight:500;color:var(--soft)}
.iq-door[aria-pressed=true] i{color:var(--br-ink)}

/* What the open group splits into, and what is filtering the list now. */
.iq-chips{display:flex;flex-wrap:wrap;gap:8px;padding:12px;border-top:1px solid var(--ln)}
.iq-chip{display:inline-flex;align-items:center;gap:8px;height:38px;padding:0 14px;border-radius:8px;border:1px solid var(--ln2);font-size:13.5px;font-weight:500;color:var(--mute);transition:border-color .15s,color .15s}
.iq-chip:hover{border-color:var(--br);color:var(--ink)}
.iq-chip[aria-pressed=true]{background:var(--cta);border-color:transparent;color:#fff}
.iq-chip .n{font-variant-numeric:tabular-nums}
.iq-now{display:flex;flex-wrap:wrap;align-items:center;gap:8px;min-height:36px;padding:0 6px}
.iq-now strong{font-size:15px;font-weight:600;margin-inline-end:6px}
.iq-on{display:inline-flex;align-items:center;gap:8px;height:36px;padding-inline:14px 10px;border-radius:8px;background:var(--p);border:1px solid var(--br);color:var(--br-ink);font-size:13.5px;font-weight:500;max-width:100%}
.iq-on span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.iq-on svg{flex:none;width:16px;height:16px}
.iq-on:hover{background:var(--br);color:var(--p)}
.iq-clear{height:36px;padding:0 14px;border-radius:8px;font-size:13.5px;font-weight:500;color:var(--bad)}
.iq-clear:hover{text-decoration:underline}

/* A person. The ring round the face is how far they went; where it is red, they stopped. */
.iq-people{display:grid;gap:12px;grid-template-columns:repeat(auto-fill,minmax(min(100%,290px),1fr))}
.iq-groups{display:grid;gap:18px;grid-template-columns:minmax(0,1fr)}
.iq-groups[data-stale=true]{opacity:.55}
.iq-title{display:flex;align-items:center;gap:10px;padding:0 6px 8px;font-size:16px;font-weight:600}
.iq-title .iq-tile{width:32px;height:32px}
.iq-title .iq-tile svg{width:17px;height:17px}
.iq-cols{display:none;font-size:14px;font-weight:600;color:var(--mute)}
.iq-where:empty{display:none}
.iq-card{display:grid;grid-template-columns:66px minmax(0,1fr);align-content:center;justify-items:start;gap:5px 14px;height:100%;padding:16px;border-radius:8px;background:var(--p);border:1px solid var(--ln);transition:border-color .15s,background .15s}
.iq-card>.iq-ring{grid-row:1/6;align-self:center}
.iq-card>:not(.iq-ring,.iq-go){grid-column:2}
.iq-person{position:relative}
.iq-person:hover>.iq-card{border-color:var(--br)}
.iq-id{min-width:0}
.iq-person[data-noted=true] .iq-id{padding-inline-end:52px}
.iq-mark{position:absolute;top:12px;inset-inline-end:12px;display:inline-flex;align-items:center;gap:5px;height:26px;padding:0 8px;border-radius:6px;background:var(--tint2);color:var(--br-ink);font-size:12.5px;font-weight:600;font-variant-numeric:tabular-nums}
.iq-mark::after{content:"";position:absolute;inset:-9px}
.iq-mark:hover,.iq-mark[aria-expanded=true]{background:var(--face)}
.iq-mark svg{width:14px;height:14px}
.iq-code{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:13.5px;color:var(--mute)}
.iq-room{display:none}
.iq-go{display:none;width:20px;height:20px;color:var(--idle)}
[dir=rtl] .iq-go{transform:scaleX(-1)}
.iq-tag{display:inline-flex;align-items:center;gap:7px;height:30px;padding-inline:10px 13px;border-radius:6px;font-size:13px;font-weight:500;white-space:nowrap;border:1px solid var(--ln2);color:var(--mute)}
.iq-tag svg{flex:none;width:16px;height:16px}
.iq-tag[data-g=employees]{background:var(--cta);border-color:transparent;color:#fff}
.iq-tag[data-g=applicants]{background:var(--tint2);border-color:var(--on);color:var(--br-ink)}

/* Line by line: everybody in one panel, each fact under the one above it. */
@media (min-width:900px){
  .iq[data-layout=lines] .iq-card{grid-template-columns:var(--row);align-items:center;gap:18px;padding:11px 18px}
  .iq[data-layout=lines]{--row:66px minmax(150px,1.5fr) minmax(90px,1fr) minmax(90px,1fr) minmax(190px,1.4fr) 48px 20px}
  .iq[data-layout=lines] .iq-group .iq-cols{display:grid;grid-template-columns:var(--row);gap:18px;padding:11px 19px}
  .iq-cols .iq-first{grid-column:1/3}
  .iq[data-layout=lines] .iq-where:empty{display:block}
  .iq[data-layout=lines] .iq-card>*{grid-column:auto!important;grid-row:auto;margin:0}
  .iq[data-layout=lines] :is(.iq-room,.iq-go){display:block}
  .iq[data-layout=lines] .iq-person[data-noted=true] .iq-id{padding-inline-end:0}
  .iq[data-layout=lines] .iq-mark{top:calc(50% - 13px);inset-inline-end:52px}
  .iq[data-layout=lines] :is(.iq-where,.iq-says){font-size:15px}
}
.iq[data-layout=lines] .iq-people{grid-template-columns:minmax(0,1fr);gap:0;border-top:1px solid var(--ln)}
.iq[data-layout=lines] .iq-group{background:var(--p);border:1px solid var(--ln);border-radius:8px;box-shadow:var(--lift);overflow:hidden}
.iq[data-layout=lines] .iq-title{padding:14px 18px 10px}
.iq[data-layout=lines] .iq-cols{background:var(--tint);border-top:1px solid var(--ln)}
.iq[data-layout=lines] .iq-people>li+li{border-top:1px solid var(--ln)}
.iq[data-layout=lines] .iq-card{border:0;border-radius:0;background:none}
.iq[data-layout=lines] .iq-person:hover>.iq-card{background:var(--tint)}
.iq[data-layout=lines] .iq-card:focus-visible{outline-offset:-3px}
.iq-seg{display:inline-flex;margin-inline-start:auto;padding:3px;border-radius:8px;border:1px solid var(--ln2);background:var(--p)}
.iq-seg button{display:inline-flex;align-items:center;gap:7px;height:32px;padding:0 14px;border-radius:6px;font-size:13.5px;font-weight:500;color:var(--mute)}
.iq-seg button:hover{color:var(--ink)}
.iq-seg button[aria-pressed=true]{background:var(--cta);color:#fff}
.iq-seg svg{width:16px;height:16px}
.iq-name{font-size:16px;font-weight:600;line-height:1.45;overflow-wrap:anywhere}
.iq-where{font-size:14px;color:var(--mute);line-height:1.5;overflow-wrap:anywhere}
.iq-says{display:flex;align-items:baseline;gap:7px;font-size:14.5px;font-weight:600;color:var(--c);line-height:1.5}
.iq-says::before{content:"";flex:none;width:8px;height:8px;border-radius:99px;background:var(--f)}
.iq [data-tone=ok]{--c:var(--ok);--f:var(--ok-f)}.iq [data-tone=bad]{--c:var(--bad);--f:var(--bad-f)}.iq [data-tone=warn]{--c:var(--warn);--f:var(--warn-f)}
.iq [data-tone=go]{--c:var(--br-ink);--f:var(--br)}.iq [data-tone=off]{--c:var(--mute);--f:var(--idle)}
.iq-ring{position:relative;flex:none;display:grid;place-items:center}
.iq-ring>svg{position:absolute;inset:0;width:100%;height:100%}
[dir=rtl] .iq-ring>svg{transform:scaleX(-1)}
.iq-ring path{fill:none;stroke:var(--track);stroke-linecap:round}
.iq-ring path[data-on=true]{stroke:var(--br)}.iq-ring path[data-tone]{stroke:var(--f)}
.iq-ring>span{background:var(--face);color:var(--br-ink);font-weight:600}

/* The person's page. */
.iq-hero{display:grid;gap:18px;padding:20px;align-items:center}
@media (min-width:900px){.iq-hero[data-why=true]{grid-template-columns:minmax(0,1fr) minmax(0,1fr)}}
.iq-who{display:flex;flex-wrap:wrap;align-items:center;gap:18px;min-width:0}
.iq-pill{display:inline-flex;align-items:center;gap:7px;min-height:28px;padding:2px 12px;border-radius:6px;border:1px solid var(--ln2);font-size:13px;font-weight:500;color:var(--c,var(--mute))}
.iq-pill[data-tone]::before{content:"";width:8px;height:8px;border-radius:99px;background:var(--f)}
.iq-why{border-radius:8px;border:1px solid var(--bad-ln);background:var(--bad-p);padding:16px 18px;min-width:0}
.iq-why h2{display:flex;align-items:center;gap:10px;font-size:14px;font-weight:600;color:var(--bad)}
.iq-why h2 span{display:grid;place-items:center;flex:none;width:26px;height:26px;border-radius:99px;background:var(--bad-f);color:#fff}
.iq-why p{margin-top:8px;font-size:17px;font-weight:600;line-height:1.6;white-space:pre-line;overflow-wrap:anywhere}
.iq-why small{display:block;margin-top:4px;font-size:13px;color:var(--mute)}
.iq-head{display:flex;flex-wrap:wrap;align-items:center;gap:8px 12px;padding:16px 20px 0}
.iq-h2{font-size:16px;font-weight:600}
.iq-link{display:inline-flex;align-items:center;height:34px;padding:0 14px;border-radius:8px;border:1px solid var(--ln2);font-size:13px;font-weight:500;color:var(--br-ink)}
.iq-link:hover{border-color:var(--br)}
.iq-body{padding:18px 20px}
.iq-body+.iq-body{border-top:1px solid var(--ln)}

/* What they went through, and the notes beside it: a quarter to a third of the room, never wider than
   a note reads well. Measured on the room itself, which the menu open or closed changes. */
.iq-story{container-type:inline-size;min-width:0}
.iq-beside,.iq-chapters{display:grid;gap:16px;grid-template-columns:minmax(0,1fr)}
.iq-chapters{container:iq-chapters/inline-size}
.iq-notes{display:flex;flex-direction:column}
.iq-count{min-width:24px;padding:0 7px;border-radius:6px;background:var(--tint2);color:var(--br-ink);font-size:13px;font-weight:600;line-height:24px;text-align:center;font-variant-numeric:tabular-nums}
.iq-said{padding-inline:20px;border-top:1px solid var(--ln)}
@container (min-width:980px){
  .iq-beside{grid-template-columns:minmax(0,1fr) clamp(320px,33%,460px)}
  /* As tall as what is beside it, however many there are: the notes scroll inside. */
  .iq-notes{position:sticky;top:16px;contain:size;min-height:320px;max-height:calc(100dvh - 7rem)}
  .iq-said{flex:1;min-height:0;overflow-y:auto;scrollbar-width:thin}
}

/* The road: one stop per phase, joined by the line they walked. */
/* Always one row: the stops draw closer together, and past that the row scrolls. */
.iq-road{display:grid;grid-auto-flow:column;grid-auto-columns:minmax(94px,240px);padding:20px;overflow-x:auto;scrollbar-width:thin}
.iq-stop{position:relative;padding-inline-end:14px;min-width:0}
.iq-stop:not(:last-child)::before{content:"";position:absolute;top:18px;inset-inline:40px 0;height:3px;background:var(--track)}
.iq-stop[data-walked=true]:not(:last-child)::before{background:var(--ok-f)}
.iq-dot{position:relative;display:grid;place-items:center;width:40px;height:40px;border-radius:99px;background:var(--f);color:#fff}
.iq-dot svg{width:20px;height:20px}
.iq-dot[data-now=true]::after{content:"";position:absolute;inset:-5px;border-radius:inherit;border:2px solid var(--f);animation:iq-now 1.8s ease-out infinite}
@keyframes iq-now{from{transform:scale(.92);opacity:.9}to{transform:scale(1.22);opacity:0}}
.iq-stop h3{margin-top:10px;font-size:14.5px;font-weight:600;line-height:1.4}
.iq-stop p{font-size:14px;color:var(--mute);line-height:1.6;overflow-wrap:anywhere}
.iq-stop .is{color:var(--c);font-weight:600}
.iq-stop p:empty{display:none}
.iq-stop .why{color:var(--ink);font-weight:500;white-space:pre-line}
@media (min-width:641px){
  .iq[data-layout=lines] .iq-road{grid-auto-flow:row;grid-template-columns:minmax(0,1fr);padding:12px 20px}
  .iq-way{--stop:40px minmax(140px,1.1fr) minmax(110px,.8fr) minmax(110px,.9fr) 100px}
  .iq-way[data-why=true]{--stop:40px minmax(140px,1.1fr) minmax(110px,.8fr) minmax(110px,.9fr) 100px minmax(0,1.6fr)}
  .iq[data-layout=lines] .iq-stops{display:grid;grid-template-columns:var(--stop);gap:0 16px;margin-top:14px;padding:10px 20px;border-bottom:1px solid var(--ln)}
  .iq[data-layout=lines] .iq-stop{display:grid;grid-template-columns:var(--stop);align-items:center;gap:0 16px;padding:9px 0}
  .iq[data-layout=lines] .iq-stop:not(:last-child)::before{top:49px;bottom:-9px;height:auto;width:3px;inset-inline:18.5px auto}
  .iq[data-layout=lines] .iq-stop h3{margin:0;font-size:15px}
  .iq[data-layout=lines] .iq-stop p:empty{display:block}
  .iq[data-layout=lines] .iq-stop p{font-size:15px}
}
/* No room for a column of reasons: each is read under its own stop. */
@container iq-chapters (max-width:1000px){
  .iq .iq-way{--stop:40px minmax(140px,1.1fr) minmax(110px,.8fr) minmax(110px,.9fr) 100px}
  .iq-why-col{display:none}
  .iq[data-layout=lines] .iq-stop .why{grid-column:2/-1}
}
@media (max-width:640px){
  .iq-search input{font-size:14px}
  .iq-doors{grid-template-columns:repeat(2,minmax(0,1fr))}
  .iq-door{padding:10px;gap:8px}.iq-tile{width:36px;height:36px}.iq-tile svg{width:18px;height:18px}.iq-door b{font-size:20px}.iq-door i{font-size:12.5px}
  .iq-road{grid-auto-flow:row;grid-template-columns:minmax(0,1fr)}
  .iq-stop{padding-inline-start:54px;padding-bottom:22px;min-height:62px}
  .iq-stop:last-child{padding-bottom:0}
  .iq-stop .iq-dot{position:absolute;top:0;inset-inline-start:0}
  .iq-stop h3{margin-top:0}
  .iq-stop:not(:last-child)::before{top:42px;bottom:2px;height:auto;width:3px;inset-inline:18.5px auto}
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
