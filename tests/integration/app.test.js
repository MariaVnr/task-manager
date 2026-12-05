const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const { createApp } = require('../../src/app');
const { createLogger } = require('../../src/shared/logger');
const { getContext } = require('../../src/shared/context');
const { NotFound, ValidationError } = require('../../src/shared/errors');

async function startServer(configure) {
  const lines = [];
  const log = createLogger((line) => lines.push(JSON.parse(line)));
  const router = express.Router();
  configure(router);
  const app = createApp({ routes: [{ path: '/', router }], log });
  const server = await new Promise((resolve) => {
    const s = app.listen(0, () => resolve(s));
  });
  const base = `http://127.0.0.1:${server.address().port}`;
  const close = () =>
    new Promise((resolve) => {
      server.closeAllConnections();
      server.close(resolve);
    });
  return { base, lines, close };
}

const tick = () => new Promise((resolve) => setTimeout(resolve, 20));

test('невідомий роут повертає 404 у єдиному форматі з requestId', async (t) => {
  const s = await startServer(() => {});
  t.after(s.close);

  const res = await fetch(`${s.base}/nope`);
  const body = await res.json();

  assert.equal(res.status, 404);
  assert.equal(body.error.code, 'NOT_FOUND');
  assert.ok(body.error.requestId);
  assert.equal(body.error.requestId, res.headers.get('x-request-id'));
});

test('синхронна типізована помилка перетворюється на відповідь', async (t) => {
  const s = await startServer((router) => {
    router.get('/missing', () => {
      throw new NotFound('task not found');
    });
  });
  t.after(s.close);

  const res = await fetch(`${s.base}/missing`);
  const body = await res.json();

  assert.equal(res.status, 404);
  assert.equal(body.error.message, 'task not found');
});

test('помилка в async-обробнику теж потрапляє в глобальний обробник', async (t) => {
  const s = await startServer((router) => {
    router.get('/bad', async () => {
      throw new ValidationError('bad input');
    });
  });
  t.after(s.close);

  const res = await fetch(`${s.base}/bad`);
  const body = await res.json();

  assert.equal(res.status, 400);
  assert.equal(body.error.code, 'VALIDATION_ERROR');
});

test('невідома помилка дає 500 без внутрішніх деталей, деталі лише в логу', async (t) => {
  const s = await startServer((router) => {
    router.get('/crash', () => {
      throw new Error('secret db password');
    });
  });
  t.after(s.close);

  const res = await fetch(`${s.base}/crash`);
  const text = await res.text();

  assert.equal(res.status, 500);
  assert.equal(JSON.parse(text).error.code, 'INTERNAL_ERROR');
  assert.ok(!text.includes('secret'));

  const errorLine = s.lines.find((line) => line.level === 'error');
  assert.ok(errorLine.error.includes('secret'));
});

test('некоректний JSON у тілі дає 400 VALIDATION_ERROR', async (t) => {
  const s = await startServer((router) => {
    router.post('/echo', (req, res) => res.json(req.body));
  });
  t.after(s.close);

  const res = await fetch(`${s.base}/echo`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: '{bad',
  });
  const body = await res.json();

  assert.equal(res.status, 400);
  assert.equal(body.error.code, 'VALIDATION_ERROR');
});

test('контекст запиту зберігається після розбору тіла запиту', async (t) => {
  const s = await startServer((router) => {
    router.post('/ctx', (req, res) => res.json({ requestId: getContext().requestId }));
  });
  t.after(s.close);

  const res = await fetch(`${s.base}/ctx`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ a: 1 }),
  });
  const body = await res.json();

  assert.equal(body.requestId, res.headers.get('x-request-id'));
});

test('усі рядки логу одного запиту мають однаковий requestId', async (t) => {
  const s = await startServer((router) => {
    router.get('/missing', () => {
      throw new NotFound();
    });
  });
  t.after(s.close);

  const res = await fetch(`${s.base}/missing`);
  await tick();
  const requestId = res.headers.get('x-request-id');

  const messages = s.lines.map((line) => line.msg);
  assert.deepEqual(messages, ['request started', 'request failed', 'request finished']);
  assert.ok(s.lines.every((line) => line.requestId === requestId));
});
