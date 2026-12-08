import { createHash } from 'node:crypto';
import { GetObjectCommand, ListObjectsV2Command, ListMultipartUploadsCommand } from '@aws-sdk/client-s3';
import { check, describeParts, fixtureBytes, fixtureHash, fixtureKey, scenarios, validateCandidateParts, validateCase } from './evidence.mjs';
import { demoPath } from './matrix.mjs';
import { checkNoImageLink, checkSourceImage, verifySignedImage } from './image-link.mjs';

const signaturePattern = /^[0-9a-f]{64}$/;

export async function checkedImplementation(page, expected = {id: 'sublimate', label: 'Sublimate'}) {
  const heading = page.getByTestId('implementation');
  const selected = await page.evaluate(() => window.proof.implementation);
  check(selected === expected.id && await heading.getAttribute('data-implementation') === selected &&
    await heading.isVisible() && (await heading.innerText()).includes(expected.label),
    'constructed uploader or visible implementation differs from the selected case');
  return selected;
}

async function verifyObject(client, bucket, key) {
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

async function verifyCancelled(client, bucket, key) {
  const objects = await client.send(new ListObjectsV2Command({Bucket: bucket, Prefix: key}));
  check(!objects.IsTruncated && !objects.Contents?.length, 'cancelled object still present');
  const active = await client.send(new ListMultipartUploadsCommand({Bucket: bucket, Prefix: key, MaxUploads: 1}));
  const uploads = active.Uploads?.length ?? 0;
  check(!active.IsTruncated && uploads === 0, 'multipart upload still present after cancel settled');
  return {completedObjects: 0, remainingMultipartUploads: uploads};
}

// Compare signatures only in memory. The published rows contain the task label, part number,
// HTTP statuses, and S3's XML error code. They cannot be used to replay a request.
async function capture(response, scenario, observed, {origin, storageKey}) {
  const request = response.request();
  const url = new URL(response.url());
  if (url.origin === origin && url.pathname.startsWith('/a/sublimate/implementations/') && request.resourceType() === 'script') {
    check(response.ok() && !response.fromServiceWorker(), 'selected implementation script did not load');
    observed.modules.set(url.pathname, createHash('sha256').update(await response.body()).digest('hex'));
    return;
  }
  if (url.origin === origin && request.method() === 'POST' && response.ok()) {
    const [, route, demo, api, scenarioPath, op] = url.pathname.split('/');
    if (demo !== scenarios[scenario] || api !== 'api' || scenarioPath !== scenario) return;
    const task = await response.headerValue('x-proof-task');
    check((route === 'a' || route === 'b') && task === route.toUpperCase(), 'API task header differed from ALB route');
    if (op === 'config') {
      observed.configTasks.add(task);
      if (demo === 'evaporate') {
        const {accessKeyId, sessionToken} = await response.json();
        check(accessKeyId && sessionToken, 'missing temporary credentials in legacy configuration');
        observed.legacyIdentity = {accessKeyId, sessionToken};
      }
    }
    if (op === 'abort') observed.abortStatus = response.status();
    if (op === 'complete') observed.completeStatus = response.status();
    if (op === 'image') observed.imageUrl = (await response.json()).url;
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
        check(storageKey(issued) && signaturePattern.test(signature), 'invalid presigned S3 URL');
        const accessKeyId = issued.searchParams.get('X-Amz-Credential')?.split('/')[0];
        const sessionToken = issued.searchParams.get('X-Amz-Security-Token');
        check(accessKeyId && sessionToken, 'fixed URL lacked temporary signer credentials');
        const previous = observed.fixedIdentities.get(task);
        check(!previous || (previous.accessKeyId === accessKeyId && previous.sessionToken === sessionToken),
          'signing task changed identity during one upload');
        observed.fixedIdentities.set(task, {accessKeyId, sessionToken});
        observed.issued.set(signature, {task, status: response.status(), part: partNumber, url: signed});
      }
    }
    return;
  }
  const key = storageKey(url);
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
  if (scenarios[scenario] === 'evaporate') {
    const auth = await request.headerValue('authorization') ?? '';
    const accessKeyId = /Credential=([^/]+)\//.exec(auth)?.[1];
    const sessionToken = await request.headerValue('x-amz-security-token');
    observed.legacyParts.push({accessKeyId, sessionToken});
  }
  observed.parts.push({signature, key, part, status: response.status(), code, url: url.href});
}

export async function runCase(browser, directory, scenario, options) {
  const demo = scenarios[scenario];
  const {origin, storageKey, client, bucket, run, label, implementation} = options;
  const viewport = {width: 1080, height: 860};
  const context = await browser.newContext({viewport, serviceWorkers: 'block', recordVideo: {dir: directory, size: viewport}});
  let attemptedExternalRequest = false;
  let releaseHeldParts;
  const held = new Promise(resolve => { releaseHeldParts = resolve; });
  try {
    await context.route('**/*', async route => {
      const request = route.request();
      const url = new URL(request.url());
      if (url.origin === origin) return route.continue();
      if (!storageKey(url)) {
        attemptedExternalRequest = true;
        return route.abort('blockedbyclient');
      }
      if (scenario === 'cancel' && request.method() === 'PUT' && Number(url.searchParams.get('partNumber')) > 1) {
        // Keep the upload in flight until the demo has finished its real backend abort.
        await held;
        return route.abort().catch(() => {});
      }
      return route.continue();
    });
    const page = await context.newPage();
    const observed = {modules: new Map(), issued: new Map(), parts: [], configTasks: new Set(), legacyParts: [], fixedIdentities: new Map()};
    const pending = [];
    let captureFailure;
    page.on('response', response => {
      pending.push(capture(response, scenario, observed, options).catch(error => { captureFailure ??= error; }));
    });
    page.setDefaultTimeout(90_000);
    const demoUrl = origin + demoPath({scenario, implementation});
    if (label) await page.addInitScript(value => { window.proofEnvironment = value; }, label);
    await page.goto(demoUrl);
    await checkSourceImage(page);
    await checkNoImageLink(page);
    if (label) await page.waitForTimeout(1200);
    const cancelReady = scenario === 'cancel' ? Promise.all([page.waitForResponse(response => {
      const u = new URL(response.url());
      return !!storageKey(u) && response.request().method() === 'PUT' &&
        u.searchParams.get('partNumber') === '1' && response.status() === 200;
    }), page.waitForRequest(request => {
      const url = new URL(request.url());
      return !!storageKey(url) && request.method() === 'PUT' && Number(url.searchParams.get('partNumber')) > 1;
    })]) : undefined;
    // Attach a handler immediately, including when the upload fails before the first PUT.
    cancelReady?.catch(() => {});
    await page.getByTestId('start').click();
    if (cancelReady) {
      await cancelReady;
      await checkNoImageLink(page);
      await page.getByTestId('cancel').click();
    }
    const terminal = {control: 'complete', cross: 'failed', success: 'complete', cancel: 'cancelled'}[scenario];
    await page.waitForFunction(() => ['complete', 'failed', 'cancelled'].includes(
      document.querySelector('[data-testid="status"]')?.textContent?.trim()), undefined, {timeout: 180_000});
    releaseHeldParts();
    await Promise.all(pending);
    if (captureFailure) throw captureFailure;
    check((await page.getByTestId('status').textContent()).trim() === terminal, 'unexpected demo terminal state; storage PUT receipts ' +
      observed.parts.map(p => p.part + '=' + p.status + (p.code ? '/' + p.code : '')).join(', '));
    check(page.url() === demoUrl, 'demo navigated away from the recording');
    const key = fixtureKey(await page.evaluate(() => window.proof.key), run, scenario);
    const settlement = await page.evaluate(() => window.proof.promiseOutcome);
    check(settlement === (scenario === 'cancel' || scenario === 'cross' ? 'rejected' : 'resolved'), 'unexpected add promise settlement');
    if (demo === 'evaporate') {
      check(observed.configTasks.size === 1 && observed.configTasks.has('A'), 'missing configuration response from A');
      check(observed.legacyIdentity && observed.legacyParts.length && observed.legacyParts.every(p =>
        p.accessKeyId === observed.legacyIdentity.accessKeyId && p.sessionToken === observed.legacyIdentity.sessionToken),
        'legacy PUT identity differed from configuration issued by A');
    }
    if (scenario === 'success') {
      const a = observed.fixedIdentities.get('A'), b = observed.fixedIdentities.get('B');
      check(a && b && a.accessKeyId !== b.accessKeyId && a.sessionToken !== b.sessionToken,
        'fixed URLs did not use distinct temporary credentials for A and B');
    }
    const rows = describeParts(observed.issued, observed.parts, key);
    if (implementation) validateCandidateParts(scenario, rows);
    else validateCase(scenario, rows);
    const result = {scenario, outcome: terminal, uploadPromise: settlement, parts: rows};
    let implementationSha256;
    if (demo === 'sublimate') {
      const selected = await checkedImplementation(page, implementation);
      implementationSha256 = observed.modules.get('/a/sublimate/implementations/' + selected + '.js');
      check(observed.modules.size === 1 && implementationSha256, 'browser loaded a different uploader module');
      if (implementation) Object.assign(result, {implementation: selected, implementationSha256});
    }
    if (demo === 'evaporate') result.configurationTask = 'A';
    if (scenario === 'success') {
      check(observed.completeStatus, 'missing backend completion response');
      result.completionHttpStatus = observed.completeStatus;
    }
    if (scenario === 'control' || scenario === 'success') {
      check(typeof observed.imageUrl === 'string', 'missing signer response for completed image');
      result.image = await verifySignedImage(page, key, storageKey, observed.imageUrl);
      Object.assign(result, await verifyObject(client, bucket, key));
    } else {
      await checkNoImageLink(page);
      check(!observed.imageUrl, 'signer issued an image for an incomplete upload');
    }
    if (scenario === 'cancel') {
      check(observed.abortStatus, 'missing successful backend abort response');
      Object.assign(result, {abortHttpStatus: observed.abortStatus}, await verifyCancelled(client, bucket, key));
    }
    if (scenario === 'cross') Object.assign(result, await verifyCancelled(client, bucket, key));
    // Let the recorder capture the final rendered state.
    await page.waitForTimeout(label ? 3000 : 750);
    const video = page.video();
    await context.close();
    check(!attemptedExternalRequest, 'demo attempted a request outside the app and storage origins');
    return {result, videoPath: await video.path(), implementationSha256, key};
  } finally {
    releaseHeldParts();
    await context.close();
  }
}
