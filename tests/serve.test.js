import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { request } from 'node:http';
import { createStaticServer } from '../scripts/serve.mjs';

let server;
let port;

before(async () => {
  server = createStaticServer();
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  port = server.address().port;
});

after(() => new Promise((resolve) => server.close(resolve)));

/** Requisição crua (sem normalizar "..", para testar path traversal). */
function get(path, method = 'GET') {
  return new Promise((resolve, reject) => {
    const req = request({ host: '127.0.0.1', port, path, method }, (res) => {
      let body = '';
      res.setEncoding('utf8');
      res.on('data', (c) => (body += c));
      res.on('end', () => resolve({ status: res.statusCode, type: res.headers['content-type'], body }));
    });
    req.on('error', reject);
    req.end();
  });
}

test('serve index.html na raiz', async () => {
  const res = await get('/');
  assert.equal(res.status, 200);
  assert.match(res.type, /text\/html/);
  assert.match(res.body, /Amigo Secreto/);
  assert.match(res.body, /<script type="module" src="src\/main\.js">/);
});

test('serve CSS e módulos JS com o MIME correto', async () => {
  assert.match((await get('/styles.css')).type, /text\/css/);
  const js = await get('/src/main.js');
  assert.equal(js.status, 200);
  assert.match(js.type, /text\/javascript/);
});

test('bloqueia path traversal e arquivos ocultos', async () => {
  for (const path of ['/../package.json', '/%2e%2e/%2e%2e/etc/passwd', '/src/..%2f..%2f..%2fetc/passwd', '/.git/config']) {
    const res = await get(path);
    assert.equal(res.status, 404, path);
  }
});

test('404 para arquivo inexistente e 405 para POST', async () => {
  assert.equal((await get('/nao-existe.js')).status, 404);
  assert.equal((await get('/', 'POST')).status, 405);
});

test('todos os arquivos referenciados pelo index.html existem', async () => {
  const html = (await get('/')).body;
  const refs = [...html.matchAll(/(?:href|src)="([^"#:]+)"/g)].map((m) => m[1]);
  assert.ok(refs.length >= 2);
  for (const ref of refs) assert.equal((await get(`/${ref}`)).status, 200, ref);
});
