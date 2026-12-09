import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {createInterface} from 'node:readline';
import {fileURLToPath} from 'node:url';
import {checkSessionGallery} from '../check-session-gallery.mjs';
import {chromium, firefox} from 'playwright';
import {checkUploads} from '../check-uploads.mjs';
import {readCatalog} from '../matrix.mjs';
import {checkImageFailures} from '../image-link.browser.mjs';

const binary = process.argv[2];
assert.ok(binary, 'Pass the verified MinIO binary');
const catalog = await readCatalog();
const supervisor = spawn(process.execPath, [fileURLToPath(new URL('run.mjs', import.meta.url)), binary, '--interactive'], {
  env: {...process.env, DEMO_PORT: '0'}, stdio: ['ignore', 'pipe', 'inherit'],
});
const stopped = once(supervisor, 'exit');
const output = createInterface({input: supervisor.stdout});


try {
  let before;
  for await (const line of output) {
    if (line.startsWith('Before · EvaporateJS')) {
      before = line.match(/http:\/\/\S+$/)?.[0];
      break;
    }
  }
  assert.ok(before, 'The local launcher must print its interactive URL');
  await checkSessionGallery(chromium, new URL(before).origin);
  for (const engine of [chromium, firefox]) await checkUploads(engine, before, {catalog});
} finally {
  output.close();
  supervisor.kill('SIGTERM');
  await stopped;
}
await checkImageFailures(chromium);
