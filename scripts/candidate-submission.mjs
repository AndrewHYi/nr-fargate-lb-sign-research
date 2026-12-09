import { closeSync, openSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { compileCandidate } from './candidate-compiler.mjs';
import { readCandidates, submissionsDirectory, validateCandidates } from './candidate-manifest.mjs';
import { gradedSource } from './candidate-provenance.mjs';

export async function verifySubmissions(directory = submissionsDirectory, get) {
  const records = readCandidates(directory);
  for (const record of records) {
    const expected = Buffer.from(compileCandidate(await gradedSource(record, get)));
    if (!readFileSync(join(directory, record.id + '.js')).equals(expected)) {
      throw new Error(record.id + '.js does not match the graded src/index.ts at ' + record.commit);
    }
  }
  return records.length;
}

export async function addSubmission(record, directory = submissionsDirectory, get) {
  validateCandidates([...readCandidates(directory), record]);
  const javascript = compileCandidate(await gradedSource(record, get));
  const path = join(directory, record.id + '.js');
  const json = join(directory, record.id + '.json');
  const created = new Map();
  let complete = false;
  try {
    for (const file of [path, json]) created.set(file, openSync(file, 'wx'));
    writeFileSync(created.get(path), javascript);
    writeFileSync(created.get(json), JSON.stringify(record, null, 2) + '\n');
    readCandidates(directory);
    complete = true;
  } finally {
    for (const [file, descriptor] of created) {
      closeSync(descriptor);
      if (!complete) unlinkSync(file);
    }
  }
}

const usage = 'Usage: candidate-submission.mjs verify | add --id SLUG --label NAME --repository OWNER/REPO --commit SHA --pull-request N --run-id N';

async function main([command, ...args]) {
  if (command === 'verify' && !args.length) {
    const count = await verifySubmissions();
    console.log('Verified candidate submissions: ' + count);
    return;
  }
  if (command !== 'add') throw new Error(usage);
  const keys = ['id', 'label', 'repository', 'commit', 'pull-request', 'run-id'];
  const { values } = parseArgs({ args, options: Object.fromEntries(keys.map(key => [key, { type: 'string' }])) });
  if (keys.some(key => !values[key]) || ![values['pull-request'], values['run-id']].every(n => /^[1-9]\d*$/.test(n))) {
    throw new Error(usage);
  }
  const { id, label, repository, commit } = values;
  await addSubmission({ id, label, repository, commit, pullRequest: Number(values['pull-request']), runId: Number(values['run-id']) });
  console.log('Added candidates/submissions/' + id + '.json and ' + id + '.js');
}

if (import.meta.main) {
  main(process.argv.slice(2)).catch(error => { console.error(error.message); process.exitCode = 1; });
}
