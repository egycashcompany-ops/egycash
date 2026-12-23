import type { Config } from 'tailwindcss';
import plugin from 'tailwindcss/plugin';

// Theme tokens for the whole web app. Dark mode uses the `class` strategy (ThemeProvider stamps
// `dark` on <html>). `brand` is the primary accent scale; the rest of the palette uses Tailwind's
// built-in slate/emerald/amber/red. RTL is handled with logical utilities (ps-/pe-/ms-/me-/start/
// end) in components rather than config.
//
// The brand scale no longer holds its own values (P12-A). Each shade reads a CSS custom property
// declared in `src/styles.css`, so the palette is decided by the cascade at runtime rather than
// frozen into the bundle at build time. Nothing about the generated utilities changes: the class
// names, the shades and the colours they produce are all identical.
export default {
  // Not the specs. They quote classes inside regular expressions, and Tailwind read one of those,
  // `[@container\(max-width:5\.5rem\)]`, as a class of its own. The rule it wrote was harmless until
  // the build's CSS minifier printed its bracket unescaped: every rule after it was then lost.
  content: ['./index.html', './src/**/*.{ts,tsx}', '!./src/**/*.spec.{ts,tsx}'],
  darkMode: 'class',
  theme: {
    extend: {
      colors: {
        // `<alpha-value>` is the placeholder Tailwind fills in for an opacity modifier, and it is
        // the reason these are `rgb(channels)` rather than the hex they replaced — `bg-brand-500/40`
        // has no way to reach into a `#rrggbb` variable. The channel triplets live in `styles.css`.
        brand: {
          50: 'rgb(var(--brand-50) / <alpha-value>)',
          100: 'rgb(var(--brand-100) / <alpha-value>)',
          200: 'rgb(var(--brand-200) / <alpha-value>)',
          300: 'rgb(var(--brand-300) / <alpha-value>)',
          400: 'rgb(var(--brand-400) / <alpha-value>)',
          500: 'rgb(var(--brand-500) / <alpha-value>)',
          600: 'rgb(var(--brand-600) / <alpha-value>)',
          700: 'rgb(var(--brand-700) / <alpha-value>)',
          800: 'rgb(var(--brand-800) / <alpha-value>)',
          900: 'rgb(var(--brand-900) / <alpha-value>)',
          950: 'rgb(var(--brand-950) / <alpha-value>)',
        },
        // The neutral scale, through the cascade for the same reason as `brand` — and with the
        // same promise: `:root` in styles.css holds Tailwind's own slate, channel for channel, so
        // every `slate-*` utility in the app renders exactly as it did before this line existed.
        //
        // What it buys is that a MODULE can re-dress the neutrals without touching a component.
        // The gold vault does: under `html[data-module='gold']` the same eleven variables become
        // the old system's navy and cream (dark) or parchment and umber (light), so every card,
        // border, label and table that gold renders through the shared kit wears the vault's
        // colours, and leaves them behind the moment the user navigates out.
        slate: {
          50: 'rgb(var(--slate-50) / <alpha-value>)',
          100: 'rgb(var(--slate-100) / <alpha-value>)',
          200: 'rgb(var(--slate-200) / <alpha-value>)',
          300: 'rgb(var(--slate-300) / <alpha-value>)',
          400: 'rgb(var(--slate-400) / <alpha-value>)',
          500: 'rgb(var(--slate-500) / <alpha-value>)',
          600: 'rgb(var(--slate-600) / <alpha-value>)',
          700: 'rgb(var(--slate-700) / <alpha-value>)',
          800: 'rgb(var(--slate-800) / <alpha-value>)',
          900: 'rgb(var(--slate-900) / <alpha-value>)',
          950: 'rgb(var(--slate-950) / <alpha-value>)',
        },
      },
      fontFamily: {
        sans: [
          'system-ui',
          '-apple-system',
          'Segoe UI',
          'Roboto',
          'Noto Sans Arabic',
          'Helvetica Neue',
          'Arial',
          'sans-serif',
        ],
        // The Fleet screens' figures — codes, plates, phones, dates, sums. «الارقام ال0 … ميكونش جوا
        // شرطه»: Azeret Mono draws a plain zero, with no slash or dot inside it, where Tailwind's
        // `mono` (Consolas on Windows) draws one. Served from `@fontsource/azeret-mono`; Arabic
        // letters, which it has none of, fall through to Cairo. `mono` itself is left as it is for
        // the other modules.
        figures: ['"Azeret Mono"', 'Cairo', 'ui-sans-serif', 'sans-serif'],
      },
      // Signature elevation language. Two tokens only, both tinted with slate-900 (cooler and more
      // intentional than pure-black defaults): `card` for resting surfaces, `elevated` for anything
      // that floats above the page (dialogs, menus, the command palette, toasts).
      boxShadow: {
        card: '0 1px 2px 0 rgb(15 23 42 / 0.04), 0 1px 3px 0 rgb(15 23 42 / 0.06)',
        elevated: '0 12px 32px -12px rgb(15 23 42 / 0.28), 0 4px 12px -4px rgb(15 23 42 / 0.12)',
      },
      // Motion language. One settle curve (an ease-out-expo — quick to arrive, gentle to rest) shared
      // by everything that enters, so overlays, menus and toasts all move like one product. All of it
      // yields to `prefers-reduced-motion` via the guard in styles.css.
      keyframes: {
        'fade-in': { '0%': { opacity: '0' }, '100%': { opacity: '1' } },
        // A panel that opens under its button — the vehicles screen's figures — drops into place.
        'drop-in': {
          '0%': { opacity: '0', transform: 'translateY(-8px)' },
          '100%': { opacity: '1', transform: 'translateY(0)' },
        },
        'pop-in': {
          '0%': { opacity: '0', transform: 'translateY(6px) scale(0.98)' },
          '100%': { opacity: '1', transform: 'translateY(0) scale(1)' },
        },
        // A form that opens over the page — «إضافة سيارة» — rises and settles in.
        'dialog-in': {
          '0%': { opacity: '0', transform: 'translateY(14px) scale(0.96)' },
          '100%': { opacity: '1', transform: 'translateY(0) scale(1)' },
        },
        'menu-in': {
          '0%': { opacity: '0', transform: 'translateY(-4px) scale(0.98)' },
          '100%': { opacity: '1', transform: 'translateY(0) scale(1)' },
        },
        'slide-up': {
          '0%': { opacity: '0', transform: 'translateY(10px)' },
          '100%': { opacity: '1', transform: 'translateY(0)' },
        },
        // Round 34 D — «تبديل بين سيارتين»: a pressed arrow's glyph nudges toward the card that
        // receives (along its own arrow in the drawing — the glyph's turn carries it on screen),
        // twice in the 1.4s it stays filled (`SWAP_HOLD_MS`); what arrives settles in, and what a
        // rule keeps back flashes rose, in the same time.
        'swap-nudge': {
          '0%, 100%': { transform: 'translateX(0)' },
          '50%': { transform: 'translateX(3px)' },
        },
        'swap-nudge-back': {
          '0%, 100%': { transform: 'translateX(0)' },
          '50%': { transform: 'translateX(-3px)' },
        },
        'swap-arrive': {
          '0%': { opacity: '0.2', transform: 'scale(0.97)' },
          '100%': { opacity: '1', transform: 'scale(1)' },
        },
        'swap-flash': {
          '0%, 100%': { backgroundColor: 'rgb(244 63 94 / 0.12)' },
          '50%': { backgroundColor: 'rgb(244 63 94 / 0.34)' },
        },
      },
      animation: {
        'fade-in': 'fade-in 150ms ease-out',
        'drop-in': 'drop-in 260ms cubic-bezier(0.16, 1, 0.3, 1)',
        'pop-in': 'pop-in 190ms cubic-bezier(0.16, 1, 0.3, 1)',
        'dialog-in': 'dialog-in 280ms cubic-bezier(0.16, 1, 0.3, 1)',
        'menu-in': 'menu-in 130ms cubic-bezier(0.16, 1, 0.3, 1)',
        'slide-up': 'slide-up 220ms cubic-bezier(0.16, 1, 0.3, 1)',
        'swap-nudge': 'swap-nudge 700ms cubic-bezier(0.45, 0, 0.55, 1) 2',
        'swap-nudge-back': 'swap-nudge-back 700ms cubic-bezier(0.45, 0, 0.55, 1) 2',
        'swap-arrive': 'swap-arrive 450ms cubic-bezier(0.16, 1, 0.3, 1)',
        'swap-flash': 'swap-flash 700ms ease-in-out 2',
      },
    },
  },
  plugins: [
    // The fuel boards' card lines size by the room their own column has, not by the screen's
    // width — the side menu, open or folded, changes that room at the same screen size. A line
    // that fits stays one table-like line; one that does not keeps the card's name whole on top
    // and its boxes, still in columns, under it.
    plugin(({ addVariant }) => {
      addVariant('fuel-grid', '@container fuel-rows (min-width: 50rem)');
      addVariant('fuel-line', '@container fuel-rows (min-width: 71rem)');
      addVariant('fuel-wide', '@container fuel-rows (min-width: 80rem)');
    }),
  ],
} satisfies Config;
