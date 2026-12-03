'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { openStore, now, hashPassword } = require('../db');
const ledger = require('../ledger');

const connectionString = process.env.TEST_POSTGRES_URL || process.env.DATABASE_URL;

test('PostgreSQL executa deposito, hold, rejeicao e transacao aninhada', { skip: !connectionString }, async () => {
  const store = await openStore({ connectionString });
  const suffix = crypto.randomBytes(6).toString('hex');
  const digits = suffix.replace(/\D/g, '').padEnd(11, '0').slice(0, 11);
  const { salt, hash } = hashPassword('segredo1');
  try {
    const initialHold = await ledger.balance(store, 'LIABILITY:WITHDRAW_HOLD');
    const userId = await store.insert(
      'INSERT INTO users (phone, cpf, name, password_hash, password_salt, created_at) VALUES (?,?,?,?,?,?)',
      [`+55119${suffix.slice(0, 8)}`, digits, 'Postgres', hash, salt, now()]
    );

    await store.tx(async (tx) => {
      await ledger.creditDeposit(tx, { userId, amountCents: 7300, orderId: `po_pg_${suffix}` });
      await ledger.holdWithdraw(tx, { userId, amountCents: 2300, withdrawId: `wo_pg_${suffix}` });
    });

    assert.equal(await ledger.userBalance(store, userId), 5000);
    assert.equal(await ledger.balance(store, 'LIABILITY:WITHDRAW_HOLD'), initialHold + 2300);
    await ledger.releaseWithdraw(store, { userId, amountCents: 2300, withdrawId: `wo_pg_${suffix}` });
    assert.equal(await ledger.userBalance(store, userId), 7300);
    assert.equal(await ledger.balance(store, 'LIABILITY:WITHDRAW_HOLD'), initialHold);
    const sum = await store.get(
      "SELECT COALESCE(SUM(CASE WHEN direction='D' THEN amount_cents ELSE -amount_cents END),0) AS s FROM entries"
    );
    assert.equal(Number(sum.s), 0);
  } finally {
    await store.close();
  }
});
