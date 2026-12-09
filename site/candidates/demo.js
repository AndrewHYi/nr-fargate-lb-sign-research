import { fixtureFile, PART_SIZE } from './fixture.js';
import { endpoint, LocalStorageRun } from './storage.js';

const start = document.querySelector('#start');
const cancel = document.querySelector('#cancel');
const status = document.querySelector('#status');
const receipts = document.querySelector('#receipts');
const progress = document.querySelector('#progress');
const totals = document.querySelector('#totals');
const result = document.querySelector('#result');
const preview = document.querySelector('#preview');
let active;
let previewUrl;

async function scriptText(url) {
  const response = await fetch(url, { credentials: 'omit', redirect: 'error' });
  if (!response.ok) throw new Error('Could not load the demo module (HTTP ' + response.status + ').');
  return response.text();
}

function receipt(message) {
  const row = document.createElement('li');
  row.textContent = message;
  receipts.append(row);
}

function finish(run, message) {
  if (active !== run) return;
  clearTimeout(run.timer);
  run.port?.close();
  run.frame?.remove();
  active = undefined;
  status.textContent = message;
  start.disabled = false;
  cancel.disabled = true;
}

function finishCancellation(run) {
  if (run.addRejected && run.cancelResolved) {
    finish(run, run.storage.state === 'aborted' ? 'Upload cancelled. Local storage acknowledged the abort.'
      : 'Cancellation failed. Local storage did not acknowledge the abort.');
  }
}

async function handle(run, data) {
  if (active !== run) return;
  const { storage } = run;
  switch (data.type) {
    case 'request': {
      const response = await storage.request(data.request);
      if (active !== run) return;
      if (response.status >= 400) receipt('Local simulator rejected request · HTTP ' + response.status + ' · ' + JSON.parse(response.body).error);
      run.port.postMessage({ type: 'response', id: data.id, response });
      break;
    }
    case 'started':
      status.textContent = 'Uploading the test image…';
      cancel.disabled = false;
      break;
    case 'progress':
      if (Number.isFinite(data.fraction) && data.fraction >= 0 && data.fraction <= 1) {
        const percent = Math.round(100 * data.fraction);
        if (percent !== run.percent) receipt('Uploader progress callback · ' + percent + '%.');
        run.percent = percent;
      }
      break;
    case 'complete-callback':
      receipt('Uploader complete callback · ' + (data.key === storage.key ? 'matching object key.' : 'unexpected object key.'));
      break;
    case 'error-callback':
      receipt('Uploader error callback · ' + String(data.message).slice(0, 240));
      break;
    case 'resolved':
      if (storage.state !== 'complete' || data.key !== storage.key) {
        finish(run, 'Upload failed. The returned key has no matching completed object.');
      } else {
        receipt('add() resolved with the completed object key.');
        previewUrl = URL.createObjectURL(storage.completedImage());
        preview.src = previewUrl;
        result.hidden = false;
        finish(run, 'Upload complete. All six parts passed checksum verification.');
      }
      break;
    case 'rejected':
      receipt('add() rejected · ' + String(data.name).slice(0, 80) + ' · ' + String(data.message).slice(0, 240));
      if (run.cancelling && data.name === 'AbortError') {
        run.addRejected = true;
        finishCancellation(run);
      } else {
        finish(run, 'Upload failed. ' + String(data.message).slice(0, 240));
      }
      break;
    case 'cancelled':
      receipt('cancel() resolved.');
      run.cancelResolved = true;
      finishCancellation(run);
      break;
    case 'cancel-error':
      finish(run, 'Cancellation failed. ' + String(data.message).slice(0, 240));
      break;
  }
}

async function launch() {
  start.disabled = true;
  cancel.disabled = true;
  receipts.replaceChildren();
  result.hidden = true;
  preview.removeAttribute('src');
  if (previewUrl) URL.revokeObjectURL(previewUrl);
  progress.value = 0;
  totals.textContent = '0 of 36 MiB accepted';
  status.textContent = 'Preparing the local test image…';
  const run = {};
  active = run;
  run.timer = setTimeout(() => finish(run, 'Demo timed out. The uploader did not finish.'), 60_000);
  try {
    const [source, bridge] = await Promise.all([
      scriptText(new URL('./implementation.js', document.baseURI)),
      scriptText(new URL('./worker.js', import.meta.url))
    ]);
    if (active !== run) return;
    const file = fixtureFile();
    run.storage = new LocalStorageRun(file, message => {
      if (active !== run) return;
      receipt(message);
      // Count distinct parts acknowledged before completion or cleanup.
      progress.value = Math.max(progress.value, run.storage.accepted.size);
      totals.textContent = progress.value * PART_SIZE / (1024 ** 2) + ' of 36 MiB accepted';
    });
    const channel = new MessageChannel();
    run.port = channel.port1;
    run.port.onmessage = ({ data }) => handle(run, data).catch(error => finish(run, 'Demo failed. ' + error.message));
    const frame = document.createElement('iframe');
    frame.hidden = true;
    frame.title = 'Isolated candidate runtime';
    frame.sandbox = 'allow-scripts';
    frame.src = new URL('./sandbox.html', import.meta.url);
    frame.onload = () => {
      if (active === run) frame.contentWindow.postMessage({ source, bridge, file, endpoint }, '*', [channel.port2]);
    };
    run.frame = frame;
    document.body.append(frame);
  } catch (error) { finish(run, 'Demo failed. ' + error.message); }
}

addEventListener('message', event => {
  if (active && event.source === active.frame?.contentWindow && event.data === 'candidate-worker-error') {
    finish(active, 'Demo failed. The isolated uploader worker could not start.');
  }
});
start.addEventListener('click', launch);
start.disabled = false;
status.textContent = 'Ready to upload.';
cancel.addEventListener('click', () => {
  active.cancelling = true;
  cancel.disabled = true;
  status.textContent = 'Cancelling the upload…';
  active.port.postMessage({ type: 'cancel' });
});
