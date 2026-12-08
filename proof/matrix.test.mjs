import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {once} from 'node:events';
import {mkdtemp, rm, symlink, writeFile} from 'node:fs/promises';
import {createServer} from 'node:http';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {test} from 'node:test';
import {fileURLToPath} from 'node:url';
import {artifactPath, checkHostedCatalog, demoPath, proofCases, readCatalog, runMatrix, validateReceipt} from './matrix.mjs';
import {expectedImage, fixtureBytes, fixtureHash} from './evidence.mjs';

const first = {id: 'one', label: 'First'};
const second = {id: 'two', label: 'Second'};
const run = '42-1';

test('both scenarios for every pinned uploader produce distinct URLs and evidence paths', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'candidate-catalog-'));
  t.after(() => rm(dir, {recursive: true, force: true}));
  const path = join(dir, 'catalog.json');
  await writeFile(path, JSON.stringify([first, second]));
  const matrix = proofCases(await readCatalog(path));
  assert.deepEqual(matrix.slice(0, 4).map(c => artifactPath(c, run)), [
    'evaporate/recordings/42-1/control', 'evaporate/recordings/42-1/cross',
    'sublimate/recordings/42-1/success', 'sublimate/recordings/42-1/cancel',
  ]);
  assert.deepEqual(matrix.slice(0, 4).map(c => artifactPath(c)), ['control', 'cross', 'success', 'cancel']);
  assert.deepEqual(matrix.slice(4).map(c => artifactPath(c, run)), [
    'experiments/one/success', 'experiments/one/cancel', 'experiments/two/success', 'experiments/two/cancel',
  ]);
  for (const sample of matrix.slice(4)) {
    assert.equal(artifactPath(sample), artifactPath(sample, run));
    assert.equal(demoPath(sample), '/a/sublimate/?scenario=' + sample.scenario + '&implementation=' + sample.implementation.id);
  }
  const cli = fileURLToPath(new URL('matrix.mjs', import.meta.url));
  const symlinked = join(dir, 'enumerate.mjs');
  await symlink(cli, symlinked);
  assert.deepEqual(execFileSync(process.execPath, [symlinked, run], {
    env: {...process.env, DEMO_CATALOG: path}, encoding: 'utf8',
  }).trim().split('\n'), matrix.map(c => artifactPath(c, run)));

  for (const catalog of [[first, first], [{...first, id: '../outside'}], [{...first, id: 'sublimate'}],
    [{...first, label: 'bad\nlabel'}], [first, {...second, label: first.label}]]) {
    await writeFile(path, JSON.stringify(catalog));
    await assert.rejects(readCatalog(path));
  }
});

test('a missing, stale, or altered hosted catalog fails against the independent runner input', async t => {
  let status = 200, catalog = [first, second];
  const server = createServer((req, res) => {
    assert.equal(req.url, '/a/sublimate/implementations.json');
    res.writeHead(status, {'Content-Type': 'application/json'}).end(JSON.stringify(catalog));
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => server.close(resolve)));
  const origin = 'http://127.0.0.1:' + server.address().port;
  const expected = [first, second];
  await checkHostedCatalog(origin, expected);
  for (catalog of [[], [first], [first, {...second, label: 'different'}]]) {
    await assert.rejects(checkHostedCatalog(origin, expected), /differs/);
  }
  status = 404;
  catalog = expected;
  await assert.rejects(checkHostedCatalog(origin, expected), /differs/);
});

test('experiment receipts require the selected identity and the original sanitized evidence', () => {
  const revisions = Object.fromEntries(['parent', 'library', 'sublimate', 'evaporate'].map(k => [k, 'a'.repeat(40)]));
  const summary = {environment: 'commercial AWS', region: 'us-west-2', run, revisions, scenario: 'cancel',
    outcome: 'cancelled', uploadPromise: 'rejected', abortHttpStatus: 200, completedObjects: 0, remainingMultipartUploads: 0,
    parts: [{partNumber: 1, signerTask: 'A', signerHttpStatus: 200, s3HttpStatus: 200}]};
  const candidate = {scenario: 'cancel', implementation: first};
  const receipt = {...summary, implementation: first.id, implementationSha256: 'f'.repeat(64)};
  validateReceipt(summary, run, {scenario: 'cancel'});
  validateReceipt(receipt, run, candidate);
  assert.throws(() => validateReceipt(summary, run, candidate));
  assert.throws(() => validateReceipt({...receipt, implementation: second.id}, run, candidate));
  assert.throws(() => validateReceipt({...receipt, implementationSha256: 'sensitive'}, run, candidate));
  assert.throws(() => validateReceipt(receipt, run, {scenario: 'cancel'}));
  assert.throws(() => validateReceipt({...receipt, credentials: 'sensitive'}, run, candidate));
  assert.throws(() => validateReceipt({...receipt, completedObjects: 1}, run, candidate));
});

test('a final candidate batch can include parts five and six while preserving the two-task proof', () => {
  const revisions = Object.fromEntries(['parent', 'library', 'sublimate', 'evaporate'].map(k => [k, 'a'.repeat(40)]));
  const parts = Array.from({length: 6}, (_, i) => ({
    partNumber: i + 1, signerTask: i < 4 ? 'A' : 'B', signerHttpStatus: 200, s3HttpStatus: 200,
  }));
  const baseline = {environment: 'commercial AWS', region: 'us-west-2', run, revisions, parts, scenario: 'success',
    outcome: 'complete', uploadPromise: 'resolved', completionHttpStatus: 200,
    downloadedBytes: fixtureBytes, downloadedSha256: fixtureHash, fixtureSha256: fixtureHash, image: expectedImage};
  const receipt = {...baseline, implementation: first.id, implementationSha256: 'a'.repeat(64)};
  const candidate = {scenario: 'success', implementation: first};
  validateReceipt(receipt, run, candidate);
  assert.throws(() => validateReceipt(baseline, run, {scenario: 'success'}), /signer for part 5/);
  for (const signerTask of ['A', 'B']) {
    assert.throws(() => validateReceipt({...receipt, parts: parts.map(row => ({...row, signerTask}))}, run, candidate));
  }
  assert.throws(() => validateReceipt({...receipt, parts: parts.slice(1)}, run, candidate));
});

test('a failed candidate still exercises later scenarios and candidates and publishes only sanitized errors', async t => {
  const visited = [];
  const errors = [];
  t.mock.method(console, 'log', () => {});
  t.mock.method(console, 'error', line => errors.push(line));
  await assert.rejects(runMatrix([first, second], async experiment => {
    const name = artifactPath(experiment);
    visited.push(name);
    if (name === 'experiments/one/success' || name === 'experiments/two/cancel') throw Error('SECRET');
  }), /experiments\/one\/success, experiments\/two\/cancel/);
  assert.deepEqual(visited, proofCases([first, second]).map(e => artifactPath(e)));
  assert.equal(errors.length, 2);
  assert.ok(errors.every(line => !line.includes('SECRET')));
});
