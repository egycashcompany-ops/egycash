// «شبكة أجهزة البصمة»: a machine's page on a PC with no WebGL keeps every control. The 3D view's
// failure stops at its own boundary, which shows an empty layer — not the app's crash screen — and
// the page puts the view inside that boundary.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { ErrorBoundary } from '../../../../platform/app/ErrorBoundary';
import { VIEWER_FALLBACK, ViewerBoundary } from './ViewerBoundary';

const HERE = dirname(fileURLToPath(import.meta.url));

describe('the 3D view fails on its own', () => {
  it('shows the empty layer, not the crash screen, when the renderer cannot be made', () => {
    const boundary = new ErrorBoundary({ fallback: VIEWER_FALLBACK, children: null });
    boundary.state = ErrorBoundary.getDerivedStateFromError(
      new Error('Error creating WebGL context.'),
    );
    // The page's own error-free tree is what renders; this boundary only ever swaps in the layer.
    boundary.state = { ...boundary.state, staleBuild: false };
    expect(boundary.render()).toBe(VIEWER_FALLBACK);
    expect(renderToStaticMarkup(VIEWER_FALLBACK)).toBe(
      '<span aria-hidden="true" class="absolute inset-0"></span>',
    );
  });

  it('renders the view itself while nothing has failed', () => {
    expect(
      renderToStaticMarkup(
        <ViewerBoundary>
          <b>view</b>
        </ViewerBoundary>,
      ),
    ).toBe('<b>view</b>');
  });

  it('is the boundary the machine page puts around the view', () => {
    const page = readFileSync(join(HERE, '../../pages/FingerprintMachinePage.tsx'), 'utf8')
      .replace(/^\s*\/\/.*$/gmu, '')
      .replace(/\{\/\*[\s\S]*?\*\/\}/gu, '');
    // The view, inside the boundary, with the boundary still open around it.
    const inside = /<ViewerBoundary>((?:(?!<\/ViewerBoundary>)[\s\S])*)<\/ViewerBoundary>/u.exec(
      page,
    );
    expect(inside?.[1]).toMatch(/<Suspense\b[\s\S]*<TerminalViewer\b/u);
    expect(page.match(/<TerminalViewer\b/gu)).toHaveLength(1);
    expect(page).not.toMatch(/fallback=\{null\}/u);
  });
});
