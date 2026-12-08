import { readFileSync } from 'node:fs';
import { validateCatalog } from '../demos/sublimate/implementations/catalog.mjs';

const origin = process.argv[2];
if (!/^https:\/\/[a-z0-9]+\.execute-api\.[a-z0-9-]+\.amazonaws\.com$/.test(origin)) {
  throw new Error('Expected the verified public demo origin');
}
const entries = validateCatalog(JSON.parse(readFileSync(new URL('../demos/sublimate/implementations/catalog.json', import.meta.url), 'utf8')));
for (const [i, {id, label}] of entries.entries()) {
  // Encode punctuation so labels stay literal text inside GitHub Markdown links.
  const text = label.replace(/[^\p{L}\p{N} -]/gu, c => '&#' + c.codePointAt(0) + ';');
  console.log((i + 3) + '. [After · ' + text + '](' + origin + '/a/sublimate/?scenario=success&implementation=' + id + ')');
}
