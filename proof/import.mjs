import { createHash } from 'node:crypto';
import { createReadStream, constants as fsConstants } from 'node:fs';
import { access, copyFile, lstat, mkdir, open, readFile, writeFile } from 'node:fs/promises';
import { dirname, resolve, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { check, scenarios, validateSummary } from './evidence.mjs';

const [run, artifact] = process.argv.slice(2);
check(/^[1-9][0-9]*-[1-9][0-9]*$/.test(run) && artifact, 'usage: node proof/import.mjs RUN_ID-ATTEMPT EXTRACTED_ARTIFACT');
const root = fileURLToPath(new URL('..', import.meta.url));
const labels = {control: 'Task A control', cross: 'Cross-task signing failure', success: 'Two-task upload', cancel: 'Mid-upload cancellation'};
const copies = [];
let revisions;

async function hash(path) {
  const h = createHash('sha256');
  for await (const chunk of createReadStream(path)) h.update(chunk);
  return h.digest('hex');
}

async function exists(path) {
  try { await access(path); return true; }
  catch (e) { if (e.code === 'ENOENT') return false; throw e; }
}

for (const [scenario,demo] of Object.entries(scenarios)) {
  const directory = join(demo, 'recordings', run);
  const base = resolve(artifact, directory);
  const summary = JSON.parse(await readFile(join(base, scenario + '.json'), 'utf8'));
  validateSummary(summary, run, scenario);
  const provenance = ['parent','evaporate','sublimate','library'].map(k => summary.revisions[k]).join('/') + '/' + summary.region;
  check(!revisions || revisions === provenance, 'mixed revisions or regions in evidence');
  revisions = provenance;
  for (const ext of ['webm','json']) {
    const name = scenario + '.' + ext;
    const source = join(base, name);
    const target = join(root, 'demos', directory, name);
    const info = await lstat(source);
    check(info.isFile() && info.size > 0 && info.size < 95 * 1024 * 1024, 'invalid evidence file');
    if (ext === 'webm') {
      const file = await open(source);
      try {
        const {buffer} = await file.read(Buffer.alloc(256));
        check(buffer.readUInt32BE() === 0x1a45dfa3 && buffer.includes('webm'), 'invalid WebM recording');
      } finally { await file.close(); }
    }
    if (await exists(target)) check(await hash(source) === await hash(target), 'conflicting existing recording');
    else copies.push({source, target});
  }
}
for (const {source,target} of copies) {
  await mkdir(dirname(target), {recursive: true});
  await copyFile(source, target, fsConstants.COPYFILE_EXCL);
}
for (const demo of ['evaporate','sublimate']) {
  const path = join(root, 'demos', demo, 'recordings', 'README.md');
  const start = '<!-- verified-aws-run -->';
  const end = '<!-- end-verified-aws-run -->';
  const body = [
    start, '', '## Verified commercial AWS run', '',
    `[Workflow run ${run}](https://github.com/AndrewHYi/nr-fargate-lb-sign-research/actions/runs/${run.split('-')[0]}/attempts/${run.split('-')[1]})`, '',
    ...Object.entries(scenarios).filter(([,app]) => app === demo).map(([s]) =>
      `- ${labels[s]} · [Recording](./${run}/${s}.webm) · [S3 evidence](./${run}/${s}.json)`), '', end,
  ].join('\n');
  let index = await readFile(path, 'utf8');
  index = index.replace('The first commercial AWS recording is pending. ', '');
  if (index.includes(start)) {
    const previous = /\[Workflow run (\d+)-(\d+)\]/.exec(index.slice(index.indexOf(start), index.indexOf(end)));
    const [id, attempt] = run.split('-').map(BigInt);
    if (previous && (BigInt(previous[1]) > id || (BigInt(previous[1]) === id && BigInt(previous[2]) > attempt))) continue;
    check(index.includes(end) && index.indexOf(start) < index.indexOf(end), 'invalid recordings index');
    index = index.slice(0, index.indexOf(start)) + body + index.slice(index.indexOf(end) + end.length);
  } else index = index.trimEnd() + '\n\n' + body + '\n';
  await writeFile(path, index);
}
console.log(`Imported verified recordings for ${run} into both demo checkouts.`);
