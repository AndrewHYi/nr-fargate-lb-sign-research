import { createHash } from 'node:crypto';
import { check, fixtureBytes, fixtureHash, fixtureName, imageHeight, imageWidth, ProofCheck, validateImageReceipt } from './evidence.mjs';

export async function checkSourceImage(page) {
  const preview = page.getByTestId('source-image');
  let file;
  try {
    await preview.waitFor({state: 'visible'});
    file = await preview.evaluateHandle(async (image, {width, height}) => {
      if (!image.currentSrc.startsWith('blob:')) return null;
      await image.decode();
      if (image.naturalWidth !== width || image.naturalHeight !== height) return null;
      return fetch(image.currentSrc).then(response => response.blob());
    }, {width: imageWidth, height: imageHeight});
    check(await file.evaluate((blob, bytes) => blob?.type === 'image/bmp' && blob.size === bytes, fixtureBytes),
      'source preview dimensions, file size or MIME type differ from the test card');

    // Private ALB pages use HTTP, where Chromium can withhold Web Crypto.
    // Transfer one part at a time and compute the canonical digest in Node.
    const hash = createHash('sha256');
    const chunkBytes = 6 * 1024 * 1024;
    for (let start = 0; start < fixtureBytes; start += chunkBytes) {
      const chunk = await file.evaluate(async (blob, [start, end]) =>
        new Uint8Array(await blob.slice(start, end).arrayBuffer()).toBase64(), [start, start + chunkBytes]);
      hash.update(Buffer.from(chunk, 'base64'));
    }
    check(hash.digest('hex') === fixtureHash, 'source preview SHA-256 differs from the canonical test-card image');
  } catch (error) {
    throw error instanceof ProofCheck ? error : new ProofCheck('could not display, decode or read the source preview');
  } finally { await file?.dispose(); }
}

export async function checkNoImageLink(page) {
  check(await page.getByTestId('s3-image-link').count() === 0, 'unexpected image link for an incomplete upload');
}

export function signedImageTarget(href, key, storageKey, issued) {
  const url = URL.canParse(href) && new URL(href);
  check(url && !url.username && !url.password && !url.hash &&
    storageKey(url) === key && (issued === undefined || issued === href), 'image link did not identify the completed object');
  const expires = Number(url.searchParams.get('X-Amz-Expires'));
  check(url.searchParams.get('X-Amz-Algorithm') === 'AWS4-HMAC-SHA256' &&
    /^[a-f0-9]{64}$/.test(url.searchParams.get('X-Amz-Signature')) &&
    url.searchParams.get('X-Amz-Credential') && url.searchParams.get('X-Amz-Security-Token') &&
    Number.isInteger(expires) && expires > 0 && expires <= 900, 'missing short-lived S3 GET signature');
  return url;
}

export async function verifySignedImage(page, key, storageKey, issued) {
  const link = page.getByTestId('s3-image-link');
  await link.waitFor({state: 'visible'});
  check(await link.evaluate(a => a.tagName === 'A'), 'completed image is missing a link');
  const href = await link.getAttribute('href');
  const url = signedImageTarget(href, key, storageKey, issued);

  // A separate, unrecorded visitor reads this exact href without app cookies. A blank
  // document on the storage origin lets the browser inspect the GET without bucket CORS.
  const visitor = await page.context().browser().newContext({serviceWorkers: 'block'});
  try {
    const tab = await visitor.newPage();
    const documentUrl = url.origin + '/';
    await tab.route(documentUrl, route => route.fulfill({contentType: 'text/html', body: '<!doctype html><title>Image verification</title>'}));
    await tab.goto(documentUrl);
    const [response, result] = await Promise.all([
      tab.waitForResponse(r => r.url() === href, {timeout: 60_000}),
      tab.evaluate(async target => {
        const response = await fetch(target, {credentials: 'omit', redirect: 'error', mode: 'same-origin'});
        if (response.status !== 200) throw Error('GET failed');
        const file = await response.blob();
        const image = new Image();
        image.src = URL.createObjectURL(file);
        try {
          await image.decode();
          const digest = await crypto.subtle.digest('SHA-256', await file.arrayBuffer());
          return {bytes: file.size, width: image.naturalWidth, height: image.naturalHeight,
            sha256: Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join('')};
        } finally { URL.revokeObjectURL(image.src); }
      }, href),
    ]);
    const request = response.request();
    check(request.method() === 'GET' && !request.redirectedFrom() && !await request.headerValue('cookie') &&
      !await request.headerValue('authorization') && !response.fromServiceWorker() && await response.headerValue('x-amz-request-id'),
      'image GET lacked a direct anonymous storage response');
    const disposition = await response.headerValue('content-disposition');
    const match = /^inline\s*;\s*filename=(?:"([^"]+)"|([^\s;"]+))$/i.exec(disposition);
    check(match && (match[1] ?? match[2]) === fixtureName,
      'image GET did not declare the inline fixture filename');
    const image = {...result, httpStatus: response.status(), contentType: await response.headerValue('content-type'), filename: fixtureName};
    validateImageReceipt(image);
    return image;
  } catch (error) {
    // Playwright diagnostics can contain the full signed URL.
    throw error instanceof ProofCheck ? error : new ProofCheck('could not retrieve and decode the signed image');
  } finally { await visitor.close(); }
}
