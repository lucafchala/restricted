import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';

const raiz = new URL('../', import.meta.url);
const le = (f) => readFileSync(new URL(f, raiz), 'utf8');

// The CSP allows each inline script by its hash. Change the script but not
// _headers, and the page opens with the script dead and nothing says so.
test('_headers lists exactly the inline scripts, and there is no inline event', () => {
  const politica = le('_headers').match(/script-src ([^;]*);/)[1].split(' ');
  const paginas = readdirSync(raiz).filter((f) => f.endsWith('.html'));
  const doHtml = paginas.flatMap((f) => [...le(f).matchAll(/<script>([\s\S]*?)<\/script>/g)]
    .map((m) => `'sha256-${createHash('sha256').update(m[1]).digest('base64')}'`));
  assert.ok(doHtml.length);
  assert.deepEqual(politica.filter((x) => x.startsWith("'sha256-")).sort(), doHtml.sort(), `right hashes for _headers: ${doHtml.join(' ')}`);
  assert.ok(!politica.includes("'unsafe-inline'"));
  for (const f of paginas) assert.doesNotMatch(le(f).replace(/<script[\s\S]*?<\/script>/g, ''), /<[^>]+\son[a-z]+\s*=\s*["']|javascript:/i, f);
});
