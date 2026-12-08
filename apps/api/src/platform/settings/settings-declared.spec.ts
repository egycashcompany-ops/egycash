// `isSettingDeclared(key)` — whether a setting is declared on this server, asked WITHOUT a throw
// (docs/12-planning/atm-crew-board.md §16, S8). A module that reads another module's setting by its
// contracts key asks this first: when that module is not loaded the key is undeclared, and
// `settingsService.resolve` would refuse it (`SETTING_UNKNOWN_KEY`) — an exception is not a probe.
import { afterEach, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { clearSettingRegistry, declareSetting, isSettingDeclared } from './index';

afterEach(() => clearSettingRegistry());

describe('isSettingDeclared', () => {
  it('is true for a declared key, and false for any other — never a throw', () => {
    declareSetting({
      key: 'synthetic.declared',
      description: 'a synthetic setting',
      schema: z.array(z.string()),
      defaultValue: [],
      allowedScopes: ['organization'],
    });
    expect(isSettingDeclared('synthetic.declared')).toBe(true);
    expect(isSettingDeclared('synthetic.undeclared')).toBe(false);
    expect(isSettingDeclared('')).toBe(false);
  });

  it('follows the registry: a key cleared away is no longer declared', () => {
    declareSetting({
      key: 'synthetic.cleared',
      description: 'a synthetic setting',
      schema: z.boolean(),
      defaultValue: false,
      allowedScopes: ['organization'],
    });
    clearSettingRegistry();
    expect(isSettingDeclared('synthetic.cleared')).toBe(false);
  });
});
