import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {createInterface} from 'node:readline';
import {fileURLToPath} from 'node:url';
import {chromium} from 'playwright';

const binary = process.argv[2];
assert.ok(binary, 'Pass the verified MinIO binary');
const supervisor = spawn(process.execPath, [fileURLToPath(new URL('run.mjs', import.meta.url)), binary, '--interactive'], {
  env: {...process.env, DEMO_PORT: '0'}, stdio: ['ignore', 'pipe', 'inherit'],
});
const stopped = once(supervisor, 'exit');
const output = createInterface({input: supervisor.stdout});
let browser;
try {
  let before;
  for await (const line of output) {
    if (line.startsWith('Before · EvaporateJS')) {
      before = line.match(/http:\/\/\S+$/)?.[0];
      break;
    }
  }
  assert.ok(before, 'The local launcher must print its interactive URL');
  browser = await chromium.launch();
  const page = await browser.newPage();
  await page.goto(before);
  for (const [scenario, status, expected] of [['cross', 'failed', 403], ['success', 'complete', 200]]) {
    if (scenario === 'success') await page.getByRole('link', {name: 'After · Sublimate'}).click();
    await page.getByText('Local MinIO', {exact: true}).waitFor();
    const [part] = await Promise.all([
      page.waitForResponse(res => res.request().method() === 'PUT' && new URL(res.url()).searchParams.get('partNumber') === '6'),
      page.getByRole('button', {name: 'Upload fixture'}).click(),
    ]);
    assert.equal(part.status(), expected);
    assert.ok(await part.headerValue('x-amz-request-id'), 'Storage supplied the sixth PUT response');
    if (scenario === 'cross') assert.match(await part.text(), /<Code>SignatureDoesNotMatch<\/Code>/);
    await page.getByTestId('status').getByText(status, {exact: true}).waitFor();
    if (scenario === 'cross') {
      assert.match(await page.getByTestId('credentials').innerText(), /Browser credentials: task A · Part 6 signer: task B/);
    } else {
      assert.match(await page.getByRole('row', {name: 'Task B 6 6'}).innerText(), /Task B\s+6\s+6/);
      assert.equal(await page.getByTestId('outcome').innerText(), 'resolved');
    }
    console.log(scenario + ': part 6 returned ' + expected + ', upload ' + status);
  }
} finally {
  output.close();
  supervisor.kill('SIGTERM');
  await stopped;
  await browser?.close();
}
