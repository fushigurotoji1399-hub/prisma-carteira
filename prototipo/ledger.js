'use strict';
const { now, userAccount, accountId, ACCOUNTS } = require('./db');

function isUnique(err) {
  return err && (err.code === '23505' || String(err.message).includes('UNIQUE'));
}

async function post(store, { idempotencyKey, kind, ref, entries }) {
  const debits = entries.filter((e) => e.direction === 'D').reduce((sum, e) => sum + e.amountCents, 0);
  const credits = entries.filter((e) => e.direction === 'C').reduce((sum, e) => sum + e.amountCents, 0);
  if (debits !== credits || debits === 0) throw new Error('lançamento desbalanceado');
  for (const entry of entries) {
    if (!Number.isInteger(entry.amountCents) || entry.amountCents <= 0) throw new Error('valor inválido');
  }

  try {
    return await store.tx(async (tx) => {
      const existing = await tx.get('SELECT id FROM transactions WHERE idempotency_key = ?', [idempotencyKey]);
      if (existing) return { duplicate: true, txnId: Number(existing.id) };

      const txnId = await tx.insert('INSERT INTO transactions (idempotency_key, kind, ref, created_at) VALUES (?, ?, ?, ?)', [
        idempotencyKey,
        kind,
        ref ?? null,
        now(),
      ]);
      for (const entry of entries) {
        await tx.run('INSERT INTO entries (txn_id, account_id, direction, amount_cents) VALUES (?, ?, ?, ?)', [
          txnId,
          entry.accountId,
          entry.direction,
          entry.amountCents,
        ]);
      }
      return { duplicate: false, txnId };
    });
  } catch (err) {
    if (!isUnique(err)) throw err;
    const row = await store.get('SELECT id FROM transactions WHERE idempotency_key = ?', [idempotencyKey]);
    return { duplicate: true, txnId: row ? Number(row.id) : null };
  }
}

async function balance(store, code) {
  const account = await store.get('SELECT id, type FROM accounts WHERE code = ?', [code]);
  if (!account) return 0;
  const row = await store.get(
    `SELECT
       COALESCE(SUM(CASE WHEN direction='D' THEN amount_cents ELSE 0 END),0) AS d,
       COALESCE(SUM(CASE WHEN direction='C' THEN amount_cents ELSE 0 END),0) AS c
     FROM entries WHERE account_id = ?`,
    [account.id]
  );
  return account.type === 'ASSET' ? Number(row.d) - Number(row.c) : Number(row.c) - Number(row.d);
}

async function userBalance(store, userId) {
  return balance(store, `LIABILITY:USER:${userId}`);
}

async function creditDeposit(store, { userId, amountCents, orderId }) {
  return post(store, {
    idempotencyKey: `psp:${orderId}`,
    kind: 'DEPOSIT',
    ref: orderId,
    entries: [
      { accountId: await accountId(store, ACCOUNTS.PSP), direction: 'D', amountCents },
      { accountId: await userAccount(store, userId), direction: 'C', amountCents },
    ],
  });
}

async function holdWithdraw(store, { userId, amountCents, withdrawId }) {
  return post(store, {
    idempotencyKey: `withdraw:${withdrawId}`,
    kind: 'WITHDRAW_HOLD',
    ref: withdrawId,
    entries: [
      { accountId: await userAccount(store, userId), direction: 'D', amountCents },
      { accountId: await accountId(store, ACCOUNTS.HOLD), direction: 'C', amountCents },
    ],
  });
}

async function settleWithdraw(store, { amountCents, withdrawId }) {
  return post(store, {
    idempotencyKey: `withdraw-settle:${withdrawId}`,
    kind: 'WITHDRAW_PAID',
    ref: withdrawId,
    entries: [
      { accountId: await accountId(store, ACCOUNTS.HOLD), direction: 'D', amountCents },
      { accountId: await accountId(store, ACCOUNTS.PSP), direction: 'C', amountCents },
    ],
  });
}

async function releaseWithdraw(store, { userId, amountCents, withdrawId }) {
  return post(store, {
    idempotencyKey: `withdraw-reject:${withdrawId}`,
    kind: 'WITHDRAW_REJECTED',
    ref: withdrawId,
    entries: [
      { accountId: await accountId(store, ACCOUNTS.HOLD), direction: 'D', amountCents },
      { accountId: await userAccount(store, userId), direction: 'C', amountCents },
    ],
  });
}

module.exports = { post, balance, userBalance, creditDeposit, holdWithdraw, settleWithdraw, releaseWithdraw };
