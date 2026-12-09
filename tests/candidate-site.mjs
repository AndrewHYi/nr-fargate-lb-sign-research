import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { cp, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { chromium } from '../proof/node_modules/playwright/index.mjs';
import { readCandidates } from '../scripts/candidate-manifest.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' };

async function serve(directory) {
  const server = createServer(async (request, response) => {
    const prefix = '/comparison/';
    const pathname = new URL(request.url, 'http://localhost').pathname;
    if (!pathname.startsWith(prefix)) return response.writeHead(404).end();
    const relative = pathname.slice(prefix.length) + (pathname.endsWith('/') ? 'index.html' : '');
    try {
      const content = await readFile(path.join(directory, relative));
      response.writeHead(200, { 'Content-Type': types[path.extname(relative)] ?? 'application/octet-stream' }).end(content);
    } catch { response.writeHead(404).end(); }
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  return { server, url: 'http://127.0.0.1:' + server.address().port + '/comparison/' };
}

async function openCandidate(page, url, record) {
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

async function verifyUpload(page) {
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

async function cancelAndVerifyCleanup(page) {
  await page.getByRole('button', { name: 'Cancel upload' }).click();
  await page.getByText('Upload cancelled. Local storage acknowledged the abort.').waitFor();
  const receipts = await page.locator('#receipts').innerText();
  assert.match(receipts, /abort acknowledged · 0 open uploads · 0 completed objects/i);
  assert.match(receipts, /add\(\) rejected · AbortError/);
  assert.match(receipts, /cancel\(\) resolved/);
  assert.equal(await page.locator('#result').isVisible(), false);
}

test('Pages builds an empty gallery, then runs individual pinned submissions in an isolated browser', { timeout: 90_000 }, async t => {
  const checkout = await mkdtemp(path.join(os.tmpdir(), 'candidate-pages-'));
  t.after(() => rm(checkout, { recursive: true, force: true }));
  const submissions = path.join(checkout, 'candidates/submissions');
  const output = path.join(checkout, 'public');
  await mkdir(submissions, { recursive: true });
  await cp(path.join(root, 'site'), path.join(checkout, 'site'), { recursive: true });
  for (const dir of ['proof', 'demos', 'scripts']) await symlink(path.join(root, dir), path.join(checkout, dir), 'dir');
  const build = () => execFileSync(process.execPath, ['site/build.mjs', output], { cwd: checkout });
  build();

  const { server, url } = await serve(output);
  t.after(() => server.close());
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage();
  page.setDefaultTimeout(15_000);
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.route('https://raw.githubusercontent.com/**', route => route.abort()); // The landing's unrelated live-session lookup.
  await page.goto(url);
  const nav = page.getByRole('navigation').getByRole('link', { name: 'Candidate implementations' });
  assert.equal(await nav.count(), 1);
  await nav.click();
  await page.getByText('No candidate implementations have been accepted yet.').waitFor();
  assert.equal(await page.getByRole('link', { name: 'Open the take-home assignment' }).getAttribute('href'),
    'https://github.com/AndrewHYi/seep');
  assert.equal(await page.getByRole('link', { name: 'Run upload demo' }).count(), 0);

  const working = { id: 'seep-no-dependencies', label: 'Serial & fixture', repository: 'example/serial', commit: 'a'.repeat(40), pullRequest: 1, runId: 21 };
  const broken = { id: 'seep-with-libraries', label: 'Missing receipt', repository: 'example/bad', commit: 'b'.repeat(40), pullRequest: 2, runId: 22 };
  // The checked-in serial adapter is a real fetch client. Inline its one
  // constant to match the take-home's self-contained module contract.
  const serial = 'crypto.randomUUID();\n' + (await readFile(path.join(root, 'demos/sublimate/implementations/serial-fetch/index.js'), 'utf8'))
    .replace("import { PART_SIZE } from '../../fixture.js';", 'const PART_SIZE = 6 * 1024 * 1024;');
  for (const [record, source] of [[working, serial], [broken, serial.replace("put.headers.get('ETag')", "'wrong receipt'")]]) {
    await writeFile(path.join(submissions, record.id + '.json'), JSON.stringify(record));
    await writeFile(path.join(submissions, record.id + '.js'), source);
  }
  build();
  await page.reload();
  assert.equal(await page.getByRole('link', { name: 'Run upload demo' }).count(), 2);
  const requests = [];
  page.on('request', request => requests.push(request.url()));
  const start = page.getByRole('button', { name: 'Upload test image' });
  const requested = Promise.withResolvers();
  const release = Promise.withResolvers();
  await page.route('**/candidate-assets/demo.js', async route => {
    requested.resolve();
    await release.promise;
    await route.continue();
  }, { times: 1 });
  const opening = openCandidate(page, url, working);
  await requested.promise;
  try {
    assert.ok(await start.isDisabled(), 'Upload must wait for the module that handles the first click');
  } finally {
    release.resolve();
    await opening;
  }
  const events = page.locator('#receipts');
  await start.click();
  await events.getByText('Storage accepted part 1 ·', { exact: false }).waitFor();
  assert.equal(await page.locator('iframe').getAttribute('sandbox'), 'allow-scripts');
  const sandbox = page.frames().find(f => f.url().endsWith('/sandbox.html'));
  assert.equal(await sandbox.evaluate(() => self.origin), 'null');
  assert.match(await sandbox.locator('meta[http-equiv]').getAttribute('content'), /connect-src 'none'/);
  await cancelAndVerifyCleanup(page);

  await verifyUpload(page);

  for (const [bookmark, candidate] of [
    ['capillary-handmade/858681051efa0a0c8e260f5a820e03cd6005adc3/', working],
    ['seep-no-dependencies/858681051efa0a0c8e260f5a820e03cd6005adc3/', working],
    ['seep-with-libraries/f5ad3c16085dbbb48b0589eee03155f4c7b4b450/', broken],
  ]) {
    await page.goto(url + 'candidates/' + bookmark);
    await page.waitForURL(url + 'candidates/' + candidate.id + '/' + candidate.commit + '/');
    await page.getByRole('heading', { name: candidate.label, exact: true }).waitFor();
  }

  await page.getByRole('link', { name: 'Candidate implementations' }).click();
  await openCandidate(page, url, broken);
  await start.click();
  await page.getByRole('status').getByText(/Upload failed/).waitFor();
  assert.match(await events.innerText(), /Completion requires all six ordered storage receipts/);
  assert.match(await events.innerText(), /Abort acknowledged/);
  assert.equal(await page.locator('#result').isVisible(), false);
  assert.deepEqual(requests.filter(href => /^https?:/.test(href) && !href.startsWith(url)), []);
  assert.deepEqual(errors, []);
});

const registered = readCandidates();
test('every registered candidate completes and cancels an upload through its published Pages entry point', {
  skip: registered.length === 0 && 'No accepted submissions are registered.'
}, async t => {
  const output = await mkdtemp(path.join(os.tmpdir(), 'registered-pages-'));
  t.after(() => rm(output, { recursive: true, force: true }));
  execFileSync(process.execPath, ['site/build.mjs', output], { cwd: root });
  const { server, url } = await serve(output);
  t.after(() => server.close());
  const browser = await chromium.launch();
  t.after(() => browser.close());
  for (const record of registered) {
    await t.test(record.id + ' @ ' + record.commit, { timeout: 80_000 }, async t => {
      const page = await browser.newPage();
      t.after(() => page.close());
      await page.goto(url + 'candidates.html');
      await openCandidate(page, url, record);
      await verifyUpload(page);
      await page.getByRole('button', { name: 'Upload test image' }).click();
      await page.locator('#receipts').getByText(/Storage accepted part/).first().waitFor();
      await cancelAndVerifyCleanup(page);
    });
  }
});
