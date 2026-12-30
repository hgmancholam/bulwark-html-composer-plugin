import { expect, test } from 'vitest';
import { disallowedLicenses, refusedCode } from '../scripts/checks.mjs';

test('finds licenses that are not allowed', () => {
  const lock = { packages: { '': {}, a: { license: 'MIT' }, b: { license: '(MPL-2.0 OR Apache-2.0)' }, c: { license: 'GPL-3.0' }, d: {} } };
  expect(disallowedLicenses(lock)).toEqual(['c: GPL-3.0', 'd: no license']);
});

test('finds code that Bulwark refuses', () => {
  expect(refusedCode('el.innerHTML = x; document.write(y)')).toEqual(['innerHTML assignment', 'document.write']);
  expect(refusedCode('const html = el.textContent')).toEqual([]);
});
