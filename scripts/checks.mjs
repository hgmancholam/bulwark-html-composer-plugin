// OSI-approved licenses that allow commercial use and modification (NFR-10).
const ALLOWED = new Set(['MIT', 'MIT-0', 'ISC', '0BSD', 'BSD-2-Clause', 'BSD-3-Clause', 'Apache-2.0', 'MPL-2.0']);

/** Packages in package-lock.json whose license is not on the list. */
export function disallowedLicenses(lock) {
  return Object.entries(lock.packages)
    .filter(([path, { license }]) => path && !String(license).replace(/^\(|\)$/g, '').split(' OR ').some((id) => ALLOWED.has(id)))
    .map(([path, { license }]) => `${path}: ${license ?? 'no license'}`);
}

/** What makes Bulwark refuse a plugin an administrator uploads. */
export function refusedCode(code) {
  const refused = {
    'innerHTML assignment': /innerHTML\s*=/,
    'document.write': /document\.write/,
    'document.cookie': /document\.cookie/,
    'eval()': /\beval\s*\(/,
    'new Function()': /\bnew\s+Function\s*\(/,
  };
  return Object.keys(refused).filter((name) => refused[name].test(code));
}
