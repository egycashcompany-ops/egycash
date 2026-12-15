// Draws the 3D pictures of the fingerprint pages (buildings, servers, the calendar for each day of the
// month, the terminals …) and keeps them in apps/web/src/modules/it/components/fp-art/.
//
// Why ahead of time: drawing them needs three.js, a WebGL context and some twenty renders. Done in
// every reader's browser that froze the page on the first visit, and again each morning when the
// calendar's day turned. As files they are a few small images the browser already knows how to cache.
//
// Run it after changing a model in terminal3d/props.ts or terminal3d/terminal-model.ts, with the web
// dev server up (npm run dev -w @ecms/web):
//
//   node scripts/render-fingerprint-art.mjs
//
// Chrome is found in its usual places; CHROME_PATH and WEB_URL override.
import { Buffer } from 'node:buffer';
import { existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = join(root, 'apps/web/src/modules/it/components/fp-art');
const web = process.env.WEB_URL ?? 'http://localhost:5173';
const chrome = [
  process.env.CHROME_PATH,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
].find((p) => p && existsSync(p));
if (chrome === undefined) throw new Error('No Chrome found: set CHROME_PATH.');

// The API already depends on puppeteer-core (its PDFs), so the pictures need nothing new.
const require = createRequire(join(root, 'apps/api/package.json'));
const { default: puppeteer } = await import(pathToFileURL(require.resolve('puppeteer-core')).href);

const browser = await puppeteer.launch({
  executablePath: chrome,
  headless: true,
  args: ['--enable-unsafe-swiftshader'],
});
try {
  const page = await browser.newPage();
  await page.goto(web, { waitUntil: 'domcontentloaded' });
  // Text, not a function: these are paths on the dev server, which Node would try to resolve itself.
  const pictures = await page.evaluate(`(async () => {
    const dir = '/src/modules/it/components/terminal3d/';
    const props = await import(dir + 'props.ts');
    const terminal = await import(dir + 'thumbnails.ts');
    return { ...(await props.renderPropImages()), ...(await terminal.renderTerminalImages()) };
  })()`);
  const made = Object.entries(pictures);
  if (made.length < 40 || made.some(([, url]) => !url.startsWith('data:image/webp')))
    throw new Error('The pictures did not come out whole.');
  mkdirSync(out, { recursive: true });
  for (const old of readdirSync(out)) if (old.endsWith('.webp')) rmSync(join(out, old));
  let bytes = 0;
  for (const [name, url] of made) {
    const file = Buffer.from(url.slice(url.indexOf(',') + 1), 'base64');
    bytes += file.length;
    writeFileSync(join(out, `${name}.webp`), file);
  }
  console.log(`${made.length} pictures, ${Math.round(bytes / 1024)} KB → ${out}`);
} finally {
  await browser.close();
}
