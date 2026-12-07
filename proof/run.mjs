import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { mkdtemp, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright';
import {
  GetObjectCommand, ListObjectsV2Command, ListMultipartUploadsCommand, PutObjectCommand, S3Client
} from '@aws-sdk/client-s3';
import { check, describeParts, fixtureBytes, fixtureHash, fixtureKey, ProofCheck, s3Location, scenarios, validateCase, validateSummary } from './evidence.mjs';

const {RUN_ID: run, S3_BUCKET: bucket, AWS_REGION: region, BASE_URL: origin} = process.env;
const client = new S3Client({});
const sha = /^[0-9a-f]{40}$/;
const signaturePattern = /^[0-9a-f]{64}$/;
const revisions = Object.fromEntries(['parent', 'evaporate', 'sublimate', 'library'].map(name =>
  [name, process.env[`${name.toUpperCase()}_COMMIT`]]));

async function verifyObject(key) {
  const object = await client.send(new GetObjectCommand({Bucket: bucket, Key: key}));
  const hash = createHash('sha256');
  let bytes = 0;
  for await (const chunk of object.Body) {
    bytes += chunk.length;
    hash.update(chunk);
  }
  const sha256 = hash.digest('hex');
  check(bytes === fixtureBytes && sha256 === fixtureHash, 'downloaded S3 object differs from fixture');
  return {downloadedBytes: bytes, downloadedSha256: sha256, fixtureSha256: fixtureHash};
}

async function verifyCancelled(key) {
  const objects = await client.send(new ListObjectsV2Command({Bucket: bucket, Prefix: key}));
  check(!objects.IsTruncated && !objects.Contents?.length, 'cancelled object still present');
  const active = await client.send(new ListMultipartUploadsCommand({Bucket: bucket, Prefix: key, MaxUploads: 1}));
  const uploads = active.Uploads?.length ?? 0;
  check(!active.IsTruncated && uploads === 0, 'multipart upload still present after cancel settled');
  return {completedObjects: 0, remainingMultipartUploads: uploads};
}

// Compare signatures only in memory. The published rows contain the task label, part number,
// HTTP statuses, and S3's XML error code. They cannot be used to replay a request.
async function capture(response, scenario, observed) {
  const request = response.request();
  const url = new URL(response.url());
  if (url.origin === origin && request.method() === 'POST' && response.ok()) {
    const [, route, demo, api, scenarioPath, op] = url.pathname.split('/');
    if (demo !== scenarios[scenario] || api !== 'api' || scenarioPath !== scenario) return;
    const task = await response.headerValue('x-proof-task');
    check((route === 'a' || route === 'b') && task === route.toUpperCase(), 'API task header differed from ALB route');
    if (op === 'config') observed.configTasks.add(task);
    if (op === 'abort') observed.abortStatus = response.status();
    if (op === 'complete') observed.completeStatus = response.status();
    if (op !== 'sign') return;
    if (demo === 'evaporate') {
      const signature = (await response.text()).trim();
      check(signaturePattern.test(signature), 'invalid legacy signer response');
      observed.issued.set(signature, {task, status: response.status()});
    } else {
      const {urls} = await response.json();
      check(Array.isArray(urls) && urls.length > 0 && urls.length <= 5, 'invalid sign batch');
      for (const {partNumber, url: signed} of urls) {
        const issued = new URL(signed);
        const signature = issued.searchParams.get('X-Amz-Signature');
        check(s3Location(issued, bucket, region) && signaturePattern.test(signature), 'invalid presigned S3 URL');
        observed.issued.set(signature, {task, status: response.status(), part: partNumber, url: signed});
      }
    }
    return;
  }
  const key = s3Location(url, bucket, region);
  if (!key || request.method() !== 'PUT' || !url.searchParams.has('partNumber')) return;
  check(!response.fromServiceWorker() && await response.headerValue('x-amz-request-id'), 'missing S3 response identity');
  const part = Number(url.searchParams.get('partNumber'));
  check(Number.isInteger(part) && part >= 1 && part <= 10000, 'invalid S3 part number');
  const signature = url.searchParams.get('X-Amz-Signature') ??
    /\bSignature=([0-9a-f]{64})/.exec(await request.headerValue('authorization') ?? '')?.[1];
  let code;
  if (response.status() >= 400) {
    code = /<Code>([a-zA-Z][a-zA-Z0-9]{0,79})<\/Code>/.exec(await response.text())?.[1];
    check(code, 'could not extract actual S3 XML error code');
  }
  observed.parts.push({signature, key, part, status: response.status(), code, url: url.href});
}

async function runCase(browser, directory, scenario) {
  const demo = scenarios[scenario];
  const viewport = {width: 1080, height: 800};
  const context = await browser.newContext({viewport, serviceWorkers: 'block', recordVideo: {dir: directory, size: viewport}});
  let releaseHeldParts;
  const held = new Promise(resolve => { releaseHeldParts = resolve; });
  try {
    await context.route('**/*', async route => {
      const request = route.request();
      const url = new URL(request.url());
      if (url.origin === origin) return route.continue();
      if (!s3Location(url, bucket, region)) return route.abort('blockedbyclient');
      if (scenario === 'cancel' && request.method() === 'PUT' && Number(url.searchParams.get('partNumber')) > 1) {
        // Keep the upload in flight until the demo has finished its real backend abort.
        await held;
        return route.abort().catch(() => {});
      }
      return route.continue();
    });
    const page = await context.newPage();
    const observed = {issued: new Map(), parts: [], configTasks: new Set()};
    const pending = [];
    let captureFailure;
    page.on('response', response => {
      pending.push(capture(response, scenario, observed).catch(error => { captureFailure ??= error; }));
    });
    page.setDefaultTimeout(90_000);
    const demoUrl = `${origin}/a/${demo}/?scenario=${scenario}`;
    await page.goto(demoUrl);
    const firstPart = scenario === 'cancel' ? page.waitForResponse(response => {
      const u = new URL(response.url());
      return !!s3Location(u, bucket, region) && response.request().method() === 'PUT' &&
        u.searchParams.get('partNumber') === '1' && response.status() === 200;
    }) : undefined;
    // Attach a handler immediately, including when the upload fails before the first PUT.
    firstPart?.catch(() => {});
    await page.getByTestId('start').click();
    if (firstPart) {
      await firstPart;
      await page.getByTestId('cancel').click();
    }
    const terminal = {control: 'complete', cross: 'failed', success: 'complete', cancel: 'cancelled'}[scenario];
    await page.waitForFunction(expected => document.querySelector('[data-testid="status"]')?.textContent?.trim() === expected,
      terminal, {timeout: 180_000});
    releaseHeldParts();
    await Promise.all(pending);
    if (captureFailure) throw captureFailure;
    check(page.url() === demoUrl, 'demo navigated away from the recording');
    const key = fixtureKey(await page.evaluate(() => window.proof.key), run, scenario);
    const settlement = await page.evaluate(() => window.proof.promiseOutcome);
    check(settlement === (scenario === 'cancel' || scenario === 'cross' ? 'rejected' : 'resolved'), 'unexpected add promise settlement');
    if (demo === 'evaporate') check(observed.configTasks.size === 1 && observed.configTasks.has('A'), 'missing configuration response from A');
    const rows = describeParts(observed.issued, observed.parts, key);
    validateCase(scenario, rows);
    const result = {scenario, outcome: terminal, uploadPromise: settlement, parts: rows};
    if (demo === 'evaporate') result.configurationTask = 'A';
    if (scenario === 'success') {
      check(observed.completeStatus, 'missing backend completion response');
      result.completionHttpStatus = observed.completeStatus;
    }
    if (scenario === 'control' || scenario === 'success') Object.assign(result, await verifyObject(key));
    if (scenario === 'cancel') {
      check(observed.abortStatus, 'missing successful backend abort response');
      Object.assign(result, {abortHttpStatus: observed.abortStatus}, await verifyCancelled(key));
    }
    // Let the recorder capture the final rendered state.
    await page.waitForTimeout(750);
    const video = page.video();
    await context.close();
    return {result, videoPath: await video.path()};
  } finally {
    releaseHeldParts();
    await context.close();
  }
}

async function main() {
  check(/^[1-9][0-9]*-[1-9][0-9]*$/.test(run), 'invalid run id');
  check(/^http:\/\/internal-[a-z0-9.-]+\.elb\.amazonaws\.com$/i.test(origin), 'invalid internal ALB origin');
  check(Object.values(revisions).every(revision => sha.test(revision)), 'missing git revision');
  const dir = await mkdtemp(join(tmpdir(), 'proof-'));
  let browser;
  try {
    browser = await chromium.launch({args: [`--unsafely-treat-insecure-origin-as-secure=${origin}`, '--disable-dev-shm-usage']});
    const outputs = [];
    for (const [scenario, demo] of Object.entries(scenarios)) {
      console.log(`Running ${scenario}`);
      const {result, videoPath} = await runCase(browser, dir, scenario);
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
