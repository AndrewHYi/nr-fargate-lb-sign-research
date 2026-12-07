import assert from 'node:assert/strict';
import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { fixtureBytes, fixtureHash, scenarios, validateCase } from '../proof/evidence.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const output = process.argv[2];
assert.ok(output, 'Usage: node site/build.mjs OUTPUT_DIRECTORY');
await mkdir(output, { recursive: true });
const samples = {};
let recordingRun;
for (const [scenario, demo] of Object.entries(scenarios)) {
  const directory = path.join(root, 'demos', demo, 'recordings/minio');
  const report = JSON.parse(await readFile(path.join(directory, scenario + '.json'), 'utf8'));
  assert.equal(report.environment, 'Local MinIO');
  assert.equal(report.scenario, scenario);
  assert.equal(report.distinctTemporarySessions, true);
  assert.equal(report.remainingMultipartUploads, 0);
  assert.equal(report.run, recordingRun ??= report.run);
  for (const component of ['parent', 'evaporate', 'sublimate', 'library']) {
    const revision = report.provenance[component];
    assert.match(revision.commit, /^[0-9a-f]{40}$/);
    assert.equal(revision.dirty, false);
  }
  validateCase(scenario, report.parts);
  if (['success', 'control'].includes(scenario)) {
    assert.equal(report.outcome, 'complete');
    assert.equal(report.downloadedSha256, fixtureHash);
    assert.equal(report.downloadedBytes, fixtureBytes);
  } else {
    assert.equal(report.uploadPromise, 'rejected');
    assert.equal(report.completedObjects, 0);
  }
  for (const ext of ['json', 'webm']) {
    await copyFile(path.join(directory, scenario + '.' + ext), path.join(output, scenario + '.' + ext));
  }
  samples[scenario] = report;
}

for (const scenario of ['cross','success']) {
  const source = path.join(root, 'demos', scenarios[scenario], 'recordings/minio', scenario + '.jpg');
  await copyFile(source, path.join(output, scenario + '.jpg'));
}
const html = await readFile(new URL('./index.html', import.meta.url), 'utf8');
const rejected = samples.cross.parts.find(row => row.partNumber === 6 && row.s3HttpStatus === 403);
assert.equal(rejected.s3ErrorCode, 'SignatureDoesNotMatch');
assert.equal(samples.success.parts.some(row => row.partNumber === 6 && row.s3HttpStatus === 200), true);
await writeFile(path.join(output, 'index.html'), html.replace('{{DIGEST}}', samples.success.downloadedSha256));
await copyFile(new URL('./style.css', import.meta.url), path.join(output, 'style.css'));
