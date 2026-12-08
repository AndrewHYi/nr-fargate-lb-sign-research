import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim();
const mode = process.argv[2] ?? '--pinned';
assert.ok(process.argv.length <= 3 && ['--pinned', '--candidate-worktree'].includes(mode),
  'Usage: node scripts/check-pins.mjs [--pinned | --candidate-worktree]');
const allowCandidateCheckout = mode === '--candidate-worktree';
const paths = ['demos/evaporate', 'demos/sublimate', 'packages/sublimate'];
for (const dir of paths) {
  const line = git('ls-tree', 'HEAD', '--', dir);
  const match = /^160000 commit ([0-9a-f]{40})\t/.exec(line);
  assert.ok(match, dir + ' must be a pinned submodule');
  if (dir !== 'demos/sublimate' || !allowCandidateCheckout)
    assert.equal(git('-C', dir, 'rev-parse', 'HEAD'), match[1], dir + ' checkout differs from gitlink');
}
const pkg = JSON.parse(readFileSync('demos/sublimate/package.json'));
const lock = JSON.parse(readFileSync('demos/sublimate/package-lock.json'));
function dependencyPin(name, repository) {
  const spec = pkg.dependencies[name];
  const prefix = 'git+https://github.com/AndrewHYi/' + repository + '.git#';
  assert.ok(spec?.startsWith(prefix), name + ' must install from its own GitHub repository');
  const revision = spec.slice(prefix.length);
  assert.match(revision, /^[0-9a-f]{40}$/);
  assert.equal(lock.packages[''].dependencies[name], spec);
  const installed = lock.packages['node_modules/' + name];
  assert.ok(!installed.link && [spec, spec.replace('https://github.com/', 'ssh://git@github.com/')].includes(installed.resolved),
    name + ' lockfile must resolve to the same commit');
  return revision;
}

assert.equal(dependencyPin('sublimate', 'sublimate'), git('-C', 'packages/sublimate', 'rev-parse', 'HEAD'));
dependencyPin('@sublimate-demo/ferrumist', 'ferrumist');
dependencyPin('@sublimate-demo/rehydrate', 'rehydrate');
dependencyPin('evaporate-patched', 'EvaporateJS');
console.log('Pinned demo checkouts and npm Git dependencies verified.');
