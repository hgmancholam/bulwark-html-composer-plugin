import { copyFileSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { build } from 'esbuild';
import { disallowedLicenses, refusedCode } from './checks.mjs';

const fail = (title, items) => {
  if (items.length === 0) return;
  console.error(`${title}\n  ${items.join('\n  ')}`);
  process.exit(1);
};

fail('Licenses not allowed:', disallowedLicenses(JSON.parse(readFileSync('package-lock.json', 'utf8'))));

rmSync('dist', { recursive: true, force: true });
mkdirSync('dist');
// Not minified: Bulwark's extension directory asks for readable code.
await build({
  entryPoints: ['src/index.js'],
  outfile: 'dist/index.js',
  bundle: true,
  format: 'cjs',
  platform: 'neutral',
  mainFields: ['module', 'main'],
  external: ['react', 'react-dom', 'react/jsx-runtime', '@plugin-host', '@plugin-host/ui'],
});
fail('Bulwark would refuse this code:', refusedCode(readFileSync('dist/index.js', 'utf8')));

copyFileSync('manifest.json', 'dist/manifest.json');
console.log('dist/');
