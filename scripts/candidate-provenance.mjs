import { createHash } from 'node:crypto';
import { compileCandidate } from './candidate-compiler.mjs';
import { shaPattern, validateCandidate } from './candidate-manifest.mjs';

export const upstream = 'AndrewHYi/seep';
const upstreamPath = '/repos/' + upstream;
const workflowPath = '.github/workflows/grade.yml';
// Preserve previous approved blobs when reviewing a new upstream grader.
const originalWorkflow = 'c5bff54690334efba1a16ea4b2891d4245adb7bf';
const bundleWorkflow = '99ba3cdd1e60a295f157abc6ca93d3da1957765b';
const checkpointWorkflow = 'b9be981856870a54a66c253277336d49b60466bf';
const approvedWorkflows = new Set([originalWorkflow, bundleWorkflow, checkpointWorkflow]);
const checkpoints = ['setup', 'sliceFile', 'startUpload', 'signParts', 'putPart', 'completeUpload', 'abortUpload', 'add', 'cancel'];

async function github(path) {
  const headers = { Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' };
  if (process.env.GH_TOKEN) headers.Authorization = 'Bearer ' + process.env.GH_TOKEN;
  const request = () => fetch('https://api.github.com' + path, { headers, redirect: 'error', signal: AbortSignal.timeout(30_000) });
  let response = await request();
  // A repository-scoped Actions token can lack access to another public
  // repository's jobs. Those same public receipts also allow anonymous reads.
  if (headers.Authorization && response.status === 403 &&
      (await response.clone().json()).message?.includes('not accessible by integration')) {
    delete headers.Authorization;
    response = await request();
  }
  if (!response.ok) throw new Error('GitHub request failed (' + response.status + '): ' + path);
  return response.json();
}

function sameRepository(name, expected) {
  return typeof name === 'string' && name.toLowerCase() === expected.toLowerCase();
}
function successful(item) {
  return item?.status === 'completed' && item.conclusion === 'success';
}

export async function gradedBrowserModule(record, get = github) {
  const { commit, repository, pullRequest, runId } = validateCandidate(record);
  const [pr, run, workflow] = await Promise.all([
    get(upstreamPath + '/pulls/' + pullRequest),
    get(upstreamPath + '/actions/runs/' + runId),
    get(upstreamPath + '/actions/workflows/grade.yml')
  ]);
  if (pr.number !== pullRequest || !sameRepository(pr.base?.repo?.full_name, upstream) || pr.base.ref !== 'main' ||
      !sameRepository(pr.head?.repo?.full_name, repository) || pr.head.repo.private !== false) {
    throw new Error('Pull request must target upstream main and originate in the registered public repository');
  }
  if (run.id !== runId || !sameRepository(run.repository?.full_name, upstream) ||
      !sameRepository(run.head_repository?.full_name, repository) || run.event !== 'pull_request' || !successful(run) ||
      workflow.path !== workflowPath || !Number.isSafeInteger(workflow.id) || run.workflow_id !== workflow.id ||
      run.path !== workflowPath || !Number.isSafeInteger(run.run_attempt) || run.run_attempt < 1) {
    throw new Error('Expected a successful upstream pull_request run of ' + workflowPath);
  }

  // Fork runs can have an empty pull_requests array, and the PR's current head
  // can advance. This immutable run name comes from the reviewed workflow.
  const title = /^Grade PR #(\d+) at ([a-f0-9]{40}) against ([a-f0-9]{40})$/.exec(run.display_title);
  if (!title || title[1] !== String(pullRequest) || title[2] !== commit) {
    throw new Error('Grade run does not identify this exact pull request and commit');
  }
  const base = title[3];
  if (run.head_sha !== commit) {
    if (!shaPattern.test(run.head_sha)) throw new Error('Invalid grade run head');
    const merge = await get(upstreamPath + '/git/commits/' + run.head_sha);
    if (merge.sha !== run.head_sha || merge.parents?.length !== 2 || merge.parents[0].sha !== base || merge.parents[1].sha !== commit) {
      throw new Error('Grade run head must be the registered commit or its exact GitHub test merge');
    }
  }
  const [history, grader, comparison, attempt] = await Promise.all([
    get(upstreamPath + '/compare/' + base + '...main?per_page=1'),
    get(upstreamPath + '/contents/' + workflowPath + '?ref=' + base),
    get(upstreamPath + '/compare/' + base + '...' + commit + '?per_page=1'),
    get(upstreamPath + '/actions/runs/' + runId + '/attempts/' + run.run_attempt + '/jobs?per_page=100')
  ]);
  if (history.base_commit?.sha !== base || !['identical', 'ahead'].includes(history.status) || !approvedWorkflows.has(grader.sha)) {
    throw new Error('Grading base must use a reviewed workflow on upstream main');
  }
  const files = comparison.files ?? [];
  const file = files.find(change => change.filename === 'src/index.ts');
  const hasAuthoredTests = files.length > 1 && grader.sha === checkpointWorkflow;
  if (comparison.base_commit?.sha !== base || file?.status !== 'modified' || !shaPattern.test(file.sha) ||
      (!hasAuthoredTests && files.length !== 1)) {
    throw new Error('Only src/index.ts may differ from the upstream grading base for a source-only submission');
  }
  if (hasAuthoredTests && (comparison.total_commits !== checkpoints.length || files.length !== checkpoints.length + 1 ||
      !checkpoints.every(method => files.some(change => change.filename === 'test/candidate/' + method + '.js' &&
        change.status === 'added' && shaPattern.test(change.sha))))) {
    throw new Error('Expected nine paired commits adding one browser test per Seep method');
  }
  const jobs = attempt.jobs.filter(job => job.name === 'grade');
  const job = jobs[0];
  if (jobs.length !== 1 || job.run_id !== runId || job.run_attempt !== run.run_attempt || job.head_sha !== run.head_sha ||
      !successful(job) || !job.steps?.some(step => step.name === 'Grade candidate' && successful(step))) {
    throw new Error('The latest run attempt must have executed and passed the Grade candidate step');
  }

  if (hasAuthoredTests && !job.steps.some(step => step.name === 'Verify nine candidate-authored browser tests' && successful(step))) {
    throw new Error('The grader must pass the nine candidate-authored browser tests');
  }

  const source = await get('/repos/' + repository + '/contents/src/index.ts?ref=' + commit);
  if (source.path !== file.filename || source.type !== 'file' || source.encoding !== 'base64' || typeof source.content !== 'string') {
    throw new Error('GitHub must return the pinned source file');
  }
  const bytes = Buffer.from(source.content, 'base64');
  const blob = createHash('sha1').update('blob ' + bytes.length + '\0').update(bytes).digest('hex');
  if (source.size !== bytes.length || blob !== source.sha || blob !== file.sha) throw new Error('Candidate source blob mismatch');
  const javascript = compileCandidate(new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes));
  // The original grader only accepted dependency-free TypeScript. Newer
  // graders also record the exact browser bundle that passed their tests.
  if (grader.sha !== originalWorkflow) {
    const digest = createHash('sha256').update(javascript).digest('hex');
    const receipt = job.steps.find(step => step.name === 'Graded browser SHA-256 ' + digest);
    if (!successful(receipt)) throw new Error('Locally built module must match the browser SHA-256 from the passing grade');
  }
  return javascript;
}
