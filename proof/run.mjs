import { createReadStream } from 'node:fs';
import { mkdtemp, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright';
import { PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { check, proofOrigin, ProofCheck, s3Location, scenarios, validateSummary } from './evidence.mjs';
import { runCase } from './browser-case.mjs';

const {RUN_ID: run, S3_BUCKET: bucket, AWS_REGION: region} = process.env;
const origin = proofOrigin(process.env.BASE_URL, region);
const client = new S3Client({});
const sha = /^[0-9a-f]{40}$/;
const revisions = Object.fromEntries(['parent', 'evaporate', 'sublimate', 'library'].map(name =>
  [name, process.env[`${name.toUpperCase()}_COMMIT`]]));

async function main() {
  check(/^[1-9][0-9]*-[1-9][0-9]*$/.test(run), 'invalid run id');
  check(Object.values(revisions).every(revision => sha.test(revision)), 'missing git revision');
  const dir = await mkdtemp(join(tmpdir(), 'proof-'));
  let browser;
  try {
    const args = ['--disable-dev-shm-usage'];
    if (origin.startsWith('http:')) args.push(`--unsafely-treat-insecure-origin-as-secure=${origin}`);
    browser = await chromium.launch({args});
    const outputs = [];
    for (const [scenario, demo] of Object.entries(scenarios)) {
      console.log(`Running ${scenario}`);
      const {result, videoPath} = await runCase(browser, dir, scenario, {origin, client, bucket, run,
        storageKey: url => s3Location(url, bucket, region)});
      const summary = {environment: 'commercial AWS', region, run, revisions, ...result};
      validateSummary(summary, run, scenario);
      const prefix = `evidence/${run}/${demo}/recordings/${run}/${scenario}`;
      outputs.push({prefix, summary, videoPath});
    }
    // Export only validated complete runs. A partial batch can never qualify a failed proof.
    for (const {prefix, summary, videoPath} of outputs) {
      const size = (await stat(videoPath)).size;
      check(size > 0 && size < 95 * 1024 * 1024, 'invalid recording size');
      await client.send(new PutObjectCommand({Bucket: bucket, Key: prefix + '.webm', Body: createReadStream(videoPath), ContentLength: size, ContentType: 'video/webm'}));
      await client.send(new PutObjectCommand({Bucket: bucket, Key: prefix + '.json', Body: JSON.stringify(summary, null, 2) + '\n', ContentType: 'application/json'}));
    }
    console.log('Verified and exported all four cases');
  } finally {
    await browser?.close();
    await rm(dir, {recursive: true, force: true});
    client.destroy();
  }
}

main().catch(error => {
  // SDK and browser errors can include credentials, bucket names, signed URLs or response bodies.
  console.error(error instanceof ProofCheck ? error.message : 'Proof operation failed (browser, timeout or AWS API)');
  process.exitCode = 1;
});
