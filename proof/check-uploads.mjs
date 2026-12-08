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
