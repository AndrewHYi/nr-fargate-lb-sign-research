import assert from 'node:assert/strict';
import {once} from 'node:events';
import {createServer} from 'node:http';
import {fixtureFile} from '../demos/sublimate/fixture.js';
import {proofServer} from '../demos/sublimate/server/http.js';
import {expectedImage} from './evidence.mjs';
import {checkSourceImage, verifySignedImage} from './image-link.mjs';

async function checkPrivateHttpPreview(engine) {
  const hostname = 'internal-proof-fixture.us-east-2.elb.amazonaws.com';
  const origin = 'http://' + hostname;
  const app = proofServer({task: 'A', demo: 'sublimate', scenarios: ['success']});
  app.listen(0, '127.0.0.1');
  await once(app, 'listening');
  let browser;
  try {
    browser = await engine.launch({args: ['--disable-dev-shm-usage', '--unsafely-treat-insecure-origin-as-secure=' + origin,
      '--no-proxy-server', '--host-resolver-rules=MAP ' + hostname + ' 127.0.0.1:' + app.address().port]});
    const page = await browser.newPage({serviceWorkers: 'block'});
    await page.goto(origin + '/a/sublimate/?scenario=success');
    await checkSourceImage(page);
    await page.getByTestId('source-image').evaluate(async image => {
      const bytes = new Uint8Array(await fetch(image.currentSrc).then(response => response.arrayBuffer()));
      bytes[100_000] ^= 64;
      image.src = URL.createObjectURL(new Blob([bytes], {type: 'image/bmp'}));
      await image.decode();
    });
    await assert.rejects(checkSourceImage(page), /source preview SHA-256/);
  } finally {
    await browser?.close();
    await new Promise(resolve => app.close(resolve));
  }
}

// Deliberately malformed local responses exercise failures a healthy MinIO run cannot produce.
export async function checkImageFailures(engine) {
  if (engine.name() === 'chromium') await checkPrivateHttpPreview(engine);
  const key = 'runs/local/success/12345678-abcd-40ab-abcd-123456789abc/fixture.bin';
  const bytes = Buffer.from(await fixtureFile().arrayBuffer());
  let disposition = 'inline; filename="vapor-test-card.bmp"';
  const requests = [];
  const server = createServer((req, res) => {
    requests.push({method: req.method, cookie: req.headers.cookie, authorization: req.headers.authorization});
    res.writeHead(200, {'Content-Type': 'image/bmp', 'Content-Disposition': disposition, 'x-amz-request-id': 'fixture'}).end(bytes);
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  let browser;
  try {
    const origin = 'http://127.0.0.1:' + server.address().port;
    const query = new URLSearchParams({'X-Amz-Signature': 'a'.repeat(64), 'X-Amz-Security-Token': 'synthetic',
      'X-Amz-Credential': 'synthetic', 'X-Amz-Algorithm': 'AWS4-HMAC-SHA256', 'X-Amz-Expires': '900'});
    const href = origin + '/' + key + '?' + query;
    const storageKey = url => url.origin === origin ? url.pathname.slice(1) : undefined;
    browser = await engine.launch();
    const page = await browser.newPage();
    await page.context().addCookies([{name: 'owning_session', value: 'fixture', url: origin}]);
    await page.setContent('<a data-testid="s3-image-link">Open image</a>');
    await page.locator('a').evaluate((a, url) => { a.href = url; }, href);
    const verify = () => verifySignedImage(page, key, storageKey, href);
    assert.deepEqual(await verify(), expectedImage);
    disposition = 'attachment; filename="vapor-test-card.bmp"';
    await assert.rejects(verify(), /inline fixture filename/);
    disposition = 'inline; filename="vapor-test-card.bmp"';
    bytes[100_000] ^= 64; // Change one pixel channel without changing dimensions or size.
    await assert.rejects(verify(), /did not deliver the fixture image/);
    assert.equal(requests.length, 3);
    assert.ok(requests.every(r => r.method === 'GET' && !r.cookie && !r.authorization));
  } finally {
    await browser?.close();
    await new Promise(resolve => server.close(resolve));
  }
}
