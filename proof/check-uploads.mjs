import assert from 'node:assert/strict';
import {checkedImplementation} from './browser-case.mjs';
import {checkHostedCatalog, demoPath} from './matrix.mjs';
import {checkNoImageLink, checkSourceImage, verifySignedImage} from './image-link.mjs';
import {ProofCheck} from './evidence.mjs';

function isPart(response, number) {
  return response.request().method() === 'PUT' && new URL(response.url()).searchParams.get('partNumber') === String(number);
}

async function checkStorage(part, expected, region) {
  if (region) {
    const target = new URL(part.url());
    assert.equal(target.protocol, 'https:');
    const s3 = 's3.' + region + '.amazonaws.com';
    assert.ok(target.hostname === s3 || target.hostname.endsWith('.' + s3), 'Expected a regional Amazon S3 PUT');
  }
  assert.equal(part.status(), expected);
  assert.ok(await part.headerValue('x-amz-request-id'), 'Storage supplied the PUT response');
}

async function checkSixthPart(page, scenario, region, implementation) {
  const cross = scenario === 'cross';
  await page.getByText(region ? 'Fargate signing research' : 'Local MinIO', {exact: true}).waitFor();
  await checkSourceImage(page);
  await checkNoImageLink(page);
  await page.getByRole('button', {name: 'Part 6', exact: true}).click();
  assert.equal(await page.getByTestId('hex-sample').innerText(), '35 28 1b 35 28 1b 35 28 1b 35 28 1b 35 28 1b 35');
  const [part] = await Promise.all([
    page.waitForResponse(res => isPart(res, 6)),
    page.getByTestId('start').click(),
  ]);
  await checkStorage(part, cross ? 403 : 200, region);
  if (cross) assert.ok(/<Code>SignatureDoesNotMatch<\/Code>/.test(await part.text()), 'Expected the storage signature mismatch');
  await page.getByTestId('status').getByText(cross ? 'failed' : 'complete', {exact: true}).waitFor();
  const receipt = page.getByRole('table', {name: 'Upload events'}).getByRole('row')
    .filter({hasText: 'S3 PUT response'}).filter({hasText: 'Part 6'}).last();
  assert.match(await receipt.innerText(), /Task B/);
  assert.ok((await receipt.innerText()).includes('HTTP ' + part.status()));
  if (cross) {
    await checkNoImageLink(page);
    assert.match(await receipt.innerText(), /SignatureDoesNotMatch/);
    assert.match(await page.getByTestId('credentials').innerText(), /Browser credentials: task A · Part 6 signer: task B/);
  } else {
    if (implementation) {
      const rows = page.getByTestId('tasks').getByRole('row');
      const accepted = async task => {
        const row = rows.filter({has: page.getByRole('rowheader', {name: 'Task ' + task, exact: true})});
        const text = await row.getByRole('cell').nth(1).innerText();
        return text.match(/\d+/g)?.map(Number) ?? [];
      };
      const a = await accepted('A'), b = await accepted('B');
      assert.ok(a.length && b.includes(6), 'Expected both signers and an accepted B-signed sixth PUT');
      assert.deepEqual(new Set([...a, ...b]), new Set([1, 2, 3, 4, 5, 6]));
    } else {
      assert.match(await page.getByRole('row', {name: 'Task B 6 6'}).innerText(), /Task B\s+6\s+6/);
    }
    assert.equal(await page.getByTestId('outcome').innerText(), 'resolved');
    await checkedImplementation(page, implementation);
    // Match the independently observed regional S3 or loopback MinIO PUT destination.
    const put = new URL(part.url());
    const key = await page.evaluate(() => window.proof.key);
    assert.ok(region || (put.protocol === 'http:' && put.hostname === '127.0.0.1'), 'Expected the local MinIO endpoint');
    assert.ok(key && put.pathname.endsWith('/' + key), 'PUT did not target the completed object');
    await verifySignedImage(page, key, url => url.origin === put.origin && url.pathname === put.pathname ? key : undefined);
  }
}

async function checkCancellation(page, origin, region, implementation) {
  const url = origin + demoPath({scenario: 'cancel', implementation});
  await page.getByLabel('Scenario', {exact: true}).selectOption('cancel');
  await page.waitForURL(url);
  // Leave the first accepted part in an open multipart upload while the user cancels.
  let release;
  const held = new Promise(resolve => { release = resolve; });
  const holdPart = async route => {
    if (route.request().method() === 'PUT' && Number(new URL(route.request().url()).searchParams.get('partNumber')) > 1) {
      await held;
      return route.abort().catch(() => {});
    }
    return route.continue();
  };
  await page.route('**/*', holdPart);
  try {
    const [first] = await Promise.all([
      page.waitForResponse(res => isPart(res, 1)),
      page.waitForRequest(req => req.method() === 'PUT' && Number(new URL(req.url()).searchParams.get('partNumber')) > 1),
      page.getByTestId('start').click(),
    ]);
    await checkStorage(first, 200, region);
    await checkNoImageLink(page);
    const [abort] = await Promise.all([
      page.waitForResponse(res => res.request().method() === 'POST' && res.url() === origin + '/a/sublimate/api/cancel/abort'),
      page.getByTestId('cancel').click(),
    ]);
    assert.equal(abort.status(), 200);
    await page.getByTestId('status').getByText('cancelled', {exact: true}).waitFor();
    assert.equal(await page.getByTestId('outcome').innerText(), 'rejected');
    await checkedImplementation(page, implementation);
    await checkNoImageLink(page);
  } finally {
    release();
    await page.unroute('**/*', holdPart);
  }
}

// Give the second tab only the browser context's cookies. Keep the first page closed.
async function checkRehydrate(browser, url, region) {
  const context = await browser.newContext();
  const puts = [];
  const actions = [];
  context.on('request', request => {
    const target = new URL(request.url());
    if (request.method() === 'PUT') puts.push(target);
    if (request.method() === 'POST') actions.push(target.pathname.split('/').pop());
  });
  try {
    const first = await context.newPage();
    await first.goto(url);
    await first.getByTestId('handoff').click();
    await first.getByTestId('status').getByText('paused', {exact: true}).waitFor();
    assert.equal(await first.getByTestId('saved-parts').innerText(), '5 of 6 parts saved · 30 MiB');
    assert.deepEqual(puts.map(p => Number(p.searchParams.get('partNumber'))), [1, 2, 3, 4, 5]);
    assert.deepEqual(await first.evaluate(() => window.proof.accepted.map(p => p.task)), Array(5).fill('A'));
    const key = await first.getByTestId('key').innerText();
    await first.close();

    const second = await context.newPage();
    await second.goto(url);
    await second.getByTestId('status').getByText('resumable', {exact: true}).waitFor();
    assert.equal(await second.getByTestId('saved-parts').innerText(), '5 of 6 parts saved · 30 MiB');
    assert.ok(await second.getByTestId('key').innerText() === key, 'Restored a different key');
    const [last] = await Promise.all([
      second.waitForResponse(r => isPart(r, 6)),
      second.getByRole('button', {name: 'Resume last 6 MiB'}).click(),
    ]);
    await checkStorage(last, 200, region);
    await second.getByTestId('status').getByText('complete', {exact: true}).waitFor();
    assert.deepEqual(await second.evaluate(() => window.proof.accepted.map(p => [p.partNumber, p.task])), [[6, 'B']]);
    assert.deepEqual(puts.map(p => Number(p.searchParams.get('partNumber'))), [1, 2, 3, 4, 5, 6]);
    const uploadId = puts[0].searchParams.get('uploadId');
    assert.ok(uploadId && puts.every(p => p.searchParams.get('uploadId') === uploadId &&
      p.origin === puts[0].origin && p.pathname === puts[0].pathname && p.pathname.endsWith('/' + key)),
      'All six PUTs must target the same multipart upload');
    for (const action of ['config', 'start', 'complete']) assert.equal(actions.filter(a => a === action).length, 1);
    assert.equal(actions.filter(a => a === 'checkpoint').length, 6);
    assert.ok(!actions.includes('abort'));
    await verifySignedImage(second, key, target =>
      target.origin === puts[0].origin && target.pathname === puts[0].pathname ? key : undefined);
  } finally { await context.close(); }
}

export async function checkUploads(engine, before, {catalog, region}) {
  const origin = new URL(before).origin;
  await checkHostedCatalog(origin, catalog);
  const browser = await engine.launch();
  let current = 'Evaporate';
  try {
    const page = await browser.newPage();
    await page.goto(before);
    const navigation = page.getByRole('navigation', {name: 'Demo apps'});
    const beforeLink = navigation.getByRole('link', {name: 'Before · EvaporateJS', exact: true});
    const afterLink = navigation.getByRole('link', {name: 'After · Sublimate', exact: true});
    assert.equal(await beforeLink.getAttribute('aria-current'), 'page');
    for (const implementation of catalog) {
      const link = navigation.getByRole('link', {name: 'After · ' + implementation.label, exact: true});
      assert.equal(await link.getAttribute('href'), demoPath({scenario: 'success', implementation}));
    }
    await checkSixthPart(page, 'cross', region);
    console.log(engine.name() + ' cross: part 6 returned 403, upload failed');
    await afterLink.click();
    current = 'Sublimate';
    assert.equal(await afterLink.getAttribute('aria-current'), 'page');
    await checkSixthPart(page, 'success', region);
    await checkCancellation(page, origin, region);
    console.log(engine.name() + ' sublimate: part 6 returned 200, upload completed and cancellation settled');
    await beforeLink.click();
    await page.getByRole('heading', {name: 'Evaporate upload'}).waitFor();
    assert.equal(page.url(), before);

    await afterLink.click();
    for (const implementation of catalog) {
      current = implementation.id;
      const link = navigation.getByRole('link', {name: 'After · ' + implementation.label, exact: true});
      await link.click();
      await page.waitForURL(origin + demoPath({scenario: 'success', implementation}));
      assert.equal(await link.getAttribute('aria-current'), 'page');
      await checkSixthPart(page, 'success', region, implementation);
      if (implementation.id === 'rehydrate') {
        await checkRehydrate(browser, page.url(), region);
        console.log(engine.name() + ' rehydrate: closed at 30 MiB, resumed part 6 on task B, verified SHA-256');
      }
      await checkCancellation(page, origin, region, implementation);
      console.log(engine.name() + ' ' + implementation.id + ': upload completed and cancellation settled');
      await page.getByLabel('Scenario', {exact: true}).selectOption('success');
      await page.waitForURL(origin + demoPath({scenario: 'success', implementation}));
    }
  } catch (error) {
    // Browser diagnostics can include signed hrefs or storage request URLs.
    throw error instanceof ProofCheck ? error : new ProofCheck(engine.name() + ' browser check failed for ' + current);
  } finally {
    await browser.close();
  }
}
