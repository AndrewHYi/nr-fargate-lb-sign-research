import { FILE_SIZE, PART_COUNT, PART_SIZE } from './fixture.js';

export const endpoint = 'https://signer.invalid/a/signer';
const signerB = 'https://signer.invalid/b/signer/sign';
const signerRoutes = new Set(['start', 'sign', 'abort', 'complete'].map(op => endpoint + '/' + op));
signerRoutes.add(signerB);
const reply = (status, value, headers = {}) => ({
  status, headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(value)
});

async function checksum(blob) {
  const bytes = new Uint8Array(await crypto.subtle.digest('SHA-256', await blob.arrayBuffer()));
  return btoa(String.fromCharCode(...bytes));
}

// Every run has its own upload, issued URLs and receipt ledger. Only this side of
// the worker boundary can credit parts or construct the completed image.
export class LocalStorageRun {
  state = 'idle';
  accepted = new Map();
  key = 'local/' + crypto.randomUUID() + '/fixture.bmp';
  uploadId = crypto.randomUUID();
  #signed = new Map();
  #checksums = new Map();
  #requestId;

  constructor(file, receipt) {
    this.file = file;
    this.receipt = receipt;
  }

  async request({ url, method, headers, body }) {
    if (method === 'PUT' && this.#signed.has(url)) return this.#put(this.#signed.get(url), headers, body);
    if (method !== 'POST' || !signerRoutes.has(url)) {
      return reply(403, { error: 'Unknown local URL or method' });
    }

    if (!/^application\/json\b/i.test(new Headers(headers).get('content-type') ?? '')) {
      return reply(415, { error: 'Expected application/json' });
    }
    let data;
    try { data = JSON.parse(await body.text()); }
    catch { return reply(400, { error: 'Expected a JSON request' }); }
    if (!data || typeof data.requestId !== 'string' || !/^[A-Za-z0-9_-]{16,128}$/.test(data.requestId) || (this.#requestId && this.#requestId !== data.requestId)) {
      return reply(400, { error: 'Invalid upload request ID' });
    }
    const operation = url.split('/').pop();
    if (operation === 'start') {
      if (data.name !== this.file.name || data.size !== FILE_SIZE || data.partSize !== PART_SIZE) {
        return reply(400, { error: 'Incorrect file name, file size or part size' });
      }
      if (this.state === 'idle') {
        this.#requestId = data.requestId;
        this.state = 'open';
        this.receipt('Started one local multipart upload.');
      }
      if (this.state !== 'open') return reply(409, { error: 'Upload already closed' });
      return reply(200, { key: this.key, uploadId: this.uploadId });
    }

    const hasIdentity = data.key === this.key && data.uploadId === this.uploadId;
    if (operation === 'abort' && (hasIdentity || data.name === this.file.name)) {
      if (this.state === 'complete') return reply(409, { error: 'Object already complete' });
      this.state = 'aborted';
      this.#requestId = data.requestId;
      this.accepted.clear();
      this.#signed.clear();
      this.receipt('Abort acknowledged · 0 open uploads · 0 completed objects.');
      return reply(200, {});
    }
    if (!hasIdentity || !this.#requestId) return reply(403, { error: 'Unknown upload' });

    if (operation === 'complete') {
      if (!Array.isArray(data.parts) || data.parts.length !== PART_COUNT || this.accepted.size !== PART_COUNT ||
          !data.parts.every((part, i) => part?.partNumber === i + 1 && part.etag === this.accepted.get(i + 1)?.etag)) {
        return reply(400, { error: 'Completion requires all six ordered storage receipts' });
      }
      this.state = 'complete';
      this.receipt('Complete acknowledged · 1 object · 36 MiB · 0 open uploads.');
      return reply(200, { key: this.key });
    }
    if (operation !== 'sign' || this.state !== 'open') return reply(409, { error: 'Upload is closed' });
    const parts = data.partNumbers;
    if (!Array.isArray(parts) || !parts.length || parts.length > 5 || new Set(parts).size !== parts.length ||
        !parts.every(n => Number.isInteger(n) && n >= 1 && n <= PART_COUNT)) {
      return reply(400, { error: 'Invalid part numbers' });
    }
    if (parts.includes(PART_COUNT) && url !== signerB) {
      this.receipt('Signer A redirected the final signing request to signer B · HTTP 307.');
      return reply(307, {}, { Location: signerB });
    }
    const task = url === signerB ? 'B' : 'A';
    const urls = await Promise.all(parts.map(async partNumber => {
      if (!this.#checksums.has(partNumber)) {
        this.#checksums.set(partNumber, checksum(this.file.slice((partNumber - 1) * PART_SIZE, partNumber * PART_SIZE)));
      }
      const checksumSHA256 = await this.#checksums.get(partNumber);
      const url = 'https://storage.invalid/' + crypto.randomUUID();
      this.#signed.set(url, { partNumber, checksumSHA256, task });
      return { partNumber, checksumSHA256, url };
    }));
    this.receipt('Signer ' + task + ' signed ' + (parts.length === 1 ? 'part ' : 'parts ') + parts.join(', ') + '.');
    return reply(200, { urls });
  }

  async #put({ partNumber, checksumSHA256, task }, headers, body) {
    // Leave time to operate Cancel while a local PUT is in flight.
    await new Promise(resolve => setTimeout(resolve, partNumber === 1 ? 250 : 900));
    if (!(body instanceof Blob) || body.size !== PART_SIZE ||
        new Headers(headers).get('x-amz-checksum-sha256') !== checksumSHA256 || await checksum(body) !== checksumSHA256) {
      return reply(400, { error: 'Part bytes or checksum header do not match the fixture' });
    }
    if (this.state !== 'open') return reply(409, { error: 'Upload is closed' });
    const etag = '"' + checksumSHA256 + '"';
    this.accepted.set(partNumber, { etag, body });
    this.receipt('Storage accepted part ' + partNumber + ' · signer ' + task + ' · 6 MiB · checksum verified.');
    return { status: 200, headers: { ETag: etag }, body: null };
  }

  completedImage() {
    const parts = Array.from({ length: PART_COUNT }, (_, i) => this.accepted.get(i + 1).body);
    return new Blob(parts, { type: this.file.type });
  }
}
