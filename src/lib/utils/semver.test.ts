import { describe, expect, it } from 'vitest';
import { compareVersions, parseVersion, updateKind, updatePolicy } from './semver.js';

describe('parseVersion', () => {
  it('lit avec ou sans préfixe v', () => {
    expect(parseVersion('1.2.3')).toEqual({ major: 1, minor: 2, patch: 3 });
    expect(parseVersion('v10.0.7')).toEqual({ major: 10, minor: 0, patch: 7 });
  });

  it('refuse les formats inattendus', () => {
    for (const value of ['1.2', '1.2.3-beta', 'latest', '', 'v1.2.x']) {
      expect(() => parseVersion(value), value).toThrow();
    }
  });
});

describe('compareVersions', () => {
  it('compare numériquement, pas alphabétiquement', () => {
    expect(compareVersions('1.10.0', '1.9.0')).toBeGreaterThan(0);
    expect(compareVersions('2.0.0', '10.0.0')).toBeLessThan(0);
    expect(compareVersions('v1.0.0', '1.0.0')).toBe(0);
  });
});

describe('updateKind', () => {
  it('identifie la nature de la mise à jour', () => {
    expect(updateKind('1.0.0', '1.0.1')).toBe('patch');
    expect(updateKind('1.0.4', '1.1.0')).toBe('minor');
    expect(updateKind('1.9.9', '2.0.0')).toBe('major');
  });

  it('ne propose rien à version égale ou plus ancienne', () => {
    expect(updateKind('1.2.0', '1.2.0')).toBeNull();
    expect(updateKind('1.2.0', '1.1.9')).toBeNull();
  });
});

describe('updatePolicy', () => {
  it('applique toujours les correctifs', () => {
    expect(updatePolicy('1.0.0', '1.0.1', true)).toBe('automatic');
    expect(updatePolicy('1.0.0', '1.0.1', false)).toBe('automatic');
  });

  it('respecte le réglage du site pour les mineures', () => {
    expect(updatePolicy('1.0.0', '1.1.0', true)).toBe('automatic');
    expect(updatePolicy('1.0.0', '1.1.0', false)).toBe('manual');
  });

  it('ne déploie jamais une majeure sans clic', () => {
    expect(updatePolicy('1.4.2', '2.0.0', true)).toBe('manual');
  });

  it('ne fait rien quand le site est à jour', () => {
    expect(updatePolicy('1.1.0', '1.1.0', true)).toBe('none');
  });
});
