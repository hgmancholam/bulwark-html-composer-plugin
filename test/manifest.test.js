import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';

const { locales, settingsSchema } = JSON.parse(readFileSync('manifest.json', 'utf8'));

test('English and Spanish have the same texts', () => {
  expect(Object.keys(locales.es)).toEqual(Object.keys(locales.en));
});

test('every text the code uses exists', () => {
  const code = ['src/index.js', 'src/open.js', 'src/send.js', 'src/ui/preview.js'].map((file) => readFileSync(file, 'utf8')).join('');
  const used = [...code.matchAll(/'((?:action|preview|warn|button|normal|send|copy|test)\.\w+)'/g)].map((match) => match[1]);
  used.push('preview.desktop', 'preview.mobile', 'preview.to', 'preview.cc', 'preview.bcc', ...Object.values(settingsSchema).flatMap((field) => [field.label, field.description]));
  expect(used.filter((key) => !(key in locales.en))).toEqual([]);
});
