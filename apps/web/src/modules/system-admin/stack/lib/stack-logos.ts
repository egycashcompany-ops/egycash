// The logos beside each row of «البرمجيات والإصدارات» — «بلوجو كل حاجة جنبها».
//
// From Simple Icons (simple-icons 16.41.0, CC0 data). The marks are their owners' trademarks, used
// here only to say which software a row is. Each is one SVG path on a 24×24 box and the brand's
// own colour.
//
// NAMED imports, never the package's index object: the package is about 3,400 icons, it declares
// `sideEffects: false`, and with named imports the bundler keeps exactly these forty. This module
// is reached only through `SoftwareBrandIcon`, which the page loads lazily, so the marks sit in a
// chunk of their own and the System Administration chunk does not carry them.
//
// The map is typed by the contracts' `SoftwareLogoKey`: a key added there without a mark here is
// a compile error, and a mark here that no key names cannot be written.
import { type SoftwareLogoKey } from '@ecms/contracts';
import {
  siAutoprefixer,
  siDocker,
  siEslint,
  siExpress,
  siGithubactions,
  siJetbrains,
  siJsonwebtokens,
  siLeaflet,
  siMediapipe,
  siMongodb,
  siMongoose,
  siMozilla,
  siN8n,
  siNodedotjs,
  siNpm,
  siNumpy,
  siOpencv,
  siPaddlepaddle,
  siPino,
  siPostcss,
  siPrettier,
  siPuppeteer,
  siPython,
  siRailway,
  siReact,
  siReactquery,
  siReactrouter,
  siRedis,
  siRedux,
  siSemver,
  siSentry,
  siSimpleicons,
  siSocketdotio,
  siTailwindcss,
  siThreedotjs,
  siTypescript,
  siVite,
  siVitest,
  siWebauthn,
  siZod,
  type SimpleIcon,
} from 'simple-icons';

export const STACK_LOGOS: Readonly<Record<SoftwareLogoKey, SimpleIcon>> = {
  nodedotjs: siNodedotjs,
  npm: siNpm,
  python: siPython,
  mongodb: siMongodb,
  mongoose: siMongoose,
  redis: siRedis,
  express: siExpress,
  socketdotio: siSocketdotio,
  zod: siZod,
  semver: siSemver,
  jsonwebtokens: siJsonwebtokens,
  webauthn: siWebauthn,
  puppeteer: siPuppeteer,
  mozilla: siMozilla,
  pino: siPino,
  sentry: siSentry,
  react: siReact,
  reactrouter: siReactrouter,
  redux: siRedux,
  reactquery: siReactquery,
  threedotjs: siThreedotjs,
  leaflet: siLeaflet,
  mediapipe: siMediapipe,
  jetbrains: siJetbrains,
  simpleicons: siSimpleicons,
  paddlepaddle: siPaddlepaddle,
  opencv: siOpencv,
  numpy: siNumpy,
  typescript: siTypescript,
  vite: siVite,
  vitest: siVitest,
  tailwindcss: siTailwindcss,
  postcss: siPostcss,
  autoprefixer: siAutoprefixer,
  eslint: siEslint,
  prettier: siPrettier,
  railway: siRailway,
  githubactions: siGithubactions,
  docker: siDocker,
  n8n: siN8n,
};

const channel = (hex: string, at: number): number => {
  const value = parseInt(hex.slice(at, at + 2), 16) / 255;
  return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
};

/** The relative luminance (WCAG 2) of a `RRGGBB` colour: 0 for black, 1 for white. */
export const luminanceOf = (hex: string): number =>
  0.2126 * channel(hex, 0) + 0.7152 * channel(hex, 2) + 0.0722 * channel(hex, 4);

/**
 * Above this a mark all but disappears on white — under about 1.9:1 against it. In this set that
 * is Vitest (#00FF74), React (#61DAFB) and Prettier (#F7B93E).
 */
export const LIGHT_MARK_LUMINANCE = 0.5;

/**
 * The tile a mark sits on. White by default, in dark mode too, so the near-black marks (Express,
 * Socket.IO, JSON Web Tokens, three.js, Railway) stay visible; slate for the few marks too light
 * for white.
 */
export const tileFor = (hex: string): 'light' | 'dark' =>
  luminanceOf(hex) > LIGHT_MARK_LUMINANCE ? 'dark' : 'light';
