import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { compileCandidate } from '../scripts/candidate-compiler.mjs';
import { readCandidates, validateCandidate, validateCandidates } from '../scripts/candidate-manifest.mjs';
import { gradedBrowserModule, upstream } from '../scripts/candidate-provenance.mjs';
import { addSubmission, verifySubmissions } from '../scripts/candidate-submission.mjs';

const commit = '1'.repeat(40);
const base = '2'.repeat(40);
const merge = '3'.repeat(40);
const record = { id: 'sample', label: 'Sample', repository: 'interviewee/assignment', commit, pullRequest: 7, runId: 19 };
const source = "throw new Error('candidate code must run only in a browser');\nexport default class Upload { value: number = 2; }\n";
const sourceBytes = Buffer.from(source);
const blob = createHash('sha1').update('blob ' + sourceBytes.length + '\0').update(sourceBytes).digest('hex');
const root = '/repos/' + upstream;
const path = '.github/workflows/grade.yml';
const grader = 'c5bff54690334efba1a16ea4b2891d4245adb7bf';
const success = { status: 'completed', conclusion: 'success' };
const endpoints = {
  pr: root + '/pulls/7', run: root + '/actions/runs/19', workflow: root + '/actions/workflows/grade.yml',
  history: root + '/compare/' + base + '...main?per_page=1', grader: root + '/contents/' + path + '?ref=' + base,
  comparison: root + '/compare/' + base + '...' + commit + '?per_page=1',
  jobs: root + '/actions/runs/19/attempts/2/jobs?per_page=100', merge: root + '/git/commits/' + merge,
  source: '/repos/' + record.repository + '/contents/src/index.ts?ref=' + commit
};

function fixture() {
  const pr = { number: 7, state: 'closed', base: { ref: 'main', repo: { full_name: upstream } },
    head: { sha: '4'.repeat(40), repo: { full_name: record.repository, private: false } } };
  const run = { id: 19, workflow_id: 91, path, event: 'pull_request', ...success, run_attempt: 2,
    repository: { full_name: upstream }, head_repository: { full_name: record.repository }, head_sha: commit,
    display_title: 'Grade PR #7 at ' + commit + ' against ' + base, pull_requests: [] };
  const job = { name: 'grade', run_id: 19, run_attempt: 2, head_sha: commit, ...success,
    steps: [{ name: 'Grade candidate', ...success }] };
  const data = {
    pr, run, workflow: { id: 91, path }, grader: { sha: grader },
    history: { base_commit: { sha: base }, status: 'ahead' },
    comparison: { base_commit: { sha: base }, files: [{ filename: 'src/index.ts', sha: blob, status: 'modified' }] },
    jobs: { jobs: [job] }, merge: { sha: merge, parents: [{ sha: base }, { sha: commit }] },
    source: { type: 'file', path: 'src/index.ts', sha: blob, size: sourceBytes.length, encoding: 'base64', content: sourceBytes.toString('base64') }
  };
  const get = async url => {
    const key = Object.keys(endpoints).find(k => endpoints[k] === url);
    assert.ok(key, 'unexpected GitHub request: ' + url);
    return data[key];
  };
  return { data, get };
}
function directory(t) {
  const path = mkdtempSync(join(tmpdir(), 'candidate-test-'));
  t.after(() => rmSync(path, { recursive: true, force: true }));
  return path;
}

test('closed fork PR with newer HEAD, missing run PR array, and successful rerun retains its exact grade', async () => {
  const { get } = fixture();
  assert.equal(await gradedBrowserModule(record, get), compileCandidate(source));
});

test('public job receipts remain accessible when a repository token cannot read another repo', async t => {
  const { get } = fixture();
  const previous = process.env.GH_TOKEN;
  process.env.GH_TOKEN = 'fixture-token';
  t.after(() => { if (previous === undefined) delete process.env.GH_TOKEN; else process.env.GH_TOKEN = previous; });
  let anonymousReads = 0;
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    const parsed = new URL(url);
    assert.equal(parsed.origin, 'https://api.github.com');
    const path = parsed.pathname + parsed.search;
    if (path === endpoints.jobs && options.headers.Authorization) {
      return Response.json({ message: 'Resource not accessible by integration' }, { status: 403 });
    }
    if (!options.headers.Authorization) anonymousReads++;
    return Response.json(await get(path));
  });
  assert.equal(await gradedBrowserModule(record), compileCandidate(source));
  assert.equal(anonymousReads, 1);
});

test('reviewed library builds must reproduce the SHA-256 recorded by upstream CI', async () => {
  const { data, get } = fixture();
  data.grader.sha = '99ba3cdd1e60a295f157abc6ca93d3da1957765b';
  const javascript = compileCandidate(source);
  const digest = createHash('sha256').update(javascript).digest('hex');
  await assert.rejects(gradedBrowserModule(record, get), /browser SHA-256/);
  const receipt = { name: 'Graded browser SHA-256 ' + digest, ...success };
  data.jobs.jobs[0].steps.push(receipt);
  assert.equal(await gradedBrowserModule(record, get), javascript);
  receipt.conclusion = 'skipped';
  await assert.rejects(gradedBrowserModule(record, get), /browser SHA-256/);
});

test('a nine-commit grade includes every authored browser test and its successful run', async () => {
  const { data, get } = fixture();
  data.grader.sha = 'b9be981856870a54a66c253277336d49b60466bf';
  const tests = ['setup', 'sliceFile', 'startUpload', 'signParts', 'putPart', 'completeUpload', 'abortUpload', 'add', 'cancel']
    .map(method => ({ filename: 'test/candidate/' + method + '.js', sha: blob, status: 'added' }));
  const files = [tests[0], data.comparison.files[0], ...tests.slice(1)];
  data.comparison.files = files;
  data.comparison.total_commits = 9;
  const javascript = compileCandidate(source);
  data.jobs.jobs[0].steps.push({ name: 'Graded browser SHA-256 ' + createHash('sha256').update(javascript).digest('hex'), ...success });
  const receipt = { name: 'Verify nine candidate-authored browser tests', ...success };
  await assert.rejects(gradedBrowserModule(record, get), /candidate-authored browser tests/);
  data.jobs.jobs[0].steps.push(receipt);
  assert.equal(await gradedBrowserModule(record, get), javascript);
  receipt.conclusion = 'skipped';
  await assert.rejects(gradedBrowserModule(record, get), /candidate-authored browser tests/);
  receipt.conclusion = 'success';
  for (const changed of [
    files.slice(1), [...files, { filename: path, status: 'modified', sha: blob }],
    [...files.slice(0, -1), tests[0]], [...files.slice(0, -1), { ...tests.at(-1), status: 'renamed' }],
  ]) {
    data.comparison.files = changed;
    await assert.rejects(gradedBrowserModule(record, get), /nine paired/);
  }
  data.comparison.files = files;
  data.comparison.total_commits = 1;
  await assert.rejects(gradedBrowserModule(record, get), /nine paired/);
  data.comparison.total_commits = 9;
  data.grader.sha = grader;
  await assert.rejects(gradedBrowserModule(record, get), /Only src/);
});

test('a GitHub test merge must have the exact historical base and submitted head in order', async () => {
  const { data, get } = fixture();
  data.run.head_sha = merge;
  data.jobs.jobs[0].head_sha = merge;
  assert.equal(await gradedBrowserModule(record, get), compileCandidate(source));
  data.merge.parents.reverse();
  await assert.rejects(gradedBrowserModule(record, get), /run head/);
});

test('rejects provenance substitution, skipped grader, and changed source', async t => {
  for (const [name, mutate, error] of [
    ['PR from a different fork', d => { d.pr.head.repo.full_name = 'imposter/assignment'; }, /originate/],
    ['PR targets another base', d => { d.pr.base.ref = 'feature'; }, /upstream main/],
    ['run from a different fork', d => { d.run.head_repository.full_name = 'imposter/assignment'; }, /upstream/],
    ['workflow run in the fork', d => { d.run.repository.full_name = record.repository; }, /upstream/],
    ['push workflow', d => { d.run.event = 'push'; }, /pull_request/],
    ['wrong workflow id', d => { d.run.workflow_id++; }, /grade.yml/],
    ['wrong workflow file', d => { d.run.path = '.github/workflows/other.yml'; }, /grade.yml/],
    ['rerun still running', d => { d.run.status = 'in_progress'; }, /successful/],
    ['different upstream PR number', d => { d.run.display_title = d.run.display_title.replace('#7', '#8'); }, /exact pull request/],
    ['different graded commit', d => { d.run.display_title = d.run.display_title.replace(commit, merge); }, /exact pull request/],
    ['fork-only grading base', d => { d.history.status = 'diverged'; }, /upstream main/],
    ['unreviewed grading workflow', d => { d.grader.sha = merge; }, /reviewed workflow/],
    ['PR also edits grader', d => { d.comparison.files.push({ filename: path }); }, /Only src/],
    ['PR renames a file into candidate source', d => { d.comparison.files[0].status = 'renamed'; }, /Only src/],
    ['missing grade job', d => { d.jobs.jobs = []; }, /Grade candidate/],
    ['different grading attempt', d => { d.jobs.jobs[0].run_attempt = 1; }, /Grade candidate/],
    ['skipped grade step', d => { d.jobs.jobs[0].steps[0].conclusion = 'skipped'; }, /Grade candidate/],
    ['wrong source blob', d => { d.source.sha = merge; }, /blob mismatch/],
    ['another blob passed the upstream check', d => { d.comparison.files[0].sha = merge; }, /blob mismatch/],
    ['file contents changed after grading', d => { d.source.content = Buffer.from('different').toString('base64'); }, /blob mismatch/]
  ]) {
    await t.test(name, async () => {
      const { data, get } = fixture();
      mutate(data);
      await assert.rejects(gradedBrowserModule(record, get), error);
    });
  }
});

test('registers, compiles and verifies byte-for-byte without evaluating submitted code', async t => {
  const dir = directory(t);
  const { get } = fixture();
  await addSubmission(record, dir, get);
  assert.deepEqual(readCandidates(dir), [record]);
  assert.equal(await verifySubmissions(dir, get), 1);
  const path = join(dir, 'sample.js');
  const output = readFileSync(path, 'utf8');
  assert.match(output, /export default class Upload/);
  assert.doesNotMatch(output, /: number/);
  await assert.rejects(addSubmission(record, dir, get), /Duplicate/);
  writeFileSync(path, output + ' ');
  await assert.rejects(verifySubmissions(dir, get), /does not match/);
});

test('bundles the reviewed browser libraries into a reproducible standalone module', () => {
  const usingLibraries = [
    "import ky from 'ky';",
    "import { nanoid } from 'nanoid';",
    "import * as v from 'valibot';",
    "export default class Upload { id() { return v.parse(v.string(), nanoid()); } client() { return typeof ky; } }"
  ].join('\n');
  const built = compileCandidate(usingLibraries);
  assert.equal(compileCandidate(usingLibraries), built);
  assert.doesNotMatch(built, /^import |from ["'](?:ky|valibot|nanoid)["']/m);
});

test('compiler rejects unreviewed imports, reference directives, missing export and type errors', () => {
  for (const code of [
    'import x from "remote"; export default x;', 'export * from "./other";', 'export default import("./other");',
    'type File = import("fs");', 'export default require("./other");',
    '/// <reference path="../other.ts"/>\nexport default 42;'
  ]) assert.throws(() => compileCandidate(code), /reviewed|static imports|reference directives/);
  assert.throws(() => compileCandidate('export const value = 1'), /default export/);
  assert.throws(() => compileCandidate('export default interface A {}'), /default export/);
  assert.throws(() => compileCandidate('// @ts-nocheck\nexport default true;'), /type checking|checking must stay enabled/);
  assert.throws(() => compileCandidate('const x: string = 3; export default x;'), /compilation failed/);
});

test('catalog rejects malformed fields, duplicate claims, or filenames that escape the pair', t => {
  for (const change of [{ id: '../x' }, { repository: 'org/..' }, { repository: 'org/fork?ref=oops' },
    { label: 'Fake\nlabel' }, { commit: 'latest' }, { pullRequest: '7' }, { runId: 1.1 }, { passed: true }]) {
    assert.throws(() => validateCandidate({ ...record, ...change }));
  }
  for (const field of ['id', 'label', 'commit', 'pullRequest', 'runId']) {
    const other = { ...record, id: 'other', label: 'Other', commit: merge, pullRequest: 9, runId: 21, [field]: record[field] };
    assert.throws(() => validateCandidates([record, other]), /Duplicate candidate/);
  }
  const dir = directory(t);
  writeFileSync(join(dir, '.gitkeep'), '');
  assert.deepEqual(readCandidates(dir), []);
  writeFileSync(join(dir, 'other.json'), JSON.stringify(record));
  assert.throws(() => readCandidates(dir), /Missing submission pair/);
  writeFileSync(join(dir, 'other.js'), '');
  assert.throws(() => readCandidates(dir), /match filename/);
  rmSync(join(dir, 'other.json'));
  assert.throws(() => readCandidates(dir), /Missing submission pair/);
  rmSync(join(dir, 'other.js'));
  symlinkSync(join(dir, '.gitkeep'), join(dir, 'surprise.js'));
  assert.throws(() => readCandidates(dir), /regular submission file/);
});
