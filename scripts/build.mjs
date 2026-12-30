import { execFileSync } from 'node:child_process';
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
await build({
  entryPoints: ['src/index.js'],
  outfile: 'dist/index.js',
  bundle: true,
  minify: true,
  format: 'cjs',
  platform: 'neutral',
  mainFields: ['module', 'main'],
  external: ['react', 'react-dom', 'react/jsx-runtime', '@plugin-host', '@plugin-host/ui'],
});
fail('Bulwark would refuse this code:', refusedCode(readFileSync('dist/index.js', 'utf8')));

copyFileSync('manifest.json', 'dist/manifest.json');
execFileSync('zip', ['-qX', 'html-composer.zip', 'manifest.json', 'index.js'], { cwd: 'dist' });
console.log('dist/html-composer.zip');
