import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { signedImageTarget } from './image-link.mjs';
import { describeParts, expectedImage, fixtureBytes, fixtureHash, fixtureHashForRun, fixtureKey, proofOrigin, s3Location, validateCase, validateSummary } from './evidence.mjs';

test('ALB hostnames match the normalized origin reported by the browser', () => {
  const address = 'http://internal-My-ALB-123.us-east-1.elb.amazonaws.com';
  assert.equal(proofOrigin(address), new URL(address).origin);
  assert.throws(() => proofOrigin('http://elsewhere.example'));
});

test('public evidence uses the HTTPS API Gateway endpoint in the proof region', () => {
  const origin = 'https://abcd123456.execute-api.us-east-2.amazonaws.com';
  assert.equal(proofOrigin(origin, 'us-east-2'), origin);
  for (const invalid of [origin.replace('https:', 'http:'), origin + '.example.org', origin + '/other',
    origin.replace('abcd123456.', 'name@abcd123456.'), origin + ':8443']) {
    assert.throws(() => proofOrigin(invalid, 'us-east-2'));
  }
  assert.throws(() => proofOrigin(origin, 'us-east-1'));
});

const run = '12-1';
const key = `runs/${run}/cross/12345678-abcd-40ab-abcd-123456789abc/fixture.bin`;
test('fixture digest matches the two independent browser fixtures', async () => {
  for (const demo of ['evaporate','sublimate']) {
    const {fixtureFile} = await import(`../demos/${demo}/fixture.js`);
    const file = fixtureFile();
    assert.equal(file.size, fixtureBytes);
    assert.equal(createHash('sha256').update(Buffer.from(await file.arrayBuffer())).digest('hex'), fixtureHash);
  }
});
test('only the run-scoped key and real regional bucket URL qualify', () => {
  assert.equal(fixtureKey(key, run, 'cross'), key);
  for (const unsafe of [key.replace('12-1', '13-1'), key.replace('/cross/', '/success/'), key.replace('12345678','../bad')])
    assert.throws(() => fixtureKey(unsafe, run, 'cross'));
  const keyFor = u => s3Location(new URL(u), 'proof', 'us-west-2');
  assert.equal(keyFor('https://proof.s3.us-west-2.amazonaws.com/' + key), key);
  assert.equal(keyFor('https://s3.us-west-2.amazonaws.com/proof/' + key), key);
  for (const u of ['https://proof.s3.us-west-2.amazonaws.com.evil/', 'https://s3.us-west-2.amazonaws.com/other/key',
    'http://proof.s3.us-west-2.amazonaws.com/', 'https://proof.s3.us-west-2.amazonaws.com:9999/'])
    assert.equal(keyFor(u), undefined);
});
test('image links must use the signed GET issued for this exact storage object', () => {
  const query = new URLSearchParams({'X-Amz-Algorithm': 'AWS4-HMAC-SHA256', 'X-Amz-Expires': '900',
    'X-Amz-Signature': 'a'.repeat(64), 'X-Amz-Credential': 'synthetic', 'X-Amz-Security-Token': 'private-example'});
  const href = 'https://proof.s3.us-west-2.amazonaws.com/' + key + '?' + query;
  const storageKey = url => s3Location(url, 'proof', 'us-west-2');
  assert.equal(signedImageTarget(href, key, storageKey, href).href, href);
  for (const invalid of [href.replace('proof.s3.', 'other.s3.'), href.replace('/fixture.bin', '/other.bin'),
    href.replace('Expires=900', 'Expires=901'), href.split('?')[0], href + '#other', href.replace('https://', 'https://u@')]) {
    assert.throws(() => signedImageTarget(invalid, key, storageKey), error => !error.message.includes('private-example'));
  }
  assert.throws(() => signedImageTarget(href, key, storageKey, href + '&other=1'));
});
test('part evidence is joined to its actual signing response and strips replay material', () => {
  const issued = new Map([['signature', {task:'B', status:200}]]);
  const parts = [{signature:'signature', key, part:6, status:403, code:'SignatureDoesNotMatch', url:'sensitive'}];
  const rows = describeParts(issued, parts, key);
  assert.deepEqual(rows, [{partNumber:6, signerTask:'B', signerHttpStatus:200, s3HttpStatus:403, s3ErrorCode:'SignatureDoesNotMatch'}]);
  const firstFive = Array.from({length:5}, (_, i) => ({
    partNumber:i+1, signerTask:'A', signerHttpStatus:200, s3HttpStatus:200
  }));
  validateCase('cross', [...firstFive, ...rows]);
  assert.throws(() => validateCase('cross', rows));
  assert.throws(() => validateCase('cross', [...firstFive, {...rows[0], s3ErrorCode:'NoSuchUpload'}]));
  assert.throws(() => validateCase('success', [...firstFive, {...rows[0], signerTask:'A', s3HttpStatus:200}]));
  assert.throws(() => describeParts(new Map(), parts, key));
  assert.throws(() => describeParts(new Map([['signature', {task:'B',status:200,part:2}]]), parts, key));
  assert.throws(() => describeParts(new Map([['signature', {task:'B',status:200,url:'other'}]]), parts, key));
  assert.throws(() => validateCase('cross', [{...rows[0], signerTask:'A'}]));
  assert.throws(() => validateCase('cross', [{...rows[0], s3ErrorCode:undefined}]));
});
test('an extra credential-bearing field, unverified cancel, or missing completion part fails the public schema', () => {
  const revisions = Object.fromEntries(['parent','library','sublimate','evaporate'].map(k => [k,'a'.repeat(40)]));
  const parts = [{partNumber:1,signerTask:'A',signerHttpStatus:200,s3HttpStatus:200}];
  const shared = {environment:'commercial AWS',region:'us-west-2',run,revisions,parts};
  const cancel = {...shared, scenario:'cancel',outcome:'cancelled',uploadPromise:'rejected',
    abortHttpStatus:200,completedObjects:0,remainingMultipartUploads:0};
  validateSummary(cancel, run, 'cancel');
  for (const changes of [{credentials:'secret'}, {remainingMultipartUploads:1}, {uploadPromise:'resolved'},
    {parts:[{...parts[0],url:'sensitive'}]}]) {
    assert.throws(() => validateSummary({...cancel,...changes}, run, 'cancel'));
  }
  const complete = {...shared, scenario:'success',outcome:'complete',uploadPromise:'resolved',completionHttpStatus:200,
    downloadedSha256:fixtureHash,fixtureSha256:fixtureHash,downloadedBytes:fixtureBytes,image:expectedImage};
  assert.throws(() => validateSummary(complete, run, 'success'));
  complete.parts = Array.from({length:6}, (_,i) => ({...parts[0],partNumber:i+1,signerTask:i===5?'B':'A'}));
  validateSummary(complete, run, 'success');
  for (const image of [undefined, {...expectedImage, url: 'signed'}, {...expectedImage, width: 1},
    {...expectedImage, sha256: fixtureHashForRun('47966240822-1')}]) {
    assert.throws(() => validateSummary({...complete, image}, run, 'success'));
  }
  const {image, ...archived} = complete;
  const archivedRun = '47966240822-1';
  archived.downloadedSha256 = archived.fixtureSha256 = fixtureHashForRun(archivedRun);
  validateSummary({...archived, run: archivedRun}, archivedRun, 'success');
  assert.throws(() => validateSummary(archived, run, 'success'));
});
