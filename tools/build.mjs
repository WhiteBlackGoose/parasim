// Bundles src/ into the single file index.html.
import { build } from 'esbuild';
import { readFileSync, writeFileSync } from 'node:fs';
const root = new URL('..', import.meta.url).pathname;
const { outputFiles } = await build({
  entryPoints: [root + 'src/main.js'], bundle: true, minify: true, format: 'iife', target: 'es2021', write: false, legalComments: 'eof', charset: 'utf8',
});
const page = readFileSync(root + 'src/index.html', 'utf8'), code = outputFiles[0].text.replaceAll('</script', '<\\/script');
writeFileSync(root + 'index.html', page.replace('/*GAME*/', () => code));
console.log('index.html', Math.round((page.length + code.length) / 1024), 'KiB');
