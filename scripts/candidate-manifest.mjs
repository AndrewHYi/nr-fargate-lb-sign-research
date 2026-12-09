import { lstatSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const submissionsDirectory = fileURLToPath(new URL('../candidates/submissions/', import.meta.url));
export const shaPattern = /^[0-9a-f]{40}$/;
const fields = ['commit', 'id', 'label', 'pullRequest', 'repository', 'runId'];
const slug = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;
const repositoryName = /^[a-z\d](?:[a-z\d-]{0,37}[a-z\d])?\/[\w.-]{1,100}$/i;

export function validateCandidate(record) {
  if (!record || typeof record !== 'object' || Object.keys(record).sort().join(' ') !== fields.join(' ')) {
    throw new Error('Expected candidate fields ' + fields.join(', '));
  }
  const { id, label, repository, commit, pullRequest, runId } = record;
  if (typeof id !== 'string' || id.length > 64 || !slug.test(id)) throw new Error('Invalid candidate id');
  if (typeof label !== 'string' || !label || label !== label.trim() || label.length > 80 || /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(label)) {
    throw new Error('Invalid candidate label');
  }
  if (typeof repository !== 'string' || !repositoryName.test(repository) || /\/\.{1,2}$/.test(repository)) {
    throw new Error('Expected repository as owner/name');
  }
  if (typeof commit !== 'string' || !shaPattern.test(commit)) throw new Error('Expected a full lowercase commit SHA');
  for (const value of [pullRequest, runId]) {
    if (!Number.isSafeInteger(value) || value < 1) throw new Error('Expected positive integer pullRequest and runId');
  }
  return record;
}

export function validateCandidates(records) {
  const seen = new Set();
  for (const record of records) {
    const { id, label, repository, commit, pullRequest, runId } = validateCandidate(record);
    for (const key of [
      'id ' + id, 'label ' + label.normalize('NFC').toLowerCase(), 'revision ' + repository.toLowerCase() + '@' + commit,
      'upstream PR ' + pullRequest, 'grade run ' + runId
    ]) {
      if (seen.has(key)) throw new Error('Duplicate candidate ' + key);
      seen.add(key);
    }
  }
  return records;
}

export function readCandidates(directory = submissionsDirectory) {
  if (directory instanceof URL) directory = fileURLToPath(directory);
  if (!lstatSync(directory).isDirectory()) throw new Error('Expected a submissions directory');
  const files = readdirSync(directory, { withFileTypes: true });
  const names = new Set(files.map(file => file.name));
  const records = [];
  for (const file of files) {
    const { name } = file;
    if (!file.isFile()) throw new Error('Expected a regular submission file: ' + name);
    if (name === '.gitkeep') continue;
    const match = /^(.+)\.(json|js)$/.exec(name);
    if (!match || !slug.test(match[1])) throw new Error('Unexpected submission file: ' + name);
    const [, id, extension] = match;
    if (!names.has(id + (extension === 'json' ? '.js' : '.json'))) throw new Error('Missing submission pair for ' + id);
    if (extension === 'json') {
      const record = validateCandidate(JSON.parse(readFileSync(join(directory, name), 'utf8')));
      if (id !== record.id) throw new Error('Candidate id must match filename: ' + name);
      records.push(record);
    }
  }
  return validateCandidates(records.sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}
