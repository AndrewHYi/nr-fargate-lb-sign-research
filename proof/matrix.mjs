import { existsSync, realpathSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import { check, ProofCheck, scenarios, validateCandidateParts, validateSummary } from './evidence.mjs';
import { validateCatalog } from '../demos/sublimate/implementations/catalog.mjs';

const defaultCatalog = new URL('../demos/sublimate/implementations/catalog.json', import.meta.url);

export async function readCatalog(path = process.env.DEMO_CATALOG || defaultCatalog) {
  return validateCatalog(JSON.parse(await readFile(path, 'utf8')));
}

export async function checkHostedCatalog(origin, expected) {
  const response = await fetch(origin + '/a/sublimate/implementations.json', {redirect: 'error'});
  check(response.ok && isDeepStrictEqual(await response.json().catch(() => undefined), expected),
    'served implementation catalog differs from the pinned catalog');
}

export function proofCases(catalog) {
  const cases = Object.keys(scenarios).map(scenario => ({scenario}));
  for (const implementation of catalog) {
    for (const scenario of ['success', 'cancel']) cases.push({scenario, implementation});
  }
  return cases;
}

export function demoPath({scenario, implementation}) {
  const query = new URLSearchParams({scenario});
  if (implementation) query.set('implementation', implementation.id);
  return '/a/' + scenarios[scenario] + '/?' + query;
}

export function artifactPath({scenario, implementation}, run) {
  if (implementation) return 'experiments/' + implementation.id + '/' + scenario;
  return run ? scenarios[scenario] + '/recordings/' + run + '/' + scenario : scenario;
}

export async function runMatrix(catalog, exercise) {
  const failures = [];
  for (const experiment of proofCases(catalog)) {
    const name = artifactPath(experiment);
    console.log('Running ' + name);
    try {
      await exercise(experiment);
    } catch (error) {
      // Browser and SDK errors can contain signed URLs and temporary credentials.
      const reason = error instanceof ProofCheck ? error.message : 'browser, timeout, filesystem or storage operation failed';
      console.error(name + ' failed: ' + reason);
      failures.push(name);
    }
  }
  check(!failures.length, 'proof failed for ' + failures.join(', '));
}

export function validateReceipt(summary, run, {scenario, implementation}) {
  if (!implementation) return validateSummary(summary, run, scenario);
  const {implementation: selected, implementationSha256, ...archivedFields} = summary;
  check(selected === implementation.id, 'candidate receipt has the wrong implementation');
  check(typeof implementationSha256 === 'string' && /^[0-9a-f]{64}$/.test(implementationSha256),
    'candidate receipt lacks a module digest');
  validateSummary(archivedFields, run, scenario, validateCandidateParts);
}

if (process.argv[1] && existsSync(process.argv[1]) && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  const run = process.argv[2];
  check(/^[1-9][0-9]*-[1-9][0-9]*$/.test(run), 'expected a run id and attempt');
  for (const experiment of proofCases(await readCatalog())) console.log(artifactPath(experiment, run));
}
