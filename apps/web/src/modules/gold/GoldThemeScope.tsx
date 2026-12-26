// Puts the gold vault's skin on while a gold route is on screen, and takes it off when it is not.
//
// It does one thing: stamp `data-module="gold"` on <html>. Everything in `gold-theme.css` hangs off
// that attribute, so this component IS the switch — mounted as the layout route around the gold
// screens and the customer portal, it is on for exactly as long as one of them is.
//
// On <html>, not on a wrapper element, because the gold screens are not all inside the page:
// dialogs, dropdown panels and toasts portal to <body>, and the receiving editor must wear the vault
// as much as the receiving list does.
//
// It also says WHICH look: the redesigned screens wear warm paper (`gold-paper-theme.css`, stamped
// `data-gold-look="paper"`), while the vaults, their settings, the keys and the customer portal keep
// the navy one until their own redesign is approved. When it is, their path leaves `NAVY_SCREENS`.
//
// `useLayoutEffect` rather than `useEffect`: the attribute lands before the first paint, so arriving
// from HR does not flash a slate frame before the navy comes in.
import { useLayoutEffect } from 'react';
import { Outlet, useLocation } from 'react-router-dom';

// The old system's two typefaces, self-hosted. It loaded them from Google Fonts; a vault's screens
// making a third-party request on every load is not something worth porting.
import '@fontsource/tajawal/400.css';
import '@fontsource/tajawal/500.css';
import '@fontsource/tajawal/700.css';
import '@fontsource/cairo/600.css';
import '@fontsource/cairo/700.css';
import '@fontsource/cairo/800.css';
import './gold-theme.css';
import './gold-paper-theme.css';

export const GOLD_MODULE_ATTRIBUTE = 'gold';

/** The gold screens still in the navy look. */
const NAVY_SCREENS = ['/gold/vaults', '/gold/vault-settings', '/gold/keys'];

export type GoldLook = 'paper' | 'navy';
export const goldLook = (pathname: string): GoldLook => {
  const inside = (path: string): boolean => pathname === path || pathname.startsWith(`${path}/`);
  return inside('/gold') && !NAVY_SCREENS.some(inside) ? 'paper' : 'navy';
};

export const GoldThemeScope = (): JSX.Element => {
  const look = goldLook(useLocation().pathname);
  useLayoutEffect(() => {
    const root = document.documentElement;
    root.dataset.module = GOLD_MODULE_ATTRIBUTE;
    return () => {
      // Only take down what this put up — if another module's scope has since claimed the
      // attribute, it is theirs now.
      if (root.dataset.module === GOLD_MODULE_ATTRIBUTE) delete root.dataset.module;
    };
  }, []);
  useLayoutEffect(() => {
    const root = document.documentElement;
    root.dataset.goldLook = look;
    return () => {
      delete root.dataset.goldLook;
    };
  }, [look]);
  return <Outlet />;
};
