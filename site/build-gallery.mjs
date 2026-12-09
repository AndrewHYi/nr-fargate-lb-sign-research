import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { readCandidates } from '../scripts/candidate-manifest.mjs';

const upstream = 'https://github.com/AndrewHYi/seep';

export function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, char => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  })[char]);
}

function provenance({ repository, commit, pullRequest, runId }) {
  return `<ul class="provenance">
    <li><a href="https://github.com/${escapeHtml(repository)}/tree/${commit}">${escapeHtml(repository)} @ <code>${commit.slice(0, 12)}</code></a></li>
    <li><a href="${upstream}/pull/${pullRequest}">Submission #${pullRequest}</a></li>
    <li><a href="${upstream}/actions/runs/${runId}">Contract test run</a></li>
  </ul>`;
}

export async function buildGallery(root, output, homeLabel = 'Comparison recordings') {
  const submissions = path.join(root, 'candidates/submissions');
  const records = await readCandidates(submissions);
  const gallery = await readFile(new URL('./candidates.html', import.meta.url), 'utf8');
  const rows = records.map(record => `<article class="candidate">
    <h2>${escapeHtml(record.label)}</h2>
    ${provenance(record)}
    <a class="run-link" href="candidates/${record.id}/${record.commit}/">Run upload demo</a>
  </article>`);
  await writeFile(path.join(output, 'candidates.html'), gallery.replace('{{HOME_LABEL}}', escapeHtml(homeLabel)).replace('{{SUBMISSIONS}}', () => rows.join('\n') ||
    '<p class="empty-gallery">No candidate implementations have been accepted yet.</p>'));
  if (!records.length) return;

  const assets = path.join(output, 'candidate-assets');
  await mkdir(assets, { recursive: true });
  for (const name of ['demo.js', 'storage.js', 'worker.js', 'sandbox.html']) {
    await copyFile(new URL('./candidates/' + name, import.meta.url), path.join(assets, name));
  }
  await copyFile(path.join(root, 'demos/sublimate/fixture.js'), path.join(assets, 'fixture.js'));
  const demo = await readFile(new URL('./candidates/demo.html', import.meta.url), 'utf8');
  for (const record of records) {
    const directory = path.join(output, 'candidates', record.id, record.commit);
    await mkdir(directory, { recursive: true });
    const current = record.commit + '/';
    await writeFile(path.join(directory, '..', 'index.html'), `<!doctype html>
<html lang="en"><meta charset="utf-8"><title>${escapeHtml(record.label)}</title>
<meta http-equiv="refresh" content="0; url=${current}">
<p><a href="${current}">Open ${escapeHtml(record.label)}</a></p></html>`);
    await copyFile(path.join(submissions, record.id + '.js'), path.join(directory, 'implementation.js'));
    await writeFile(path.join(directory, 'index.html'), demo
      .replace('{{PROVENANCE}}', () => provenance(record))
      .replaceAll('{{LABEL}}', () => escapeHtml(record.label)));
  }
}
