// node --test feedback/test/*.test.mjs
import assert from 'node:assert/strict';
import { test } from 'node:test';
import worker from '../src/index.js';

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
const good = { name: 'Ada', email: 'ada@example.org', message: 'The map is empty.\nIn dark mode.', page: '/entity/E1', version: '0.3.0' };

async function post(fields, { env = {}, headers = {} } = {}) {
  const sent = [];
  const form = new FormData();
  for (const [k, v] of Object.entries(fields)) form.append(k, v instanceof Uint8Array ? new Blob([v]) : v, ...(v instanceof Uint8Array ? ['x.png'] : []));
  const body = new Response(form);
  const bytes = await body.arrayBuffer();
  const request = new Request('https://feedback.example.org/', {
    method: 'POST', body: bytes,
    headers: { 'Content-Type': body.headers.get('Content-Type'), 'Content-Length': String(bytes.byteLength), 'User-Agent': 'Test', ...headers },
  });
  const free = { limit: async () => ({ success: true }) };
  const res = await worker.fetch(request, { FROM: 'f@example.org', TO: 't@example.org', PER_ADDRESS: free, OVERALL: free, EMAIL: { send: async (m) => sent.push(m) }, ...env });
  return { status: res.status, body: await res.json(), sent, cors: res.headers.get('Access-Control-Allow-Origin') };
}

test('sends the message with the picture', async () => {
  const { status, sent, cors } = await post({ ...good, screenshot: PNG });
  assert.equal(status, 200);
  assert.equal(cors, '*');
  assert.equal(sent.length, 1);
  const [m] = sent;
  assert.equal(m.to, 't@example.org');
  assert.deepEqual(m.replyTo, { email: 'ada@example.org', name: 'Ada' });
  assert.equal(m.subject, 'Feedback: The map is empty. In dark mode.');
  assert.match(m.text, /^The map is empty\.\nIn dark mode\.\n\n--\nFrom: Ada <ada@example\.org>\nPage: \/entity\/E1\nPanel: 0\.3\.0\nBrowser: Test\n$/);
  assert.equal(m.attachments[0].filename, 'screenshot.png');
  assert.equal(m.attachments[0].content.byteLength, PNG.length);
});

test('works without a picture', async () => assert.deepEqual((await post(good)).sent[0].attachments, []));

test('keeps header lines whole', async () => {
  const { sent } = await post({ ...good, name: 'A\r\nBcc: x@example.org', message: 'Hi\r\nBcc: y@example.org' });
  assert.equal(sent[0].replyTo.name, 'A Bcc: x@example.org');
  assert.doesNotMatch(sent[0].subject, /[\r\n]/);
});

test('refuses what is wrong', async () => {
  const cases = [
    [{ ...good, name: ' ' }, {}, 422, 'incomplete'],
    [{ ...good, email: 'ada' }, {}, 422, 'invalid_email'],
    [{ ...good, email: 'a@b.org, c@d.org' }, {}, 422, 'invalid_email'],
    [{ ...good, screenshot: new TextEncoder().encode('<svg onload=x>') }, {}, 422, 'invalid_picture'],
    [good, { headers: { 'Content-Length': '99999999' } }, 413, 'too_large'],
    [good, { env: { PER_ADDRESS: { limit: async () => ({ success: false }) } } }, 429, 'too_many'],
    [good, { env: { EMAIL: { send: async () => { throw Object.assign(new Error(), { code: 'E_X' }); } } } }, 502, 'not_sent'],
  ];
  for (const [fields, options, status, code] of cases) {
    const r = await post(fields, options);
    assert.equal(r.status, status);
    assert.equal(r.body.error.code, code);
    assert.equal(r.sent.length, 0);
  }
});

test('drops what programs fill in', async () => {
  const { status, sent } = await post({ ...good, website: 'https://spam.example' });
  assert.equal(status, 200);
  assert.equal(sent.length, 0);
});
