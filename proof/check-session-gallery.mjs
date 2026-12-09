import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { readCandidates } from '../scripts/candidate-manifest.mjs';
import { readCatalog } from './matrix.mjs';

export async function openCandidate(page, url, record) {
  const row = page.getByRole('article').filter({ has: page.getByRole('heading', { name: record.label, exact: true }) });
  const links = await row.getByRole('link').evaluateAll(nodes => nodes.map(n => n.getAttribute('href')));
  assert.deepEqual(links, [
    'https://github.com/' + record.repository + '/tree/' + record.commit,
    'https://github.com/AndrewHYi/seep/pull/' + record.pullRequest,
    'https://github.com/AndrewHYi/seep/actions/runs/' + record.runId,
    'candidates/' + record.id + '/' + record.commit + '/'
  ]);
  await row.getByRole('link', { name: 'Run upload demo' }).click();
  await page.getByRole('heading', { name: record.label, exact: true }).waitFor();
  assert.equal(page.url(), url + links[3]);
}

export async function verifyUpload(page) {
  const start = page.getByRole('button', { name: 'Upload test image' });
  const events = page.locator('#receipts');
  await start.click();
  await page.waitForFunction(() => !document.querySelector('#start').disabled, undefined, { timeout: 65_000 });
  assert.equal(await page.getByRole('status').innerText(), 'Upload complete. All six parts passed checksum verification.');
  const success = await events.innerText();
  assert.match(success, /HTTP 307/);
  const receipts = [...success.matchAll(/Storage accepted part ([1-6]) · signer ([AB])/g)];
  assert.deepEqual([...new Set(receipts.map(match => match[1]))].sort(), ['1', '2', '3', '4', '5', '6']);
  assert.ok(receipts.some(match => match[2] === 'A'));
  assert.ok(receipts.some(match => match[1] === '6' && match[2] === 'B'));
  assert.match(success, /progress callback · 100%/);
  assert.match(success, /complete callback · matching object key/);
  assert.equal(await page.locator('#totals').innerText(), '36 of 36 MiB accepted');
  const image = await page.locator('#preview').evaluate(async img => {
    await img.decode();
    return [img.naturalWidth, img.naturalHeight];
  });
  assert.deepEqual(image, [4096, 3071]);
}

export async function cancelAndVerifyCleanup(page) {
  await page.getByRole('button', { name: 'Cancel upload' }).click();
  await page.getByText('Upload cancelled. Local storage acknowledged the abort.').waitFor();
  const receipts = await page.locator('#receipts').innerText();
  assert.match(receipts, /abort acknowledged · 0 open uploads · 0 completed objects/i);
  assert.match(receipts, /add\(\) rejected · AbortError/);
  assert.match(receipts, /cancel\(\) resolved/);
  assert.equal(await page.locator('#result').isVisible(), false);
}

export async function checkSessionGallery(chromium, origin) {
  const base = origin + '/a/sublimate/gallery/';
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    const paths = ['/a/evaporate/?scenario=cross', '/a/sublimate/?scenario=success',
      ...(await readCatalog()).map(({id}) => '/a/sublimate/?scenario=success&implementation=' + id)];
    await page.goto(base);
    await page.getByRole('heading', {name: 'Upload demos', exact: true}).waitFor();
    const menu = await page.getByRole('list').getByRole('link').evaluateAll(links => links.map(link => link.href));
    assert.deepEqual(menu, paths.map(path => origin + path));
    for (const path of paths) {
      await page.goto(origin + path);
      await page.getByRole('navigation').getByRole('link', { name: 'Candidate implementations', exact: true }).click();
      assert.equal(page.url(), base + 'candidates.html');
    }
    const records = readCandidates();
    assert.equal(await page.getByRole('link', {name: 'Run upload demo'}).count(), records.length);
    const requests = [];
    page.on('request', request => {
      if (/^https?:/.test(request.url())) requests.push(new URL(request.url()).origin);
    });
    for (const record of records) {
      await openCandidate(page, base, record);
      const bundle = await page.request.get(page.url() + 'implementation.js');
      assert.equal(bundle.status(), 200);
      const source = new URL('../candidates/submissions/' + record.id + '.js', import.meta.url);
      assert.ok((await bundle.body()).equals(await readFile(source)), 'Deployed module differs from ' + record.id);
      await verifyUpload(page);
      await page.getByRole('button', {name: 'Upload test image'}).click();
      await page.locator('#receipts').getByText(/Storage accepted part/).first().waitFor();
      await cancelAndVerifyCleanup(page);
      console.log(record.label + ' @ ' + record.commit + ' completed 36 MiB and cancelled with zero open uploads.');
      await page.getByRole('link', {name: 'Candidate implementations'}).click();
    }
    assert.ok(requests.every(host => host === origin), 'Seep requested an asset on another host');
    await page.getByRole('link', {name: 'All AWS demos'}).click();
    await page.getByRole('heading', {name: 'Upload demos', exact: true}).waitFor();
  } finally {
    await browser.close();
  }
}
