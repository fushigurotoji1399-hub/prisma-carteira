'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { start } = require('../server');
const psp = require('../psp');

async function call(base, method, path, body, token) {
  const headers = { 'content-type': 'application/json' };
  if (token) headers.authorization = 'Bearer ' + token;
  const res = await fetch(base + path, { method, headers, body: body ? JSON.stringify(body) : undefined });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data };
}

async function callRaw(base, path, rawBody, signature) {
  const res = await fetch(base + path, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-signature': signature },
    body: rawBody,
  });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data };
}

test('fluxo completo: registro, deposito, webhook idempotente, saque e extrato', async () => {
  const { server, store, port } = await start(0, ':memory:');
  const base = 'http://127.0.0.1:' + port;
  try {
    const badReferral = await call(base, 'POST', '/api/auth/register', {
      phone: '+5511900000098', cpf: '11111111113', name: 'Indicacao invalida', password: 'segredo1', referredBy: 'agencia 01',
    });
    assert.equal(badReferral.status, 400);

    const invalid = await call(base, 'POST', '/api/auth/register', {
      phone: '+5511900000099', cpf: '11111111112', name: 'Invalido', password: 'segredo1',
    });
    assert.equal(invalid.status, 400);

    const reg = await call(base, 'POST', '/api/auth/register', {
      phone: '+5511900000002',
      cpf: '52998224725',
      name: 'Bruno',
      password: 'segredo1',
      referredBy: 'agencia-01',
    });
    assert.equal(reg.status, 201);
    const token = reg.data.token;
    assert.equal(reg.data.user.balanceCents, 0);
    assert.equal(reg.data.user.referredBy, 'agencia-01');

    const dep = await call(base, 'POST', '/api/deposit', { amountCents: 5000 }, token);
    assert.equal(dep.status, 201);
    assert.match(dep.data.qrDataUrl, /^data:image\/png;base64,/);
    const { orderId, externalId } = dep.data;

    const wrongId = psp.buildWebhook({ externalId: 'outro', orderId, amountCents: 5000 });
    assert.equal((await callRaw(base, '/api/webhook/psp', wrongId.body, wrongId.signature)).status, 422);

    const noExternalId = psp.buildWebhook({ orderId, amountCents: 5000 });
    assert.equal((await callRaw(base, '/api/webhook/psp', noExternalId.body, noExternalId.signature)).status, 422);

    const noTimestamp = JSON.stringify({ externalId, orderId, amountCents: 5000, status: 'PAID' });
    assert.equal((await callRaw(base, '/api/webhook/psp', noTimestamp, psp.sign(noTimestamp))).status, 400);

    const expired = psp.buildWebhook({
      externalId,
      orderId,
      amountCents: 5000,
      at: new Date(Date.now() - 11 * 60 * 1000).toISOString(),
    });
    assert.equal((await callRaw(base, '/api/webhook/psp', expired.body, expired.signature)).status, 409);

    const webhook = psp.buildWebhook({ externalId, orderId, amountCents: 5000, status: 'PAID' });
    assert.equal((await callRaw(base, '/api/webhook/psp', webhook.body, webhook.signature)).status, 200);
    assert.equal((await callRaw(base, '/api/webhook/psp', webhook.body, webhook.signature)).status, 200);

    const me1 = await call(base, 'GET', '/api/me', null, token);
    assert.equal(me1.data.user.balanceCents, 5000);

    assert.equal((await callRaw(base, '/api/webhook/psp', webhook.body, 'deadbeef')).status, 401);

    const withdraw = await call(base, 'POST', '/api/withdraw', { amountCents: 2000, pixKey: 'bruno@example.com' }, token);
    assert.equal(withdraw.status, 201);
    assert.equal(withdraw.data.balanceCents, 3000);

    const big = await call(base, 'POST', '/api/withdraw', { amountCents: 999999, pixKey: 'x' }, token);
    assert.equal(big.status, 422);

    const rejected = await call(base, 'POST', `/api/withdraw/${withdraw.data.withdrawId}/reject`, null, token);
    assert.equal(rejected.status, 200);
    assert.equal(rejected.data.balanceCents, 5000);
    assert.equal((await call(base, 'POST', `/api/withdraw/${withdraw.data.withdrawId}/reject`, null, token)).status, 200);

    const withdraw2 = await call(base, 'POST', '/api/withdraw', { amountCents: 2000, pixKey: 'bruno@example.com' }, token);
    assert.equal(withdraw2.status, 201);
    const confirmed = await call(base, 'POST', `/api/withdraw/${withdraw2.data.withdrawId}/confirm`, null, token);
    assert.equal(confirmed.status, 200);
    assert.equal((await call(base, 'POST', `/api/withdraw/${withdraw2.data.withdrawId}/confirm`, null, token)).status, 200);

    const statement = await call(base, 'GET', '/api/statement', null, token);
    assert.equal(statement.status, 200);
    assert.ok(statement.data.entries.some((entry) => entry.kind === 'DEPOSIT'));
    assert.ok(statement.data.entries.some((entry) => entry.kind === 'WITHDRAW_REJECTED'));
    assert.ok(statement.data.entries.some((entry) => entry.kind === 'WITHDRAW_PAID'));
    assert.equal(statement.data.balanceCents, 3000);

    assert.equal((await call(base, 'POST', '/api/auth/logout', null, token)).status, 200);
    assert.equal((await call(base, 'GET', '/api/me', null, token)).status, 401);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    await store.close();
  }
});

test('confirmacao e rejeicao concorrentes nao deixam estado ambiguo', async () => {
  const { server, store, port } = await start(0, ':memory:');
  const base = 'http://127.0.0.1:' + port;
  try {
    const reg = await call(base, 'POST', '/api/auth/register', {
      phone: '+5511900000003',
      cpf: '52998224725',
      name: 'Corrida',
      password: 'segredo1',
    });
    const token = reg.data.token;
    const dep = await call(base, 'POST', '/api/deposit', { amountCents: 1000 }, token);
    const hook = psp.buildWebhook({
      externalId: dep.data.externalId,
      orderId: dep.data.orderId,
      amountCents: 1000,
    });
    await callRaw(base, '/api/webhook/psp', hook.body, hook.signature);
    const withdraw = await call(base, 'POST', '/api/withdraw', { amountCents: 1000, pixKey: 'race@example.com' }, token);

    const [confirm, reject] = await Promise.all([
      call(base, 'POST', `/api/withdraw/${withdraw.data.withdrawId}/confirm`, null, token),
      call(base, 'POST', `/api/withdraw/${withdraw.data.withdrawId}/reject`, null, token),
    ]);
    assert.deepEqual([confirm.status, reject.status].sort(), [200, 409]);

    const statement = await call(base, 'GET', '/api/statement', null, token);
    const finalKinds = statement.data.entries.map((entry) => entry.kind);
    if (confirm.status === 200) {
      assert.equal(statement.data.balanceCents, 0);
      assert.ok(finalKinds.includes('WITHDRAW_PAID'));
      assert.ok(!finalKinds.includes('WITHDRAW_REJECTED'));
    } else {
      assert.equal(statement.data.balanceCents, 1000);
      assert.ok(finalKinds.includes('WITHDRAW_REJECTED'));
      assert.ok(!finalKinds.includes('WITHDRAW_PAID'));
    }
  } finally {
    await new Promise((resolve) => server.close(resolve));
    await store.close();
  }
});
