import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim();
const paths = ['demos/evaporate', 'demos/sublimate', 'packages/sublimate'];
for (const dir of paths) {
  const line = git('ls-tree', 'HEAD', '--', dir);
  const match = /^160000 commit ([0-9a-f]{40})\t/.exec(line);
  assert.ok(match, dir + ' must be a pinned submodule');
  assert.equal(git('-C', dir, 'rev-parse', 'HEAD'), match[1], dir + ' checkout differs from gitlink');
}
const sha = git('-C', 'packages/sublimate', 'rev-parse', 'HEAD');
const spec = 'git+https://github.com/AndrewHYi/sublimate.git#' + sha;
const pkg = JSON.parse(readFileSync('demos/sublimate/package.json'));
const lock = JSON.parse(readFileSync('demos/sublimate/package-lock.json'));
assert.equal(pkg.dependencies.sublimate, spec);
assert.equal(lock.packages[''].dependencies.sublimate, spec);
const resolved = lock.packages['node_modules/sublimate'].resolved;
assert.match(resolved, new RegExp('^git\\+(?:https://github\\.com/|ssh://git@github\\.com/)AndrewHYi/sublimate\\.git#' + sha + '$'));
console.log('Demo manifest, lockfile, and library gitlink agree at ' + sha);
