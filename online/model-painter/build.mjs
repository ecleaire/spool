import {build} from 'esbuild';
import {createHash} from 'node:crypto';
import {mkdirSync, readFileSync, writeFileSync, lstatSync, readdirSync} from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

export async function buildModelPainter(output) {
  const bundle = await build({
    entryPoints: [fileURLToPath(new URL('./painter.js', import.meta.url))],
    bundle: true,
    format: 'esm',
    minify: true,
    target: 'es2022',
    legalComments: 'eof',
    write: false,
  });
  const script = bundle.outputFiles[0].contents;
  const css = readFileSync(new URL('./painter.css', import.meta.url));
  const assetVersion = bytes => createHash('sha256').update(bytes).digest('hex').slice(0, 16);
  const html = readFileSync(new URL('./index.html', import.meta.url), 'utf8')
    .replace('./painter.js', './painter.js?v=' + assetVersion(script))
    .replace('./painter.css', './painter.css?v=' + assetVersion(css));
  const directory = path.join(output, 'model-painter');
  const assets = {'index.html': html, 'painter.js': script, 'painter.css': css};
  mkdirSync(directory, {recursive: true});
  if (!lstatSync(directory).isDirectory() || readdirSync(directory).some(name =>
    !Object.hasOwn(assets, name) || !lstatSync(path.join(directory, name)).isFile()
  )) throw Error('Unexpected file in the model painter output.');
  for (const [name, content] of Object.entries(assets)) writeFileSync(path.join(directory, name), content);
}
