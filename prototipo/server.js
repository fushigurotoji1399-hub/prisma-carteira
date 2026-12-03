'use strict';
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const QRCode = require('qrcode');
const { openStore, now, futureDate, hashPassword, verifyPassword, userAccount } = require('./db');
const ledger = require('./ledger');
const psp = require('./psp');

const PUBLIC_DIR = path.join(__dirname, 'public');
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.json': 'application/json; charset=utf-8',
};
const MAX_JSON = 256 * 1024;
const APP_VERSION = '0.3.0';

function send(res, status, data) {
  if (res.writableEnded) return;
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
  });
  res.end(body);
}

function readBody(req, limit, raw = false) {
  return new Promise((resolve, reject) => {
    let body = '';
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > limit) {
        reject(Object.assign(new Error('corpo grande demais'), { status: 413 }));
        req.pause();
        return;
      }
      body += chunk;
    });
    req.on('end', () => {
      if (raw) return resolve(body);
      if (!body) return resolve({});
      try {
        resolve(JSON.parse(body));
      } catch {
        reject(Object.assign(new Error('json inválido'), { status: 400 }));
      }
    });
    req.on('error', reject);
  });
}

function digits(value) {
  return String(value || '').replace(/\D/g, '');
}

function normalizePhone(value) {
  const valueDigits = digits(value);
  if (valueDigits.length === 11) return '+55' + valueDigits;
  if ((valueDigits.length === 12 || valueDigits.length === 13) && valueDigits.startsWith('55')) {
    return '+' + valueDigits;
  }
  return null;
}

function validCpf(value) {
  const cpf = digits(value);
  if (cpf.length !== 11 || /^(\d)\1{10}$/.test(cpf)) return false;
  const calc = (size) => {
    let sum = 0;
    for (let i = 0; i < size; i += 1) sum += Number(cpf[i]) * (size + 1 - i);
    const rest = (sum * 10) % 11;
    return rest === 10 ? 0 : rest;
  };
  return calc(9) === Number(cpf[9]) && calc(10) === Number(cpf[10]);
}

function normalizeReferral(value) {
  const referral = String(value || '').trim();
  return /^[A-Za-z0-9_-]{1,80}$/.test(referral) ? referral : null;
}

function createApp(store) {
  async function auth(req) {
    const header = req.headers.authorization || '';
    const token = header.startsWith('Bearer ') ? header.slice(7) : '';
    if (!token) return null;
    return store.get('SELECT user_id FROM sessions WHERE token = ? AND expires_at > ?', [token, now()]);
  }

  async function userView(userId) {
    const user = await store.get('SELECT id, phone, cpf, name, referred_by FROM users WHERE id = ?', [userId]);
    return {
      id: Number(user.id),
      phone: user.phone,
      cpf: user.cpf,
      name: user.name,
      referredBy: user.referred_by,
      balanceCents: await ledger.userBalance(store, userId),
    };
  }

  async function withdrawForUpdate(tx, id, userId) {
    const lock = tx.driver === 'postgres' ? ' FOR UPDATE' : '';
    return tx.get(`SELECT * FROM withdraw_orders WHERE id = ? AND user_id = ?${lock}`, [id, userId]);
  }

  const routes = [];
  const route = (method, pattern, handler) => {
    const keys = [];
    const rx = new RegExp(
      '^' +
        pattern.replace(/:[A-Za-z]+/g, (match) => {
          keys.push(match.slice(1));
          return '([^/]+)';
        }) +
        '$'
    );
    routes.push({ method, rx, keys, handler });
  };

  route('POST', '/api/auth/register', async (req, res) => {
    const body = await readBody(req, MAX_JSON);
    const phone = normalizePhone(body.phone);
    const cpf = digits(body.cpf);
    const name = String(body.name || '').trim();
    const password = String(body.password || '');
    if (!phone || !name || !password) return send(res, 400, { error: 'telefone, nome e senha são obrigatórios' });
    if (name.length > 80) return send(res, 400, { error: 'nome longo demais' });
    if (!validCpf(cpf)) return send(res, 400, { error: 'CPF inválido' });
    if (password.length < 8) return send(res, 400, { error: 'senha mínima de 8 caracteres' });
    if (password.length > 128) return send(res, 400, { error: 'senha longa demais' });
    const referredBy = normalizeReferral(body.referredBy);
    if (body.referredBy && !referredBy) return send(res, 400, { error: 'indicação inválida' });
    const duplicate = await store.get('SELECT id FROM users WHERE phone = ? OR cpf = ?', [phone, cpf]);
    if (duplicate) return send(res, 409, { error: 'telefone ou CPF já cadastrado' });

    const { salt, hash } = hashPassword(password);
    let userId;
    try {
      userId = await store.insert(
        'INSERT INTO users (phone, cpf, name, password_hash, password_salt, referred_by, created_at) VALUES (?,?,?,?,?,?,?)',
        [phone, cpf, name, hash, salt, referredBy, now()]
      );
    } catch (err) {
      if (err.code === '23505' || String(err.message).includes('UNIQUE')) {
        return send(res, 409, { error: 'telefone ou CPF já cadastrado' });
      }
      throw err;
    }

    const token = crypto.randomBytes(24).toString('hex');
    await store.run('INSERT INTO sessions (token, user_id, expires_at, created_at) VALUES (?,?,?,?)', [
      token,
      userId,
      futureDate(30),
      now(),
    ]);
    send(res, 201, { token, user: await userView(userId) });
  });

  route('POST', '/api/auth/login', async (req, res) => {
    const body = await readBody(req, MAX_JSON);
    const phone = normalizePhone(body.phone);
    const user = phone ? await store.get('SELECT * FROM users WHERE phone = ?', [phone]) : null;
    if (!user || !verifyPassword(String(body.password || ''), user.password_salt, user.password_hash)) {
      return send(res, 401, { error: 'credenciais inválidas' });
    }
    const token = crypto.randomBytes(24).toString('hex');
    await store.run('INSERT INTO sessions (token, user_id, expires_at, created_at) VALUES (?,?,?,?)', [
      token,
      user.id,
      futureDate(30),
      now(),
    ]);
    send(res, 200, { token, user: await userView(user.id) });
  });

  route('POST', '/api/auth/logout', async (req, res) => {
    const header = req.headers.authorization || '';
    if (header.startsWith('Bearer ')) {
      await store.run('DELETE FROM sessions WHERE token = ?', [header.slice(7)]);
    }
    send(res, 200, { ok: true });
  });

  route('GET', '/api/me', async (req, res) => {
    const session = await auth(req);
    if (!session) return send(res, 401, { error: 'não autenticado' });
    send(res, 200, { user: await userView(session.user_id) });
  });

  route('POST', '/api/deposit', async (req, res) => {
    const session = await auth(req);
    if (!session) return send(res, 401, { error: 'não autenticado' });
    const body = await readBody(req, MAX_JSON);
    const amountCents = Number(body.amountCents);
    if (!Number.isInteger(amountCents) || amountCents < 100) return send(res, 400, { error: 'valor mínimo R$ 1,00' });
    if (amountCents > 5000000) return send(res, 400, { error: 'valor máximo R$ 50.000,00' });
    const id = 'po_' + crypto.randomBytes(8).toString('hex');
    const charge = await psp.createCharge({ amountCents, orderId: id });
    const qrDataUrl = await QRCode.toDataURL(charge.brCode, {
      width: 280,
      margin: 1,
      color: { dark: '#19121d', light: '#ffffff' },
    });
    await store.run(
      'INSERT INTO pay_orders (id, user_id, amount_cents, status, psp_external_id, br_code, expires_at, created_at) VALUES (?,?,?,?,?,?,?,?)',
      [id, session.user_id, amountCents, 'AWAITING_PAYMENT', charge.externalId, charge.brCode, charge.expiresAt, now()]
    );
    send(res, 201, {
      orderId: id,
      externalId: charge.externalId,
      brCode: charge.brCode,
      amountCents,
      expiresAt: charge.expiresAt,
      status: 'AWAITING_PAYMENT',
      qrDataUrl,
    });
  });

  route('GET', '/api/orders/:id', async (req, res, params) => {
    const session = await auth(req);
    if (!session) return send(res, 401, { error: 'não autenticado' });
    const order = await store.get('SELECT * FROM pay_orders WHERE id = ? AND user_id = ?', [params.id, session.user_id]);
    if (!order) return send(res, 404, { error: 'pedido não encontrado' });
    send(res, 200, {
      order: {
        id: order.id,
        amountCents: Number(order.amount_cents),
        status: order.status,
        brCode: order.br_code,
        expiresAt: order.expires_at,
      },
    });
  });

  async function handleWebhook(body) {
    if (!body.at) return { status: 400, body: { error: 'timestamp obrigatório' } };
    const receivedAt = Date.parse(body.at);
    if (!Number.isFinite(receivedAt) || Math.abs(Date.now() - receivedAt) > 10 * 60 * 1000) {
      return { status: 409, body: { error: 'webhook expirado' } };
    }
    const order = await store.get('SELECT * FROM pay_orders WHERE id = ?', [String(body.orderId || '')]);
    if (!order) return { status: 404, body: { error: 'pedido não encontrado' } };
    if (!body.externalId || body.externalId !== order.psp_external_id) {
      return { status: 422, body: { error: 'cobrança divergente' } };
    }
    if (Number(body.amountCents) !== Number(order.amount_cents)) return { status: 422, body: { error: 'valor divergente' } };
    if (body.status !== 'PAID') return { status: 200, body: { ok: true, ignored: true } };
    if (order.status === 'PAID' || order.status === 'SETTLED') return { status: 200, body: { ok: true, duplicate: true } };

    await store.tx(async (tx) => {
      await ledger.creditDeposit(tx, {
        userId: order.user_id,
        amountCents: Number(order.amount_cents),
        orderId: order.id,
      });
      await tx.run("UPDATE pay_orders SET status='PAID', paid_at=? WHERE id=? AND status='AWAITING_PAYMENT'", [
        now(),
        order.id,
      ]);
    });
    return { status: 200, body: { ok: true, duplicate: false } };
  }

  route('POST', '/api/webhook/psp', async (req, res) => {
    const raw = await readBody(req, MAX_JSON, true);
    if (!psp.verify(raw, req.headers['x-signature'])) return send(res, 401, { error: 'assinatura inválida' });
    let body;
    try {
      body = JSON.parse(raw);
    } catch {
      return send(res, 400, { error: 'json inválido' });
    }
    const output = await handleWebhook(body);
    send(res, output.status, output.body);
  });

  route('POST', '/api/dev/simulate-payment', async (req, res) => {
    if (process.env.ALLOW_DEV_SIMULATION === 'false') return send(res, 404, { error: 'simulação desligada' });
    const body = await readBody(req, MAX_JSON);
    const order = await store.get('SELECT * FROM pay_orders WHERE id = ?', [String(body.orderId || '')]);
    if (!order) return send(res, 404, { error: 'pedido não encontrado' });
    const webhook = psp.buildWebhook({
      externalId: order.psp_external_id,
      orderId: order.id,
      amountCents: Number(order.amount_cents),
      status: 'PAID',
    });
    if (!psp.verify(webhook.body, webhook.signature)) return send(res, 500, { error: 'falha ao assinar' });
    const output = await handleWebhook(JSON.parse(webhook.body));
    send(res, output.status, output.body);
  });

  route('POST', '/api/withdraw', async (req, res) => {
    const session = await auth(req);
    if (!session) return send(res, 401, { error: 'não autenticado' });
    const body = await readBody(req, MAX_JSON);
    const pixKey = String(body.pixKey || '').trim();
    const amountCents = Number(body.amountCents);
    if (!pixKey) return send(res, 400, { error: 'chave PIX obrigatória' });
    if (pixKey.length > 140) return send(res, 400, { error: 'chave PIX longa demais' });
    if (!Number.isInteger(amountCents) || amountCents < 100) return send(res, 400, { error: 'valor mínimo R$ 1,00' });
    if (amountCents > 5000000) return send(res, 400, { error: 'valor máximo R$ 50.000,00' });

    const id = 'wo_' + crypto.randomBytes(8).toString('hex');
    const balance = await store.tx(async (tx) => {
      const account = await userAccount(tx, session.user_id);
      if (tx.driver === 'postgres') await tx.get('SELECT id FROM accounts WHERE id = ? FOR UPDATE', [account]);
      const free = await ledger.userBalance(tx, session.user_id);
      if (free < amountCents) {
        const err = new Error('saldo insuficiente');
        err.status = 422;
        throw err;
      }
      await tx.run(
        'INSERT INTO withdraw_orders (id, user_id, amount_cents, pix_key, status, created_at) VALUES (?,?,?,?,?,?)',
        [id, session.user_id, amountCents, pixKey, 'UNDER_REVIEW', now()]
      );
      await ledger.holdWithdraw(tx, { userId: session.user_id, amountCents, withdrawId: id });
      return ledger.userBalance(tx, session.user_id);
    });

    send(res, 201, { withdrawId: id, amountCents, status: 'UNDER_REVIEW', balanceCents: balance });
  });

  route('POST', '/api/withdraw/:id/confirm', async (req, res, params) => {
    const session = await auth(req);
    if (!session) return send(res, 401, { error: 'não autenticado' });
    const outcome = await store.tx(async (tx) => {
      const withdraw = await withdrawForUpdate(tx, params.id, session.user_id);
      if (!withdraw) return { status: 404, body: { error: 'saque não encontrado' } };
      if (withdraw.status === 'PAID') {
        return { status: 200, body: { withdrawId: withdraw.id, status: 'PAID', duplicate: true } };
      }
      if (withdraw.status !== 'UNDER_REVIEW') {
        return { status: 409, body: { error: 'estado inválido: ' + withdraw.status } };
      }
      await ledger.settleWithdraw(tx, { amountCents: Number(withdraw.amount_cents), withdrawId: withdraw.id });
      await tx.run("UPDATE withdraw_orders SET status='PAID', paid_at=? WHERE id=?", [now(), withdraw.id]);
      return { status: 200, body: { withdrawId: withdraw.id, status: 'PAID' } };
    });
    send(res, outcome.status, outcome.body);
  });

  route('POST', '/api/withdraw/:id/reject', async (req, res, params) => {
    const session = await auth(req);
    if (!session) return send(res, 401, { error: 'não autenticado' });
    const outcome = await store.tx(async (tx) => {
      const withdraw = await withdrawForUpdate(tx, params.id, session.user_id);
      if (!withdraw) return { status: 404, body: { error: 'saque não encontrado' } };
      if (withdraw.status === 'REJECTED') {
        return {
          status: 200,
          body: {
            withdrawId: withdraw.id,
            status: 'REJECTED',
            duplicate: true,
            balanceCents: await ledger.userBalance(tx, session.user_id),
          },
        };
      }
      if (withdraw.status !== 'UNDER_REVIEW') {
        return { status: 409, body: { error: 'estado inválido: ' + withdraw.status } };
      }
      await ledger.releaseWithdraw(tx, {
        userId: session.user_id,
        amountCents: Number(withdraw.amount_cents),
        withdrawId: withdraw.id,
      });
      await tx.run("UPDATE withdraw_orders SET status='REJECTED' WHERE id=?", [withdraw.id]);
      return {
        status: 200,
        body: {
          withdrawId: withdraw.id,
          status: 'REJECTED',
          balanceCents: await ledger.userBalance(tx, session.user_id),
        },
      };
    });
    send(res, outcome.status, outcome.body);
  });

  route('GET', '/api/statement', async (req, res) => {
    const session = await auth(req);
    if (!session) return send(res, 401, { error: 'não autenticado' });
    const rows = await store.all(
      `SELECT kind, ref, created_at, direction, amount_cents FROM (
         SELECT t.kind, t.ref, t.created_at, e.direction, e.amount_cents
         FROM transactions t
         JOIN entries e ON e.txn_id = t.id
         JOIN accounts a ON a.id = e.account_id
         WHERE a.user_id = ?
           AND (
             t.kind <> 'WITHDRAW_HOLD'
             OR NOT EXISTS (
               SELECT 1 FROM withdraw_orders w2 WHERE w2.id = t.ref AND w2.status = 'PAID'
             )
           )
         UNION ALL
         SELECT t.kind, t.ref, t.created_at, 'D' AS direction, w.amount_cents
         FROM transactions t
         JOIN withdraw_orders w ON w.id = t.ref
         WHERE t.kind = 'WITHDRAW_PAID' AND w.user_id = ?
       ) statement ORDER BY created_at DESC`,
      [session.user_id, session.user_id]
    );
    send(res, 200, { entries: rows, balanceCents: await ledger.userBalance(store, session.user_id) });
  });

  route('GET', '/api/health', async (req, res) => {
    await store.get('SELECT 1 AS ok');
    send(res, 200, { ok: true, driver: store.driver, version: APP_VERSION, now: now() });
  });

  function serveStatic(req, res, pathname) {
    let rel = pathname === '/' ? '/index.html' : pathname;
    try {
      rel = decodeURIComponent(rel);
    } catch {
      return false;
    }
    const file = path.join(PUBLIC_DIR, path.normalize(rel).replace(/^([/\\])+/, ''));
    if (!file.startsWith(PUBLIC_DIR)) return false;
    if (!fs.existsSync(file) || !fs.statSync(file).isFile()) return false;
    res.writeHead(200, {
      'content-type': MIME[path.extname(file)] || 'application/octet-stream',
      'cache-control': file.endsWith('.html') ? 'no-cache' : 'public, max-age=300',
      'x-content-type-options': 'nosniff',
    });
    if (req.method === 'HEAD') return res.end();
    fs.createReadStream(file).pipe(res);
    return true;
  }

  return async (req, res) => {
    try {
      const url = new URL(req.url, 'http://localhost');
      const pathname = url.pathname;
      for (const candidate of routes) {
        if (candidate.method !== req.method) continue;
        const match = candidate.rx.exec(pathname);
        if (!match) continue;
        const params = {};
        candidate.keys.forEach((key, index) => (params[key] = decodeURIComponent(match[index + 1])));
        await candidate.handler(req, res, params);
        return;
      }
      if ((req.method === 'GET' || req.method === 'HEAD') && serveStatic(req, res, pathname)) return;
      send(res, 404, { error: 'não encontrado' });
    } catch (err) {
      if (res.headersSent) return res.end();
      send(res, err.status || 500, { error: err.status ? err.message : 'erro interno' });
      if (!err.status) console.error('[server]', err);
    }
  };
}

async function start(port = Number(process.env.PORT) || 3000, dbFile, options = {}) {
  const store = await openStore({ filename: dbFile, ...options });
  const app = createApp(store);
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(port, resolve));
  return { server, store, port: server.address().port };
}

let defaultAppPromise;

async function getDefaultApp() {
  if (!defaultAppPromise) {
    defaultAppPromise = openStore()
      .then((store) => createApp(store))
      .catch((err) => {
        defaultAppPromise = undefined;
        throw err;
      });
  }
  return defaultAppPromise;
}

async function handler(req, res) {
  const app = await getDefaultApp();
  return app(req, res);
}

if (require.main === module) {
  start().then(({ port, store }) => {
    console.log(`PRISMA em http://localhost:${port} (${store.driver})`);
  });
}

module.exports = handler;
module.exports.default = handler;
module.exports.start = start;
module.exports.createApp = createApp;
module.exports.handler = handler;
module.exports.getDefaultApp = getDefaultApp;
