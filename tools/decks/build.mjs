// Builds the four ECMS decks from one kit and the computed statistics.
//
//   node build.mjs /path/to/stats.json /path/to/out
//
// The figures come from `npm run stats --json` and are never typed in here. That is the whole
// point: a slide cannot disagree with the repository, because no slide holds a number of its own.
import { mkdirSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import PptxGenJS from 'pptxgenjs';
import { Deck, W, H } from './kit.mjs';
import { build as security } from './security.mjs';
import { build as lifecycle } from './lifecycle.mjs';

const [statsPath, outDir] = process.argv.slice(2);
const S = JSON.parse(await readFile(statsPath, 'utf8'));
mkdirSync(outDir, { recursive: true });

let failures = 0;

const DECKS = [
  { file: 'ECMS-Security-EN.pptx', build: security, lang: 'en', title: 'ECMS — Security' },
  { file: 'ECMS-Security-AR.pptx', build: security, lang: 'ar', title: 'ECMS — أمن النظام' },
  {
    file: 'ECMS-Development-Lifecycle-EN.pptx',
    build: lifecycle,
    lang: 'en',
    title: 'ECMS — Development Lifecycle and Technology',
  },
  {
    file: 'ECMS-Development-Lifecycle-AR.pptx',
    build: lifecycle,
    lang: 'ar',
    title: 'ECMS — دورة التطوير والتقنيات',
  },
];

for (const deck of DECKS) {
  const pptx = new PptxGenJS();
  pptx.defineLayout({ name: 'WIDE', width: W, height: H });
  pptx.layout = 'WIDE';
  pptx.title = deck.title;
  pptx.company = 'EGYCASH';
  pptx.subject = `Computed from the repository at ${S.commit} — ECMS ${S.version}`;
  pptx.rtlMode = deck.lang === 'ar';

  const d = new Deck(pptx, { rtl: deck.lang === 'ar' });
  deck.build(d, S, deck.lang);

  const path = join(outDir, deck.file);
  await pptx.writeFile({ fileName: path });
  console.log(`${deck.file}  ·  ${String(pptx.slides.length).padStart(2)} slides`);
  for (const problem of d.overflows) console.log(`    OVERFLOW  ${problem}`);
  failures += d.overflows.length;
}

if (failures > 0) {
  console.error(
    `\n${failures} element(s) run past the slide edge. Fix the layout, not the render.`,
  );
  process.exit(1);
}
console.log('\nEvery element fits.');
