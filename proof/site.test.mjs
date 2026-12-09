import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { expectedImage, fixtureHash, fixtureBytes, scenarios } from './evidence.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));

test('Pages publishes one complete imported Fargate run and rejects mixed evidence', async t => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'comparison-site-'));
  t.after(() => rm(dir, {recursive: true, force: true}));
  await cp(path.join(root, 'site'), path.join(dir, 'site'), {recursive: true});
  await mkdir(path.join(dir, 'scripts'));
  await cp(path.join(root, 'scripts/candidate-manifest.mjs'), path.join(dir, 'scripts/candidate-manifest.mjs'));
  await mkdir(path.join(dir, 'candidates/submissions'), { recursive: true });
  await mkdir(path.join(dir, 'proof'));
  for (const file of ['evidence.mjs', 'import.mjs']) {
    await cp(path.join(root, 'proof', file), path.join(dir, 'proof', file));
  }
  const run = '42-3';
  const revisions = Object.fromEntries(['parent','evaporate','sublimate','library'].map(k => [k, 'a'.repeat(40)]));
  const execute = (...args) => execFileSync(process.execPath, args, {cwd: dir, stdio: 'pipe'});
  for (const [scenario, demo] of Object.entries(scenarios)) {
    const recordings = path.join(dir, 'demos', demo, 'recordings');
    await mkdir(recordings, {recursive: true});
    await writeFile(path.join(recordings, 'README.md'), '# Recordings\n');
    const base = path.join(dir, 'artifact', demo, 'recordings', run);
    await mkdir(base, {recursive: true});
    // Synthetic importer inputs stay in the test's temporary checkout.
    const parts = Array.from({length: scenario === 'cancel' ? 1 : 6}, (_, i) => ({
      partNumber: i + 1, signerTask: i === 5 && scenario !== 'control' ? 'B' : 'A',
      signerHttpStatus: 200, s3HttpStatus: 200
    }));
    const finished = scenario === 'success' || scenario === 'control';
    const summary = {environment: 'commercial AWS', region: 'us-east-2', run, revisions, scenario, parts,
      outcome: finished ? 'complete' : scenario === 'cross' ? 'failed' : 'cancelled',
      uploadPromise: finished ? 'resolved' : 'rejected'};
    if (demo === 'evaporate') summary.configurationTask = 'A';
    if (scenario === 'cross') Object.assign(parts[5], {s3HttpStatus: 403, s3ErrorCode: 'SignatureDoesNotMatch'});
    if (scenario === 'success') summary.completionHttpStatus = 200;
    if (scenario === 'cancel') summary.abortHttpStatus = 200;
    if (finished) Object.assign(summary, {downloadedBytes: fixtureBytes, downloadedSha256: fixtureHash, fixtureSha256: fixtureHash,
      image: expectedImage});
    else Object.assign(summary, {completedObjects: 0, remainingMultipartUploads: 0});
    await writeFile(path.join(base, scenario + '.json'), JSON.stringify(summary));
    await writeFile(path.join(base, scenario + '.webm'), Buffer.concat([
      Buffer.from([0x1a,0x45,0xdf,0xa3]), Buffer.from('webm test fixture ' + scenario)]));
  }
  execute('proof/import.mjs', run, 'artifact');
  execute('site/build.mjs', 'public');
  const html = await readFile(path.join(dir, 'public/index.html'), 'utf8');
  assert.match(html, /Fargate/);
  assert.match(html, /actions\/runs\/42\/attempts\/3/);
  assert.match(html, /us-east-2/);
  assert.doesNotMatch(html, /pending|poster="(?:cross|success)\.jpg"/);
  for (const [scenario, demo] of Object.entries(scenarios)) {
    for (const ext of ['json', 'webm']) {
      const asset = scenario + '.' + ext;
      assert.deepEqual(await readFile(path.join(dir, 'public', asset)), await readFile(path.join(dir, 'artifact', demo, 'recordings', run, asset)));
    }
  }
  const source = path.join(dir, 'demos/sublimate/recordings', run, 'success.json');
  const report = JSON.parse(await readFile(source));
  report.revisions.library = 'c'.repeat(40);
  await writeFile(source, JSON.stringify(report));
  assert.throws(() => execute('site/build.mjs', 'mixed-revisions'), /revision/i);
  await writeFile(path.join(dir, 'demos/evaporate/recordings/README.md'), '# Recordings\n');
  assert.throws(() => execute('site/build.mjs', 'mixed-runs'), /same.*run/i);
});
