import { copyFile, mkdir, rm, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { readCatalog } from '../proof/matrix.mjs';
import { buildGallery, escapeHtml } from './build-gallery.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const output = path.join(root, 'demos/sublimate/session-gallery');
await rm(output, { recursive: true, force: true });
await mkdir(output);
await buildGallery(root, output, 'All AWS demos');
await copyFile(new URL('./style.css', import.meta.url), path.join(output, 'style.css'));

const demos = [
  ['Before · EvaporateJS', '/a/evaporate/?scenario=cross'],
  ['After · Sublimate', '/a/sublimate/?scenario=success'],
  ...(await readCatalog()).map(({ id, label }) =>
    ['After · ' + label, '/a/sublimate/?scenario=success&implementation=' + id])
];
await writeFile(path.join(output, 'index.html'), `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Upload demos | Fargate signing research</title><link rel="stylesheet" href="style.css"></head>
<body><header class="mast"><span>Fargate signing research</span>
<nav aria-label="Demo navigation"><a href="candidates.html">Candidate implementations</a></nav></header>
<main><h1>Upload demos</h1>
<p class="intro">What happens when a different server signs the last part of an upload?</p>
<div class="checks"><section><h2>Try it with Amazon S3</h2><p>Start with EvaporateJS to see S3 reject part 6. Then try an After demo with the same 36 MiB image.</p>
<ul>${demos.map(([label, href]) => '<li><a href="' + escapeHtml(href) + '">' + escapeHtml(label) + '</a></li>').join('\n')}</ul></section>
<section><h2>Try the Seep take-home</h2><p>Open <a href="candidates.html">the Seep gallery</a> to run a candidate’s uploader. The browser checks all six parts, shows the finished image and lets you cancel an upload. The image stays in your tab.</p></section></div>
</main></body></html>\n`);
