// Flat ESLint config for the whole monorepo.
// Layer/module boundary rules follow docs/01-business/module-hierarchy.md §1
// and are machine-enforced here (ADR-001, ADR-003).
import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import boundaries from 'eslint-plugin-boundaries';
import reactHooks from 'eslint-plugin-react-hooks';

export default tseslint.config(
  {
    ignores: [
      '**/dist/**',
      '**/node_modules/**',
      '**/coverage/**',
      'apps/web/postcss.config.cjs',
      'apps/web/tailwind.config.ts',
    ],
  },

  js.configs.recommended,
  ...tseslint.configs.recommended,

  // Type-aware rules for TS sources.
  {
    files: ['**/*.ts', '**/*.tsx'],
    languageOptions: {
      parserOptions: {
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
      },
    },
    rules: {
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/no-floating-promises': 'error',
      '@typescript-eslint/no-misused-promises': ['error', { checksVoidReturn: false }],
      '@typescript-eslint/consistent-type-imports': ['error', { fixStyle: 'inline-type-imports' }],
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_' }],
      'no-restricted-syntax': [
        'error',
        {
          selector: "MemberExpression[object.name='console']",
          message: 'console.* is banned — use the Pino logger (ADR-012).',
        },
      ],
    },
  },

  // Backend layer boundaries (Layer 1 platform · Layer 2 modules · Layer 3 shared · Layer 4 infrastructure).
  {
    files: ['apps/api/src/**/*.ts'],
    plugins: { boundaries },
    settings: {
      'boundaries/root-path': import.meta.dirname,
      'boundaries/elements': [
        { type: 'shared', pattern: 'apps/api/src/shared/**' },
        { type: 'infrastructure', pattern: 'apps/api/src/infrastructure/**' },
        { type: 'platform', pattern: 'apps/api/src/platform/**' },
        { type: 'modules', pattern: 'apps/api/src/modules/**' },
        { type: 'app', pattern: 'apps/api/src/*.ts', mode: 'file' },
      ],
    },
    rules: {
      'boundaries/element-types': [
        'error',
        {
          default: 'disallow',
          message:
            '${file.type} may not import ${dependency.type} — see docs/01-business/module-hierarchy.md §1',
          rules: [
            { from: 'shared', allow: ['shared'] },
            { from: 'infrastructure', allow: ['infrastructure', 'shared'] },
            { from: 'platform', allow: ['platform', 'shared', 'infrastructure'] },
            { from: 'modules', allow: ['modules', 'platform', 'shared'] },
            { from: 'app', allow: ['app', 'platform', 'modules', 'shared', 'infrastructure'] },
          ],
        },
      ],
    },
  },

  // Automation seam (ADR-018 decision 1, design D-A2). Business modules — and the Automation
  // module itself — reach an automation runtime through `platform/automation`'s barrel and no
  // other path. Deep imports would let a module take a dependency on a provider, which is the one
  // coupling the whole seam exists to prevent; ADR-018 permits n8n on a scope condition, and a
  // condition that can change must not be load-bearing in twenty modules.
  //
  // Scoped to files OUTSIDE platform/automation, so the seam's own internals import each other
  // freely. This is a rule rather than a convention because a seam everyone has to remember is a
  // seam that lasts until the first deadline.
  {
    files: ['apps/api/src/**/*.ts'],
    ignores: ['apps/api/src/platform/automation/**'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['**/platform/automation/*', '**/platform/automation/*/**'],
              message:
                "Import from 'platform/automation' (the barrel) — never a provider or internal. See ADR-018 and docs/02-architecture/automation-service.md.",
            },
          ],
        },
      ],
    },
  },

  // The Attendance → Payroll seam (PY-4, attendance design §15.1 / D-PR-07 Option A). Payroll may
  // read attendance ONLY through the frozen feed, and only from its one port file. Raw day rows,
  // punches and the freeze call are all out of reach.
  //
  // This is a rule rather than a convention because the attendance barrel exports the day model
  // itself: one convenient import inside a service, and Payroll would be pricing a month whose
  // truth was still moving — the exact failure the freeze exists to prevent. A seam everyone has
  // to remember is a seam that lasts until the first deadline.
  {
    files: ['apps/api/src/modules/hr/payroll/**/*.ts'],
    ignores: [
      // Exactly two doors, and both are named here: the read port that prices a period (PY-4)
      // and the freeze port the payroll run calls (PY-6). Nothing else in payroll may reach
      // attendance at all.
      'apps/api/src/modules/hr/payroll/compensation/attendance-quantity.port.ts',
      'apps/api/src/modules/hr/payroll/runs/attendance-freeze.port.ts',
    ],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['**/attendance', '**/attendance/**'],
              message:
                'Payroll reaches attendance through two ports only: compensation/attendance-quantity.port.ts (reads the frozen feed) and runs/attendance-freeze.port.ts (calls the freeze). See the attendance design §15.1, PY-4 and PY-6.',
            },
          ],
        },
      ],
    },
  },

  // PY-10 — the legacy `employment.allowances[]` list may not re-enter the payroll CALCULATION.
  //
  // The decisions are frozen (docs/12-planning/payroll-legacy-allowances-migration.md): the list is
  // historical/audit data, it is never a payroll source, and Pay Items are the operational single
  // source of truth. Payroll has in fact never read these amounts — it reads only whether the list
  // is non-empty, to raise `legacyAllowancesIgnored`.
  //
  // That distinction is one property access wide. `employee.employment.allowances.length > 0` is a
  // fact about the record; `.reduce((sum, a) => sum + a.amount, 0)` is money nobody decided to pay.
  // A rule rather than a convention, because the array sits on the same document the salary does
  // and the tempting line is a short one.
  {
    files: ['apps/api/src/modules/hr/payroll/**/*.ts'],
    ignores: [
      // One door: the service that turns "is the list non-empty?" into the warning. What it may
      // do there is pinned in compensation/legacy-allowances-seam.spec.ts.
      'apps/api/src/modules/hr/payroll/compensation/compensation.service.ts',
    ],
    rules: {
      // Flat config REPLACES a rule's options rather than merging them, so the base block's
      // console ban is restated here — omitting it would quietly switch it off for payroll.
      'no-restricted-syntax': [
        'error',
        {
          selector: "MemberExpression[object.name='console']",
          message: 'console.* is banned — use the Pino logger (ADR-012).',
        },
        {
          selector:
            "MemberExpression[property.name='allowances'][object.property.name='employment']",
          message:
            'PY-10: employment.allowances[] is historical data and never a payroll source. Pay Items are the operational SSoT; the only permitted read is the presence check in compensation.service.ts.',
        },
        {
          selector: "MemberExpression[property.name='allowances'][object.name='employment']",
          message:
            'PY-10: employment.allowances[] is historical data and never a payroll source. Pay Items are the operational SSoT; the only permitted read is the presence check in compensation.service.ts.',
        },
      ],
    },
  },

  // The IT → Fleet seam (docs/12-planning/it-vehicle-checks-design.md §5). The vehicle device checks
  // read Fleet's car list, and only through `it/fleet-boundary.ts`, which exports two read functions
  // and no repository. Anywhere else in IT, a Fleet import would hand the module Fleet's write
  // methods guarded by nothing but a comment — the reason the Operations and Gold boundaries are not
  // the model here. A rule rather than a convention, as the payroll → attendance seam above is.
  {
    files: ['apps/api/src/modules/it/**/*.ts'],
    ignores: ['apps/api/src/modules/it/fleet-boundary.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            // Flat config REPLACES a rule's options rather than merging them, so the automation
            // seam's pattern from the block above is restated here — omitting it would quietly
            // switch that seam off for IT.
            {
              group: ['**/platform/automation/*', '**/platform/automation/*/**'],
              message:
                "Import from 'platform/automation' (the barrel) — never a provider or internal. See ADR-018 and docs/02-architecture/automation-service.md.",
            },
            {
              group: ['**/fleet', '**/fleet/**'],
              message:
                'IT reads Fleet only through modules/it/fleet-boundary.ts (two read functions, no repository). See docs/12-planning/it-vehicle-checks-design.md §5.',
            },
          ],
        },
      ],
    },
  },

  // The ATM → Fleet and ATM → Operations seams (docs/12-planning/atm-crew-board.md §2.3). The ATM
  // crew board reads Fleet's ATM vans only through `atm/fleet-boundary.ts`, and Operations' catalogs
  // (areas, sectors, shift types, the direction rule) only through `atm/operations-boundary.ts`;
  // both export read functions and no repository. Anywhere else in ATM, an import of either module
  // would hand ATM their write methods guarded by nothing but a comment. A rule rather than a
  // convention, as the IT → Fleet seam above is.
  {
    files: ['apps/api/src/modules/atm/**/*.ts'],
    ignores: [
      'apps/api/src/modules/atm/fleet-boundary.ts',
      'apps/api/src/modules/atm/operations-boundary.ts',
    ],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            // Flat config REPLACES a rule's options rather than merging them, so the automation
            // seam's pattern from the block above is restated here — omitting it would quietly
            // switch that seam off for ATM.
            {
              group: ['**/platform/automation/*', '**/platform/automation/*/**'],
              message:
                "Import from 'platform/automation' (the barrel) — never a provider or internal. See ADR-018 and docs/02-architecture/automation-service.md.",
            },
            {
              group: ['**/fleet', '**/fleet/**'],
              message:
                'ATM reads Fleet only through modules/atm/fleet-boundary.ts (read functions, no repository). See docs/12-planning/atm-crew-board.md §2.3.',
            },
            {
              group: ['**/operations', '**/operations/**'],
              message:
                'ATM reads Operations only through modules/atm/operations-boundary.ts (the catalogs, read only). See docs/12-planning/atm-crew-board.md §2.3.',
            },
          ],
        },
      ],
    },
  },

  // The stock ledger's one door (docs/03-decisions/ADR-050, decision 2; administration-module-phase-5.md
  // §7.6). A movement and the balance it moves are written together or not at all, by one function in
  // one folder. A document of the module that could import the ledger's model, repository or balances
  // could write one without the other, or a second copy of the guard; so it reaches the ledger through
  // `warehouses/stock/index.ts`. The index list names the models and writes through none. A rule rather
  // than a convention, as the seams above are.
  {
    files: ['apps/api/src/modules/administration/**/*.ts'],
    ignores: [
      'apps/api/src/modules/administration/warehouses/stock/**',
      'apps/api/src/modules/administration/administration-indexes.ts',
    ],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            // Flat config REPLACES a rule's options rather than merging them, so the automation
            // seam's pattern from the block above is restated here — omitting it would quietly
            // switch that seam off for this module.
            {
              group: ['**/platform/automation/*', '**/platform/automation/*/**'],
              message:
                "Import from 'platform/automation' (the barrel) — never a provider or internal. See ADR-018 and docs/02-architecture/automation-service.md.",
            },
            {
              group: ['**/stock/*', '!**/stock/index'],
              message:
                'Stock moves only through warehouses/stock/index.ts (postStockLegs), which writes the movement and the balance together. See docs/03-decisions/ADR-050-stock-is-a-movement-ledger-owned-by-warehouses.md.',
            },
          ],
        },
      ],
    },
  },

  // A gold customer's company id is the ONE value that keeps one customer from reading another's
  // metal, so the type that carries it — `PortalCompany` — has exactly one producer: the cast
  // inside `requireGoldPortal`, which mints it only after proving the binding against the database.
  //
  // A second cast anywhere would defeat the whole scheme quietly, because the tempting line is
  // short and reads as a formality: `req.query.companyId as PortalCompany`. It is banned as syntax
  // rather than left to review, and the one legitimate site is the only file exempted.
  {
    files: ['apps/api/src/modules/gold/**/*.ts'],
    ignores: ['apps/api/src/modules/gold/portal/portal-scope.ts'],
    rules: {
      // Flat config REPLACES a rule's options rather than merging them, so the base block's
      // console ban is restated here.
      'no-restricted-syntax': [
        'error',
        {
          selector: "MemberExpression[object.name='console']",
          message: 'console.* is banned — use the Pino logger (ADR-012).',
        },
        {
          selector: "TSAsExpression > TSTypeReference[typeName.name='PortalCompany']",
          message:
            'PortalCompany is minted only by requireGoldPortal, after the binding is proved against the database. Take one as a parameter instead of casting.',
        },
      ],
    },
  },

  // Scripts, the deck generator and config files run under Node without the app logger.
  {
    files: [
      'scripts/**',
      'tools/**',
      '*.config.{js,ts}',
      '**/*.config.{js,ts}',
      '**/vite.config.ts',
    ],
    languageOptions: {
      globals: {
        process: 'readonly',
        console: 'readonly',
        URL: 'readonly',
        // Node 18+ ships these as globals; scripts that talk HTTP use them directly.
        fetch: 'readonly',
        AbortSignal: 'readonly',
      },
    },
    rules: {
      'no-restricted-syntax': 'off',
    },
  },

  // The National-ID spike's own front end and its end-to-end suite. Browser JS served straight to
  // a page by the spike's test harness — no bundler, no TypeScript, exactly like `public/` above —
  // plus Playwright specs that run under Node. Neither is part of the app's build; they are linted
  // (the repository lints everything that is JS) and so each needs its environment declared, or
  // every browser global reads as `no-undef`.
  {
    files: ['spikes/**/tools/**/*.js', 'spikes/**/e2e/**/*.{js,mjs}'],
    languageOptions: {
      globals: {
        // Window-scoped browser globals the spike's reader page uses.
        window: 'readonly',
        document: 'readonly',
        location: 'readonly',
        history: 'readonly',
        localStorage: 'readonly',
        performance: 'readonly',
        console: 'readonly',
        fetch: 'readonly',
        URL: 'readonly',
        AbortSignal: 'readonly',
        Event: 'readonly',
        EventSource: 'readonly',
        Image: 'readonly',
        CSSRule: 'readonly',
        btoa: 'readonly',
        createImageBitmap: 'readonly',
        getComputedStyle: 'readonly',
        matchMedia: 'readonly',
        requestAnimationFrame: 'readonly',
        setTimeout: 'readonly',
        clearInterval: 'readonly',
        setInterval: 'readonly',
        IntersectionObserver: 'readonly',
        PerformanceObserver: 'readonly',
        ResizeObserver: 'readonly',
        // Playwright's config and specs run under Node.
        process: 'readonly',
      },
    },
  },

  // The service worker ships from `public/` verbatim — no bundler, no TypeScript — so it is plain
  // JS running in a worker global scope rather than a window one.
  {
    files: ['apps/web/public/sw.js'],
    languageOptions: {
      globals: {
        self: 'readonly',
        caches: 'readonly',
        fetch: 'readonly',
        Request: 'readonly',
        Response: 'readonly',
        URL: 'readonly',
      },
    },
  },

  // The card-capture guide ships from `public/` the same way, but into a PAGE rather than a
  // worker: it is loaded on demand by the National-ID reader and drives the camera, so it is
  // window-scoped. Kept byte-identical to the spike's own copy, which is linted under the
  // `spikes/**/tools` block below with the same set.
  {
    files: ['apps/web/public/capture-guide.js'],
    languageOptions: {
      globals: {
        window: 'readonly',
        document: 'readonly',
        console: 'readonly',
        fetch: 'readonly',
        URL: 'readonly',
        Image: 'readonly',
        Event: 'readonly',
        performance: 'readonly',
        getComputedStyle: 'readonly',
        matchMedia: 'readonly',
        requestAnimationFrame: 'readonly',
        setTimeout: 'readonly',
        setInterval: 'readonly',
        clearInterval: 'readonly',
        createImageBitmap: 'readonly',
        IntersectionObserver: 'readonly',
        ResizeObserver: 'readonly',
      },
    },
  },

  /**
   * The Rules of Hooks, enforced — the gap that let React error #310 reach production.
   *
   * A hooks-order violation is invisible to every other gate: it typechecks, it builds, and the
   * component renders correctly right up until the render where the count changes. Then React
   * throws "Rendered more hooks than during the previous render" — in production, minified to a
   * number, on whichever screen the user happened to open. No test in this repo can catch it
   * either: the web harness renders to static markup, so it never performs a SECOND render of the
   * same component, which is the only moment the mismatch exists.
   *
   * `rules-of-hooks` is the one check that sees it, and it sees it statically, in every file.
   * Errors, not warnings — a warning here is a production crash nobody read.
   *
   * `exhaustive-deps` is deliberately NOT enabled: it is a correctness HEURISTIC with a large
   * false-positive surface, and this codebase documents its intentional dependency omissions in
   * prose beside them. Turning it on would mean either mass-disabling it or churning working
   * effects. `rules-of-hooks` has no such ambiguity — every report is a real defect.
   */
  {
    files: ['apps/web/src/**/*.ts', 'apps/web/src/**/*.tsx'],
    plugins: { 'react-hooks': reactHooks },
    rules: {
      'react-hooks/rules-of-hooks': 'error',
    },
  },

  // Tests may use non-null assertions and looser typing ergonomics.
  {
    files: ['**/*.spec.ts', 'apps/api/tests/**'],
    rules: {
      '@typescript-eslint/no-non-null-assertion': 'off',
    },
  },
);
