import assert from 'node:assert/strict';
import { buildGallery } from './build-gallery.mjs';
import { copyFile, cp, mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { fixtureBytes, fixtureHash, fixtureHashForRun, scenarios, validateCase, validateImageReceipt, validateSummary } from '../proof/evidence.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const output = process.argv[2];
assert.ok(output, 'Usage: node site/build.mjs OUTPUT_DIRECTORY');
await mkdir(output, { recursive: true });
// The importer updates each demo's index only after validating the whole AWS artifact.
async function indexedRun(demo) {
  const index = await readFile(path.join(root, 'demos', demo, 'recordings/README.md'), 'utf8');
  const [, verified] = index.split('<!-- verified-aws-run -->');
  if (verified === undefined) return null;
  const section = verified.split('<!-- end-verified-aws-run -->');
  const match = /^\[Workflow run ([1-9]\d*-[1-9]\d*)\]\(/m.exec(section[0]);
  assert.ok(section.length === 2 && match, 'Invalid verified AWS recording index for ' + demo);
  return match[1];
}

function validateMinio(report, scenario) {
  assert.equal(report.environment, 'Local MinIO');
  assert.equal(report.scenario, scenario);
  assert.equal(report.distinctTemporarySessions, true);
  assert.equal(report.remainingMultipartUploads, 0);
  for (const component of ['parent', 'evaporate', 'sublimate', 'library']) {
    const revision = report.provenance[component];
    assert.match(revision.commit, /^[0-9a-f]{40}$/);
    assert.equal(revision.dirty, false);
  }
  validateCase(scenario, report.parts);
  if (['success', 'control'].includes(scenario)) {
    assert.equal(report.outcome, 'complete');
    assert.equal(report.downloadedSha256, fixtureHashForRun(report.run));
    assert.equal(report.downloadedBytes, fixtureBytes);
    if (report.downloadedSha256 === fixtureHash) validateImageReceipt(report.image);
  } else {
    assert.equal(report.uploadPromise, 'rejected');
    assert.equal(report.completedObjects, 0);
  }
}

const awsRun = await indexedRun('evaporate');
assert.equal(await indexedRun('sublimate'), awsRun, 'Both demo pins must select the same AWS run');
const samples = {};
for (const [scenario, demo] of Object.entries(scenarios)) {
  const directory = path.join(root, 'demos', demo, 'recordings', awsRun ?? 'minio');
  const report = JSON.parse(await readFile(path.join(directory, scenario + '.json'), 'utf8'));
  if (awsRun) validateSummary(report, awsRun, scenario);
  else validateMinio(report, scenario);
  if (samples.control) {
    assert.equal(report.run, samples.control.run, 'Recording run mismatch');
    assert.equal(report.region, samples.control.region, 'Recording region mismatch');
    assert.deepEqual(report.revisions ?? report.provenance, samples.control.revisions ?? samples.control.provenance,
      'Recording revision mismatch');
  }
  for (const ext of ['json', 'webm']) {
    await copyFile(path.join(directory, scenario + '.' + ext), path.join(output, scenario + '.' + ext));
  }
  samples[scenario] = report;
}

const html = await readFile(new URL('./index.html', import.meta.url), 'utf8');
let environment;
if (awsRun) {
  const [runId, attempt] = awsRun.split('-');
  const workflow = 'https://github.com/AndrewHYi/nr-fargate-lb-sign-research/actions/runs/' + runId + '/attempts/' + attempt;
  environment = '<strong>Recorded on commercial AWS</strong> · An internal Application Load Balancer routed the signing requests to two Fargate tasks. Amazon S3 verified the uploads in ' +
    samples.control.region + '. <a href="' + workflow + '">View the proof run</a>.';
} else {
  environment = '<strong>Recorded on local MinIO</strong> · Chromium, a reverse proxy, two signer processes and two STS sessions. The commercial AWS Fargate run is pending.';
}
let rendered = html.replace('{{ENVIRONMENT}}', environment)
  .replace('{{STORAGE}}', awsRun ? 'Amazon S3' : 'MinIO')
  .replace('{{DIGEST}}', samples.success.downloadedSha256);
for (const scenario of ['cross', 'success']) {
  if (!awsRun) {
    const source = path.join(root, 'demos', scenarios[scenario], 'recordings/minio', scenario + '.jpg');
    await copyFile(source, path.join(output, scenario + '.jpg'));
  }
  rendered = rendered.replace('{{' + scenario + 'Poster}}', awsRun ? '' : ' poster="' + scenario + '.jpg"');
}
await writeFile(path.join(output, 'index.html'), rendered);
await copyFile(new URL('./style.css', import.meta.url), path.join(output, 'style.css'));
await copyFile(new URL('./live-links.js', import.meta.url), path.join(output, 'live-links.js'));
// A current gallery entry takes precedence over a historical redirect.
await cp(new URL('./redirects/', import.meta.url), output, { recursive: true });
await buildGallery(root, output);
