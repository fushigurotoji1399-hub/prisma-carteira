'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { openStore, now, hashPassword, accountId, userAccount } = require('../db');
const ledger = require('../ledger');

async function setup() {
  const store = await openStore({ driver: 'sqlite', filename: ':memory:' });
  const { salt, hash } = hashPassword('segredo1');
  const userId = await store.insert(
    'INSERT INTO users (phone, cpf, name, password_hash, password_salt, created_at) VALUES (?,?,?,?,?,?)',
    ['+5511900000001', '11111111111', 'Ana', hash, salt, now()]
  );
  return { store, userId };
}

test('deposito credita saldo uma unica vez e mantem o ledger balanceado', async () => {
  const { store, userId } = await setup();
  try {
    await ledger.creditDeposit(store, { userId, amountCents: 5000, orderId: 'po_x' });
    assert.equal(await ledger.userBalance(store, userId), 5000);
    const sum = await store.get(
      "SELECT COALESCE(SUM(CASE WHEN direction='D' THEN amount_cents ELSE -amount_cents END),0) AS s FROM entries"
    );
    assert.equal(Number(sum.s), 0);
  } finally {
    await store.close();
  }
});

test('webhook duplicado nao duplica saldo', async () => {
  const { store, userId } = await setup();
  try {
    const first = await ledger.creditDeposit(store, { userId, amountCents: 4200, orderId: 'po_dup' });
    const second = await ledger.creditDeposit(store, { userId, amountCents: 4200, orderId: 'po_dup' });
    assert.equal(first.duplicate, false);
    assert.equal(second.duplicate, true);
    assert.equal(await ledger.userBalance(store, userId), 4200);
  } finally {
    await store.close();
  }
});

test('lancamento desbalanceado e rejeitado', async () => {
  const { store, userId } = await setup();
  try {
    await assert.rejects(
      ledger.post(store, {
        idempotencyKey: 'bad',
        kind: 'X',
        entries: [
          { accountId: await accountId(store, 'ASSET:PSP_CLEARING'), direction: 'D', amountCents: 100 },
          { accountId: await userAccount(store, userId), direction: 'C', amountCents: 90 },
        ],
      }),
      /desbalanceado/
    );
  } finally {
    await store.close();
  }
});

test('saque reduz saldo livre e pagamento liquida o hold', async () => {
  const { store, userId } = await setup();
  try {
    await ledger.creditDeposit(store, { userId, amountCents: 10000, orderId: 'po_w' });
    await ledger.holdWithdraw(store, { userId, amountCents: 6000, withdrawId: 'wo_w' });
    assert.equal(await ledger.userBalance(store, userId), 4000);
    assert.equal(await ledger.balance(store, 'LIABILITY:WITHDRAW_HOLD'), 6000);
    await ledger.settleWithdraw(store, { amountCents: 6000, withdrawId: 'wo_w' });
    assert.equal(await ledger.balance(store, 'LIABILITY:WITHDRAW_HOLD'), 0);
  } finally {
    await store.close();
  }
});

test('rejeicao de saque devolve o hold e mantem o ledger balanceado', async () => {
  const { store, userId } = await setup();
  try {
    await ledger.creditDeposit(store, { userId, amountCents: 10000, orderId: 'po_r' });
    await ledger.holdWithdraw(store, { userId, amountCents: 6000, withdrawId: 'wo_r' });
    await ledger.releaseWithdraw(store, { userId, amountCents: 6000, withdrawId: 'wo_r' });
    assert.equal(await ledger.userBalance(store, userId), 10000);
    assert.equal(await ledger.balance(store, 'LIABILITY:WITHDRAW_HOLD'), 0);
    const sum = await store.get(
      "SELECT COALESCE(SUM(CASE WHEN direction='D' THEN amount_cents ELSE -amount_cents END),0) AS s FROM entries"
    );
    assert.equal(Number(sum.s), 0);
  } finally {
    await store.close();
  }
});
