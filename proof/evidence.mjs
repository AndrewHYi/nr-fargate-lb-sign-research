export const fixtureBytes = 36 * 1024 * 1024;
export const fixtureHash = '0efe12a4597c32a36b44e2492a93da121a4bf23c70ea9d8269341334d785636b';
export const fixtureName = 'vapor-test-card.bmp';
export const imageWidth = 4096, imageHeight = 3071;
export const expectedImage = Object.freeze({httpStatus: 200, contentType: 'image/bmp', filename: fixtureName,
  width: imageWidth, height: imageHeight, bytes: fixtureBytes, sha256: fixtureHash});
// These published recordings predate the test-card image. Their receipts stay immutable.
const binaryRuns = new Set(['47966240822-1', '48094063499-1', '48127626504-1',
  'local-444560303a945ff8', 'local-ad3c225864b1b4eb']);
export function fixtureHashForRun(run) {
  return binaryRuns.has(run) ? '1e2dd1864efa43fa8b6ed4263d9bd4c992c2d1891cfff5dce0e94c289707d69a' : fixtureHash;
}
export const scenarios = {control: 'evaporate', cross: 'evaporate', success: 'sublimate', cancel: 'sublimate'};

export class ProofCheck extends Error {}

// All assertion messages are constants suitable for publication in the task log.
export function check(condition, detail) {
  if (!condition) throw new ProofCheck(detail);
}

export function proofOrigin(address, region) {
  const internal = /^http:\/\/internal-[a-z0-9.-]+\.elb\.amazonaws\.com$/i.test(address);
  const publicApi = /^https:\/\/[a-z0-9]+\.execute-api\.([a-z0-9-]+)\.amazonaws\.com$/.exec(address);
  check(internal || (publicApi && publicApi[1] === region), 'invalid proof origin');
  return new URL(address).origin;
}

export function fixtureKey(key, run, scenario) {
  const prefix = `runs/${run}/${scenario}/`;
  check(typeof key === 'string' && key.startsWith(prefix), 'unexpected fixture prefix');
  check(/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}\/fixture\.bin$/.test(key.slice(prefix.length)), 'unexpected fixture name');
  return key;
}

export function s3Location(url, bucket, region) {
  if (url.protocol !== 'https:' || url.port || url.username || url.password) return;
  for (const service of ['s3.amazonaws.com', `s3.${region}.amazonaws.com`, `s3-${region}.amazonaws.com`]) {
    if (url.hostname === `${bucket}.${service}`) return decodeURIComponent(url.pathname.slice(1));
    if (url.hostname === service && url.pathname.startsWith(`/${bucket}/`)) {
      return decodeURIComponent(url.pathname.slice(bucket.length + 2));
    }
  }
}

export function describeParts(records, responses, key) {
  return responses.filter(r => r.key === key).map(r => {
    const issuer = records.get(r.signature);
    check(issuer && (!issuer.part || r.part === issuer.part), 'S3 part lacked a matching successful signing response');
    if (issuer.url) check(issuer.url === r.url, 'S3 PUT differed from issued URL');
    const row = {partNumber: r.part, signerTask: issuer.task, signerHttpStatus: issuer.status, s3HttpStatus: r.status};
    if (r.code) row.s3ErrorCode = r.code;
    return row;
  }).sort((a, b) => a.partNumber - b.partNumber);
}

export function validateCase(scenario, rows) {
  if (scenario === 'cancel') {
    check(rows.some(r => r.partNumber === 1 && r.s3HttpStatus === 200), 'cancellation preceded the first accepted part');
    return;
  }
  for (let part = 1; part <= 6; part++) {
    const attempts = rows.filter(r => r.partNumber === part);
    const signer = part === 6 && scenario !== 'control' ? 'B' : 'A';
    check(attempts.length && attempts.every(r => r.signerTask === signer && r.signerHttpStatus === 200),
      'missing or unexpected signer for part ' + part);
    if (scenario === 'cross' && part === 6) {
      check(attempts.every(r => r.s3HttpStatus !== 200) && attempts.some(r =>
        r.s3HttpStatus === 403 && r.s3ErrorCode === 'SignatureDoesNotMatch'),
      'part 6 did not yield the expected signature error; observed ' +
        attempts.map(r => /^[A-Za-z][A-Za-z0-9]{0,79}$/.test(r.s3ErrorCode) ? r.s3ErrorCode : r.s3HttpStatus).join(', '));
    } else {
      check(attempts.some(r => r.s3HttpStatus === 200), 'missing accepted receipt for part ' + part);
    }
  }
}

export function validateCandidateParts(scenario, rows) {
  if (scenario === 'cancel') return validateCase(scenario, rows);
  check(scenario === 'success', 'unexpected candidate scenario');
  const accepted = rows.filter(row => row.s3HttpStatus === 200 && row.signerHttpStatus === 200);
  for (let part = 1; part <= 6; part++) {
    check(accepted.some(row => row.partNumber === part), 'missing accepted receipt for part ' + part);
  }
  check(accepted.some(row => row.signerTask === 'A'), 'candidate lacks an accepted part signed by task A');
  const sixth = accepted.filter(row => row.partNumber === 6);
  check(sixth.every(row => row.signerTask === 'B'), 'candidate sixth part was not signed by task B');
}

function exactFields(obj, fields) {
  check(obj && typeof obj === 'object' && !Array.isArray(obj) &&
    Object.keys(obj).sort().join('|') === fields.sort().join('|'), 'summary has unexpected fields');
}

export function validateImageReceipt(image) {
  exactFields(image, Object.keys(expectedImage));
  check(Object.entries(expectedImage).every(([key, value]) => image[key] === value),
    'signed GET did not deliver the fixture image');
}

// Apply the same public schema before export and import. No public field accepts a URL,
// free-form error message, cookie, authorization header or AWS credential identifier.
export function validateSummary(data, run, scenario, validateParts = validateCase) {
  const fields = ['environment', 'region', 'run', 'revisions', 'scenario', 'outcome', 'uploadPromise', 'parts'];
  const legacy = scenarios[scenario] === 'evaporate';
  const finished = scenario === 'control' || scenario === 'success';
  if (legacy) fields.push('configurationTask');
  if (finished) fields.push('downloadedBytes', 'downloadedSha256', 'fixtureSha256');
  const expectedHash = fixtureHashForRun(run);
  if (finished && expectedHash === fixtureHash) fields.push('image');
  if (scenario === 'success') fields.push('completionHttpStatus');
  if (!finished) fields.push('completedObjects', 'remainingMultipartUploads');
  if (scenario === 'cancel') fields.push('abortHttpStatus');
  exactFields(data, fields);
  check(data.environment === 'commercial AWS' && /^[a-z]{2}(?:-[a-z]+)+-\d$/.test(data.region) &&
    !/^(cn-|us-gov-|us-is)/.test(data.region), 'invalid evidence region or partition');
  check(data.run === run && data.scenario === scenario, 'evidence run or scenario does not match');
  exactFields(data.revisions, ['parent', 'evaporate', 'sublimate', 'library']);
  check(Object.values(data.revisions).every(s => /^[0-9a-f]{40}$/.test(s)), 'invalid source revision');
  const outcomes = {control: 'complete', cross: 'failed', success: 'complete', cancel: 'cancelled'};
  check(data.outcome === outcomes[scenario] && data.uploadPromise === (finished ? 'resolved' : 'rejected'), 'invalid upload outcome');
  if (legacy) check(data.configurationTask === 'A', 'invalid configuration task');
  if (finished) {
    check(data.downloadedBytes === fixtureBytes && data.downloadedSha256 === expectedHash &&
      data.fixtureSha256 === expectedHash, 'incorrect fixture digest or size');
    if (expectedHash === fixtureHash) validateImageReceipt(data.image);
  }
  if (scenario === 'success') check(data.completionHttpStatus === 200, 'expected backend completion success');
  if (!finished) check(data.completedObjects === 0 && data.remainingMultipartUploads === 0,
    'failed or cancelled upload has outstanding work');
  if (scenario === 'cancel') check(data.abortHttpStatus === 200, 'missing successful abort');
  check(Array.isArray(data.parts) && data.parts.length > 0, 'missing parts');
  for (const part of data.parts) {
    const partFields = ['partNumber', 'signerTask', 'signerHttpStatus', 's3HttpStatus'];
    if (part.s3HttpStatus >= 400) partFields.push('s3ErrorCode');
    exactFields(part, partFields);
    check(['A','B'].includes(part.signerTask) && part.signerHttpStatus === 200 && Number.isInteger(part.partNumber) &&
      part.partNumber >= 1 && part.partNumber <= 6 && Number.isInteger(part.s3HttpStatus) &&
      part.s3HttpStatus >= 200 && part.s3HttpStatus < 600, 'invalid part evidence');
    if (part.s3HttpStatus >= 400) check(/^[a-zA-Z][a-zA-Z0-9]{0,79}$/.test(part.s3ErrorCode), 'invalid S3 error code');
  }
  if (finished) check(new Set(data.parts.filter(p => p.s3HttpStatus === 200).map(p => p.partNumber)).size === 6,
    'missing S3 receipt for fixture part');
  validateParts(scenario, data.parts);
}
