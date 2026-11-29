import { build } from 'esbuild';

await build({
  entryPoints:['src/browser/game.js'],
  outfile:'public/flight-game.js',
  bundle:true,
  minify:true,
  format:'esm',
  target:['es2022'],
  legalComments:'inline',
});
