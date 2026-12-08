import assert from 'node:assert/strict';

export async function checkUploads(engine, before, {publicOrigin, region} = {}) {
  const browser = await engine.launch();
  try {
    const page = await browser.newPage();
    await page.goto(before);
    const navigation = page.getByRole('navigation', {name: 'Demo apps'});
    const beforeLink = navigation.getByRole('link', {name: 'Before · EvaporateJS'});
    const afterLink = navigation.getByRole('link', {name: 'After · Sublimate'});
    for (const [scenario, status, expected] of [['cross', 'failed', 403], ['success', 'complete', 200]]) {
      if (scenario === 'success') await afterLink.click();
      const currentLink = scenario === 'cross' ? beforeLink : afterLink;
      assert.equal(await currentLink.getAttribute('aria-current'), 'page');
      await page.getByText(publicOrigin ? 'Fargate signing research' : 'Local MinIO', {exact: true}).waitFor();
      await page.getByRole('button', {name: 'Part 6', exact: true}).click();
      assert.equal(await page.getByTestId('hex-sample').innerText(), 'cb cc cd ce cf d0 d1 d2 d3 d4 d5 d6 d7 d8 d9 da');
      const [part] = await Promise.all([
        page.waitForResponse(res => res.request().method() === 'PUT' && new URL(res.url()).searchParams.get('partNumber') === '6'),
        page.getByRole('button', {name: 'Upload fixture'}).click(),
      ]);
      if (publicOrigin) {
        const target = new URL(part.url());
        assert.equal(target.protocol, 'https:');
        const s3 = 's3.' + region + '.amazonaws.com';
        assert.ok(target.hostname === s3 || target.hostname.endsWith('.' + s3), 'Expected a regional Amazon S3 PUT');
      }
      assert.equal(part.status(), expected);
      assert.ok(await part.headerValue('x-amz-request-id'), 'Storage supplied the sixth PUT response');
      if (scenario === 'cross') {
        assert.ok(/<Code>SignatureDoesNotMatch<\/Code>/.test(await part.text()), 'Expected the storage signature mismatch');
      }
      await page.getByTestId('status').getByText(status, {exact: true}).waitFor();
      const receipt = page.getByRole('table', {name: 'Upload events'}).getByRole('row')
        .filter({hasText: 'S3 PUT response'}).filter({hasText: 'Part 6'}).last();
      assert.match(await receipt.innerText(), /Task B/);
      assert.ok((await receipt.innerText()).includes('HTTP ' + part.status()));
      if (scenario === 'cross') {
        assert.match(await receipt.innerText(), /SignatureDoesNotMatch/);
        assert.match(await page.getByTestId('credentials').innerText(), /Browser credentials: task A · Part 6 signer: task B/);
      } else {
        assert.match(await page.getByRole('row', {name: 'Task B 6 6'}).innerText(), /Task B\s+6\s+6/);
        assert.equal(await page.getByTestId('outcome').innerText(), 'resolved');
      }
      console.log(engine.name() + ' ' + scenario + ': part 6 returned ' + expected + ', upload ' + status);
    }
    await beforeLink.click();
    await page.getByRole('heading', {name: 'Evaporate upload'}).waitFor();
    assert.equal(page.url(), before);
  } finally {
    await browser.close();
  }
}

