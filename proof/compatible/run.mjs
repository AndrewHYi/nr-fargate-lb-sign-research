import { execFileSync, fork, spawn } from 'node:child_process';
import { randomBytes, createHash } from 'node:crypto';
import { once } from 'node:events';
import { createServer, request } from 'node:http';
import { mkdir, mkdtemp, readFile, rename, rm, stat, writeFile, copyFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as pause } from 'node:timers/promises';
import { S3Client, CreateBucketCommand, ListMultipartUploadsCommand } from '@aws-sdk/client-s3';
import { AssumeRoleCommand, STSClient } from '@aws-sdk/client-sts';
import { chromium } from 'playwright';
import { runCase } from '../browser-case.mjs';
import { check, ProofCheck } from '../evidence.mjs';
import { artifactPath, checkHostedCatalog, demoPath, readCatalog, runMatrix } from '../matrix.mjs';

const [binary, destination] = process.argv.slice(2);
check(binary && destination, 'Expected a verified MinIO executable and --interactive or an output directory');
const interactive = destination === '--interactive';
const root = fileURLToPath(new URL('../../', import.meta.url));
const bucket = 'proof-bucket', region = 'us-east-1', domain = 's3.localhost';
const virtualHost = bucket + '.' + domain;
const s3Origin = 'http://' + virtualHost;
const demoPort = Number(process.env.DEMO_PORT ?? 4173);
if (interactive) check(Number.isInteger(demoPort) && demoPort >= 0 && demoPort <= 65535, 'Invalid DEMO_PORT');
const before = '/a/evaporate/?scenario=cross';
const after = '/a/sublimate/?scenario=success';
const release = 'RELEASE.2025-09-07T16-13-09Z';

async function listen(server, port = 0) {
  server.listen(port, '127.0.0.1');
  await once(server, 'listening');
  return server.address().port;
}

function forward(incoming, outgoing, port, headers) {
  let receivedResponse = false;
  const upstream = request({host: '127.0.0.1', port, path: incoming.url, method: incoming.method, headers}, res => {
    receivedResponse = true;
    res.on('error', () => outgoing.destroy());
    function sendResponse() { outgoing.writeHead(res.statusCode, res.headers); res.pipe(outgoing); }
    if (incoming.method === 'PUT' && res.statusCode >= 400 && !incoming.complete) {
      // Storage can reject a signature before the browser finishes sending the part.
      // Drain the browser's PUT before closing its socket so it can read the XML error.
      incoming.unpipe(upstream);
      upstream.end();
      incoming.once('end', sendResponse);
      incoming.resume();
    } else sendResponse();
  });
  upstream.on('error', () => { if (!receivedResponse) outgoing.destroy(); });
  incoming.on('aborted', () => upstream.destroy());
  incoming.pipe(upstream);
}

function closeServer(server) {
  server.closeAllConnections();
  return new Promise(resolve => server.close(resolve));
}

async function runProof() {
  const catalog = await readCatalog();
  const run = 'local-' + randomBytes(8).toString('hex');
  const temp = await mkdtemp(join(tmpdir(), 'sublimate-minio-'));
  const cleanup = [() => rm(temp, {recursive: true, force: true})];
  const env = {PATH: process.env.PATH, TMPDIR: temp, AWS_EC2_METADATA_DISABLED: 'true'};
  // Track the child processes alongside the temporary storage directory for normal and interrupted runs.
  function manage(child) {
    const stopped = once(child, 'exit').catch(() => {});
    cleanup.push(async () => { child.kill(); await stopped; });
    return child;
  }
  let terminating = false;
  async function stop(signal) {
    if (terminating) return;
    terminating = true;
    while (cleanup.length) await cleanup.pop()();
    if (signal) process.exit(130);
  }
  const interrupt = () => { void stop(true); };
  process.once('SIGTERM', interrupt);
  process.once('SIGINT', interrupt);
  try {
    const reservation = createServer();
    const storagePort = await listen(reservation);
    await new Promise(resolve => reservation.close(resolve));
    const endpoint = 'http://127.0.0.1:' + storagePort;
    const credentials = {accessKeyId: randomBytes(12).toString('hex'), secretAccessKey: randomBytes(32).toString('hex')};
    const version = execFileSync(binary, ['--version'], {env, encoding: 'utf8'});
    check(version.includes(release), 'Unexpected MinIO release');
    await mkdir(join(temp, 'certs'));
    const minio = manage(spawn(binary, ['server', join(temp, 'store'), '--address', '127.0.0.1:' + storagePort,
      '--console-address', '127.0.0.1:0', '--certs-dir', join(temp, 'certs'), '--quiet'], {env: {...env, MINIO_BROWSER: 'off', MINIO_DOMAIN: domain,
      MINIO_ROOT_USER: credentials.accessKeyId, MINIO_ROOT_PASSWORD: credentials.secretAccessKey}, stdio: 'ignore'}));
    let healthy = false;
    for (let i = 0; i < 150 && minio.exitCode === null; i++) {
      // The cluster probe waits for object storage, bucket metadata and IAM initialization.
      healthy = await fetch(endpoint + '/minio/health/cluster').then(r => r.ok, () => false);
      if (healthy) break;
      await pause(200);
    }
    check(healthy, 'MinIO did not become ready on loopback');
    const opts = {region, endpoint, credentials, maxAttempts: 1};
    const client = new S3Client({...opts, forcePathStyle: true, requestChecksumCalculation: 'WHEN_REQUIRED'});
    const sts = new STSClient(opts);
    cleanup.push(() => { client.destroy(); sts.destroy(); });
    await client.send(new CreateBucketCommand({Bucket: bucket}));
    const storageAdapter = createServer((incoming, outgoing) => {
      const headers = {...incoming.headers};
      // Evaporate signs the hostname alone. Restore that exact Host on the ordinary-browser loopback hop.
      if (interactive && headers.host === virtualHost + ':' + adapterPort) {
        headers.host = virtualHost;
      }
      forward(incoming, outgoing, storagePort, headers);
    });
    const adapterPort = await listen(storageAdapter);
    const browserStorage = 'http://127.0.0.1:' + adapterPort;
    cleanup.push(() => closeServer(storageAdapter));
    const ports = {};
    const sessions = [];
    for (const task of ['A','B']) {
      const reply = await sts.send(new AssumeRoleCommand({
        RoleArn: 'arn:aws:iam::000000000000:role/proof', RoleSessionName: 'proof-' + task, DurationSeconds: interactive ? 43200 : 3600,
        Policy: JSON.stringify({Version: '2012-10-17', Statement: [{Effect: 'Allow', Action: 's3:*',
          Resource: ['arn:aws:s3:::' + bucket, 'arn:aws:s3:::' + bucket + '/*']}]}),
      }));
      const {AccessKeyId: accessKeyId, SecretAccessKey: secretAccessKey, SessionToken: sessionToken} = reply.Credentials;
      check(accessKeyId && secretAccessKey && sessionToken, 'MinIO STS did not issue temporary credentials');
      const identity = {accessKeyId, secretAccessKey, sessionToken};
      sessions.push(identity);
      const child = manage(fork(new URL('task.mjs', import.meta.url), {env, stdio: ['ignore','ignore','inherit','ipc']}));
      const ready = Promise.race([once(child, 'message'), once(child, 'exit').then(() => {
        throw new Error('Task exited before readiness');
      })]);
      child.send({config: {bucket, run, region, task, s3Origin}, endpoint: browserStorage, credentials: identity,
        browserS3Origin: interactive ? s3Origin + ':' + adapterPort : undefined});
      const [listeners] = await ready;
      for (const [demo, port] of Object.entries(listeners)) ports[task.toLowerCase() + '/' + demo] = port;
    }
    check(Object.keys(sessions[0]).every(k => sessions[0][k] !== sessions[1][k]), 'Task sessions are not distinct');

    const entries = new Map();
    if (interactive) {
      for (const demo of ['evaporate', 'sublimate']) {
        const html = await readFile(join(root, 'demos', demo, 'dist/index.html'), 'utf8');
        entries.set('/a/' + demo + '/', html
          .replace('<head>', '<head><script>window.proofEnvironment="Local MinIO";</script>'));
      }
    }
    const proxy = createServer((incoming, outgoing) => {
      if (interactive) {
        if (incoming.headers.host !== '127.0.0.1:' + proxy.address().port) { outgoing.writeHead(403).end(); return; }
        const path = incoming.url.split('?')[0];
        if (incoming.method === 'GET' && path === '/') {
          outgoing.writeHead(302, {Location: before}).end();
          return;
        }
        if (incoming.method === 'GET' && entries.has(path)) {
          outgoing.writeHead(200, {'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store'}).end(entries.get(path));
          return;
        }
      }
      const port = ports[incoming.url.split('/').slice(1, 3).join('/')];
      if (!port) { outgoing.writeHead(404).end(); return; }
      forward(incoming, outgoing, port, incoming.headers);
    });
    const origin = 'http://127.0.0.1:' + await listen(proxy, interactive ? demoPort : 0);
    cleanup.push(() => closeServer(proxy));
    await checkHostedCatalog(origin, catalog);
    if (interactive) {
      console.log('Before · EvaporateJS   ' + origin + before);
      console.log('After · Sublimate      ' + origin + after);
      for (const implementation of catalog) {
        console.log('After · ' + implementation.label + '   ' + origin + demoPath({scenario: 'success', implementation}));
      }
      console.log('Open a demo and click Upload test image. Press Ctrl+C to stop and remove local data.');
      // Start a fresh pair of sessions and a clean bucket before the temporary credentials expire.
      await pause(11 * 60 * 60 * 1000);
      return;
    }
    // Stock Evaporate signs hostname without a port. Chromium preserves Host while connecting to the ephemeral socket.
    const browser = await chromium.launch({headless: process.env.HEADED !== '1', args: ['--no-proxy-server',
      '--host-resolver-rules=MAP ' + new URL(s3Origin).hostname + ' 127.0.0.1:' + adapterPort]});
    cleanup.push(() => browser.close());
    function storageKey(url) {
      if (url.origin === s3Origin) return url.pathname.slice(1);
      if (url.origin === browserStorage && url.pathname.startsWith('/' + bucket + '/')) return url.pathname.slice(bucket.length + 2);
    }
    function revision(path) {
      const git = args => execFileSync('git', ['-C', resolve(root, path), ...args], {encoding: 'utf8'}).trim();
      return {commit: git(['rev-parse', 'HEAD']), dirty: Boolean(git(['status', '--porcelain']))};
    }
    const sha256 = async path => createHash('sha256').update(await readFile(path)).digest('hex');
    const provenance = {parent: revision(root)};
    for (const demo of ['evaporate','sublimate']) {
      const path = join(root, 'demos', demo);
      provenance[demo] = {...revision(path), browserBundleSha256: await sha256(join(path, 'dist/app.js'))};
    }
    provenance.library = revision('packages/sublimate');
    const output = resolve(destination);
    await mkdir(dirname(output), {recursive: true});
    const staged = await mkdtemp(join(dirname(output), '.minio-recordings-'));
    cleanup.push(() => rm(staged, {recursive: true, force: true}));
    await runMatrix(catalog, async experiment => {
      const path = artifactPath(experiment);
      const {result, videoPath, key, implementationSha256} = await runCase(browser, temp, experiment.scenario, {
        origin, storageKey, client, bucket, run, label: 'Local MinIO', implementation: experiment.implementation});
      if (implementationSha256) {
        const id = experiment.implementation?.id ?? 'sublimate';
        const expected = await sha256(join(root, 'demos/sublimate/dist/implementations', id + '.js'));
        check(implementationSha256 === expected, 'browser uploader module differed from the local build');
      }
      const active = await client.send(new ListMultipartUploadsCommand({Bucket: bucket, Prefix: key}));
      check(!active.IsTruncated && !active.Uploads?.length, 'MinIO reported an orphaned multipart upload');
      const summary = {environment: 'Local MinIO', storageRelease: release,
        run, provenance,
        distinctTemporarySessions: true, ...result, remainingMultipartUploads: 0};
      const size = (await stat(videoPath)).size;
      check(size > 0 && size < 95 * 1024 * 1024, 'invalid recording size');
      const prefix = join(staged, path);
      await mkdir(dirname(prefix), {recursive: true});
      await writeFile(prefix + '.json', JSON.stringify(summary, null, 2) + '\n');
      await copyFile(videoPath, prefix + '.webm');
      console.log(path + ' verified: ' + result.outcome);
    });
    const active = await client.send(new ListMultipartUploadsCommand({Bucket: bucket}));
    check(!active.IsTruncated && !active.Uploads?.length, 'MinIO reported an orphaned multipart upload');
    // Publish a complete set in one rename. A nonempty destination cannot be replaced.
    await rename(staged, output);
    console.log('Verified recordings and sanitized receipts: ' + output);
  } finally {
    await stop(false);
    process.removeListener('SIGTERM', interrupt);
    process.removeListener('SIGINT', interrupt);
  }
}

async function main() {
  do { await runProof(); } while (interactive);
}
main().catch(error => {
  // Storage errors can contain signed URLs or request details. Print only approved diagnostics.
  console.error(error instanceof ProofCheck ? error.message : 'Local proof stopped: ' + (error.code ?? error.name));
  process.exitCode = 1;
});
