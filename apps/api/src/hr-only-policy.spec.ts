import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { env } from './infrastructure/config/env';
import {
  HR_ONLY_ROLE_KEY_PREFIX,
  classifyIdentifier,
  classifyPermissionKeys,
  derivedHrRoleKey,
  hrPermissionKeysOf,
  isDerivedHrRoleKey,
  parseIdentifierList,
} from './hr-only-policy';

const registry = new Map<string, string>([
  ['applicant.view', 'hr'],
  ['applicant.create', 'hr'],
  ['employee.view', 'hr'],
  ['fleetVehicle.view', 'fleet'],
  ['itAsset.view', 'it'],
  ['user.view', 'platform'],
]);

describe('classifyPermissionKeys', () => {
  it('calls a role holding only HR permissions hr-only', () => {
    expect(classifyPermissionKeys(['applicant.view', 'employee.view'], registry)).toBe('hr-only');
  });

  it('calls a role holding nothing from HR non-hr', () => {
    expect(classifyPermissionKeys(['fleetVehicle.view', 'user.view'], registry)).toBe('non-hr');
  });

  it('calls a role holding both mixed — the case that needs rewriting, not revoking', () => {
    expect(classifyPermissionKeys(['applicant.view', 'fleetVehicle.view'], registry)).toBe('mixed');
  });

  it('calls a role granting nothing empty', () => {
    expect(classifyPermissionKeys([], registry)).toBe('empty');
  });

  it('treats an unregistered permission key as non-HR', () => {
    // A key the registry does not know — left behind by a retired module, or a typo in a
    // hand-edited role. Counting it as HR would let an unreviewed grant survive the confinement.
    expect(classifyPermissionKeys(['ghost.view'], registry)).toBe('non-hr');
    expect(classifyPermissionKeys(['applicant.view', 'ghost.view'], registry)).toBe('mixed');
  });
});

describe('hrPermissionKeysOf', () => {
  it('keeps the HR keys and drops everything else', () => {
    expect(
      hrPermissionKeysOf(
        ['applicant.view', 'fleetVehicle.view', 'employee.view', 'user.view'],
        registry,
      ).sort(),
    ).toEqual(['applicant.view', 'employee.view']);
  });

  it('deduplicates, so a key held through two roles is granted once', () => {
    expect(hrPermissionKeysOf(['applicant.view', 'applicant.view'], registry)).toEqual([
      'applicant.view',
    ]);
  });

  it('never invents a key that was not held', () => {
    // The confinement may only ever narrow: `applicant.create` exists in the catalog but is not
    // in this role, and must not appear in its derivative.
    expect(hrPermissionKeysOf(['applicant.view', 'fleetVehicle.view'], registry)).toEqual([
      'applicant.view',
    ]);
  });
});

describe('derived role keys', () => {
  it('keys a derivative on its source role', () => {
    expect(derivedHrRoleKey('abc123')).toBe(`${HR_ONLY_ROLE_KEY_PREFIX}abc123`);
  });

  it('gives two different source roles two different derivatives', () => {
    // What stops a narrow user's access from being widened when a broader user is confined.
    expect(derivedHrRoleKey('roleA')).not.toBe(derivedHrRoleKey('roleB'));
  });

  it('recognizes its own derivatives and nothing else', () => {
    expect(isDerivedHrRoleKey(derivedHrRoleKey('abc123'))).toBe(true);
    expect(isDerivedHrRoleKey('super-admin')).toBe(false);
    expect(isDerivedHrRoleKey(null)).toBe(false);
  });
});

describe('classifyIdentifier', () => {
  it('reads a name: identifier as a name lookup, trimmed', () => {
    expect(classifyIdentifier('name: Hany Example ')).toEqual({
      kind: 'name',
      value: 'Hany Example',
    });
  });

  it('reads anything containing @ as an email', () => {
    expect(classifyIdentifier('rami@ecms.local')).toEqual({
      kind: 'email',
      value: 'rami@ecms.local',
    });
  });

  it('reads everything else as a username', () => {
    expect(classifyIdentifier('h.example')).toEqual({ kind: 'username', value: 'h.example' });
  });

  it('rejects blank and prefix-only identifiers rather than matching everyone', () => {
    expect(classifyIdentifier('   ')).toBeNull();
    expect(classifyIdentifier('name:')).toBeNull();
    expect(classifyIdentifier('name:   ')).toBeNull();
  });
});

describe('parseIdentifierList', () => {
  it('splits on commas and newlines and trims', () => {
    expect(parseIdentifierList('name:Hany Example, rami@ecms.local\n h.example ')).toEqual([
      'name:Hany Example',
      'rami@ecms.local',
      'h.example',
    ]);
  });

  it('drops blanks, so a trailing comma configures nothing extra', () => {
    expect(parseIdentifierList('a@b.local,,\n,')).toEqual(['a@b.local']);
  });

  it('returns nothing for an empty configuration', () => {
    expect(parseIdentifierList('')).toEqual([]);
    expect(parseIdentifierList('   ')).toEqual([]);
  });

  it('parses a configured list of emails and usernames', () => {
    expect(parseIdentifierList('a@ecms.local, b@ecms.local\n m.essam')).toEqual([
      'a@ecms.local',
      'b@ecms.local',
      'm.essam',
    ]);
  });
});

describe('the shipped configuration', () => {
  it('names nobody in code — the accounts are set in the deployment, never in the repository', async () => {
    // Until the 2026-12 security review the default held four staff addresses. The repository is no
    // place for people's addresses: production sets `HR_ONLY_USER_IDENTIFIERS` in its variables.
    const saved = process.env.HR_ONLY_USER_IDENTIFIERS;
    delete process.env.HR_ONLY_USER_IDENTIFIERS;
    vi.resetModules();
    try {
      const fresh = await import('./infrastructure/config/env');
      expect(parseIdentifierList(fresh.env.HR_ONLY_USER_IDENTIFIERS)).toEqual([]);
    } finally {
      if (saved !== undefined) process.env.HR_ONLY_USER_IDENTIFIERS = saved;
      vi.resetModules();
    }
  });

  it('documents the variable by email, never by name, with invented addresses only', () => {
    const line = readFileSync(new URL('../../../.env.example', import.meta.url), 'utf8')
      .split('\n')
      .find((text) => text.startsWith('HR_ONLY_USER_IDENTIFIERS='));
    const identifiers = parseIdentifierList(line?.slice('HR_ONLY_USER_IDENTIFIERS='.length) ?? '');
    expect(identifiers.length).toBeGreaterThan(0);
    for (const identifier of identifiers) {
      expect(classifyIdentifier(identifier)?.kind, identifier).toBe('email');
      expect(identifier.endsWith('@ecms.local'), identifier).toBe(true);
    }
  });

  it('does not enable name identifiers', () => {
    // Emails and usernames are unique in this system; a display name is not. Confining an account
    // through a field two people can share is the one way this goes wrong quietly, so the fallback
    // has to be switched on deliberately.
    expect(env.HR_ONLY_ALLOW_NAME_IDENTIFIERS).toBe(false);
  });
});
