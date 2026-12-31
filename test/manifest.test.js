import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';

const { locales, settingsSchema } = JSON.parse(readFileSync('manifest.json', 'utf8'));

test('English and Spanish have the same texts', () => {
  expect(Object.keys(locales.es)).toEqual(Object.keys(locales.en));
});

test('every text the code uses exists', () => {
  const code = ['src/index.js', 'src/open.js', 'src/send.js', 'src/edit.js', 'src/lib/build.js', 'src/lib/blocks.js', 'src/lib/warnings.js', 'src/ui/preview.js', 'src/ui/editor.js', 'src/ui/code.js'].map((file) => readFileSync(file, 'utf8')).join('');
  const used = [...code.matchAll(/'((?:action|preview|warn|button|normal|send|copy|test|edit|block|compose)\.[\w.]+)'/g)].map((match) => match[1]);
  used.push('action.edit', 'action.reuse', 'block.signature', 'action.preview', ...['visual', 'html', 'preview', 'bold', 'italic', 'underline', 'problem.unclosed', 'problem.extra', 'problem.tag', 'problem.comment', 'problem.unknown', 'priority.high', 'priority.normal', 'priority.low', 'align.left', 'align.center', 'align.right'].map((key) => `edit.${key}`), ...['title', 'text', 'button', 'list', 'columns', 'table', 'divider', 'space', 'up', 'down', 'copy', 'remove'].map((key) => `block.${key}`), ...['Find', 'Replace', 'next', 'previous', 'all', 'match_case', 'regexp', 'by_word', 'replace', 'replace_all', 'close'].map((key) => `code.${key}`), 'preview.desktop', 'preview.mobile', 'preview.to', 'preview.cc', 'preview.bcc', ...Object.values(settingsSchema).flatMap((field) => [field.label, field.description]));
  expect(used.filter((key) => !(key in locales.en))).toEqual([]);
});
