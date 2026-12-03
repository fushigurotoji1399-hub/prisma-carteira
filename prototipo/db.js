'use strict';
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const ACCOUNTS = {
  PSP: 'ASSET:PSP_CLEARING',
  HOLD: 'LIABILITY:WITHDRAW_HOLD',
  HOUSE: 'EQUITY:HOUSE',
};

const SQLITE_SCHEMA = `
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  phone TEXT NOT NULL UNIQUE,
  cpf TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  password_salt TEXT NOT NULL,
  referred_by TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS sessions (
  token TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id),
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS accounts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT NOT NULL UNIQUE,
  type TEXT NOT NULL CHECK (type IN ('ASSET','LIABILITY','EQUITY','EXPENSE')),
  user_id INTEGER REFERENCES users(id)
);

CREATE TABLE IF NOT EXISTS transactions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  idempotency_key TEXT NOT NULL UNIQUE,
  kind TEXT NOT NULL,
  ref TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS entries (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  txn_id INTEGER NOT NULL REFERENCES transactions(id),
  account_id INTEGER NOT NULL REFERENCES accounts(id),
  direction TEXT NOT NULL CHECK (direction IN ('D','C')),
  amount_cents INTEGER NOT NULL CHECK (amount_cents > 0)
);

CREATE TABLE IF NOT EXISTS pay_orders (
  id TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id),
  amount_cents INTEGER NOT NULL CHECK (amount_cents > 0),
  status TEXT NOT NULL,
  psp_external_id TEXT,
  br_code TEXT,
  expires_at TEXT,
  created_at TEXT NOT NULL,
  paid_at TEXT
);

CREATE TABLE IF NOT EXISTS withdraw_orders (
  id TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id),
  amount_cents INTEGER NOT NULL CHECK (amount_cents > 0),
  pix_key TEXT NOT NULL,
  status TEXT NOT NULL,
  created_at TEXT NOT NULL,
  paid_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_entries_account ON entries(account_id);
CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);
CREATE INDEX IF NOT EXISTS idx_pay_orders_user ON pay_orders(user_id);
`;

const PG_SCHEMA = `
CREATE TABLE IF NOT EXISTS users (
  id BIGSERIAL PRIMARY KEY,
  phone TEXT NOT NULL UNIQUE,
  cpf TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  password_salt TEXT NOT NULL,
  referred_by TEXT,
  created_at TIMESTAMPTZ NOT NULL
);

CREATE TABLE IF NOT EXISTS sessions (
  token TEXT PRIMARY KEY,
  user_id BIGINT NOT NULL REFERENCES users(id),
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL
);

CREATE TABLE IF NOT EXISTS accounts (
  id BIGSERIAL PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  type TEXT NOT NULL CHECK (type IN ('ASSET','LIABILITY','EQUITY','EXPENSE')),
  user_id BIGINT REFERENCES users(id)
);

CREATE TABLE IF NOT EXISTS transactions (
  id BIGSERIAL PRIMARY KEY,
  idempotency_key TEXT NOT NULL UNIQUE,
  kind TEXT NOT NULL,
  ref TEXT,
  created_at TIMESTAMPTZ NOT NULL
);

CREATE TABLE IF NOT EXISTS entries (
  id BIGSERIAL PRIMARY KEY,
  txn_id BIGINT NOT NULL REFERENCES transactions(id),
  account_id BIGINT NOT NULL REFERENCES accounts(id),
  direction TEXT NOT NULL CHECK (direction IN ('D','C')),
  amount_cents BIGINT NOT NULL CHECK (amount_cents > 0)
);

CREATE TABLE IF NOT EXISTS pay_orders (
  id TEXT PRIMARY KEY,
  user_id BIGINT NOT NULL REFERENCES users(id),
  amount_cents BIGINT NOT NULL CHECK (amount_cents > 0),
  status TEXT NOT NULL,
  psp_external_id TEXT,
  br_code TEXT,
  expires_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL,
  paid_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS withdraw_orders (
  id TEXT PRIMARY KEY,
  user_id BIGINT NOT NULL REFERENCES users(id),
  amount_cents BIGINT NOT NULL CHECK (amount_cents > 0),
  pix_key TEXT NOT NULL,
  status TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL,
  paid_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_entries_account ON entries(account_id);
CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);
CREATE INDEX IF NOT EXISTS idx_pay_orders_user ON pay_orders(user_id);
`;

function now() {
  return new Date().toISOString();
}

function futureDate(days) {
  return new Date(Date.now() + days * 24 * 60 * 60 * 1000).toISOString();
}

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return { salt, hash };
}

function verifyPassword(password, salt, hash) {
  const candidate = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(hash, 'hex');
  return candidate.length === expected.length && crypto.timingSafeEqual(candidate, expected);
}

function sqliteStore(db) {
  let depth = 0;

  const store = {
    driver: 'sqlite',
    async exec(sql) {
      db.exec(sql);
    },
    async get(sql, params = []) {
      return db.prepare(sql).get(...params) || null;
    },
    async all(sql, params = []) {
      return db.prepare(sql).all(...params);
    },
    async run(sql, params = []) {
      const info = db.prepare(sql).run(...params);
      return { changes: Number(info.changes), lastInsertRowid: Number(info.lastInsertRowid) };
    },
    async insert(sql, params = []) {
      const info = db.prepare(sql).run(...params);
      return Number(info.lastInsertRowid);
    },
    async tx(fn) {
      const nested = depth > 0;
      const savepoint = `sp_${depth}`;
      db.exec(nested ? `SAVEPOINT ${savepoint}` : 'BEGIN IMMEDIATE');
      depth += 1;
      try {
        const result = await fn(store);
        depth -= 1;
        db.exec(nested ? `RELEASE ${savepoint}` : 'COMMIT');
        return result;
      } catch (err) {
        depth -= 1;
        db.exec(nested ? `ROLLBACK TO ${savepoint}; RELEASE ${savepoint}` : 'ROLLBACK');
        throw err;
      }
    },
    async close() {
      db.close();
    },
  };

  return store;
}

function toPgSql(sql) {
  let out = '';
  let index = 0;
  let quote = '';
  for (let i = 0; i < sql.length; i += 1) {
    const ch = sql[i];
    if (quote) {
      out += ch;
      if (ch === quote && sql[i + 1] === quote) {
        out += sql[i + 1];
        i += 1;
      } else if (ch === quote) {
        quote = '';
      }
      continue;
    }
    if (ch === "'" || ch === '"') {
      quote = ch;
      out += ch;
      continue;
    }
    if (ch === '?') {
      index += 1;
      out += `$${index}`;
      continue;
    }
    out += ch;
  }
  return out;
}

function pgStore(pool) {
  const makeClientStore = (client) => {
    let depth = 0;
    const store = {
      driver: 'postgres',
      async exec(sql) {
        await client.query(sql);
      },
      async get(sql, params = []) {
        const result = await client.query(toPgSql(sql), params);
        return result.rows[0] || null;
      },
      async all(sql, params = []) {
        const result = await client.query(toPgSql(sql), params);
        return result.rows;
      },
      async run(sql, params = []) {
        const result = await client.query(toPgSql(sql), params);
        return {
          changes: result.rowCount,
          lastInsertRowid: result.rows[0] && result.rows[0].id ? Number(result.rows[0].id) : undefined,
        };
      },
      async insert(sql, params = []) {
        const withReturning = /returning\s+/i.test(sql) ? sql : `${sql} RETURNING id`;
        const result = await client.query(toPgSql(withReturning), params);
        return Number(result.rows[0].id);
      },
      async tx(fn) {
        const nested = depth > 0;
        const savepoint = `sp_${depth}`;
        await client.query(nested ? `SAVEPOINT ${savepoint}` : 'BEGIN');
        depth += 1;
        try {
          const result = await fn(store);
          depth -= 1;
          await client.query(nested ? `RELEASE SAVEPOINT ${savepoint}` : 'COMMIT');
          return result;
        } catch (err) {
          depth -= 1;
          await client.query(nested ? `ROLLBACK TO SAVEPOINT ${savepoint}` : 'ROLLBACK');
          throw err;
        }
      },
    };
    return store;
  };

  const poolStore = {
    driver: 'postgres',
    async exec(sql) {
      await pool.query(sql);
    },
    async get(sql, params = []) {
      const result = await pool.query(toPgSql(sql), params);
      return result.rows[0] || null;
    },
    async all(sql, params = []) {
      const result = await pool.query(toPgSql(sql), params);
      return result.rows;
    },
    async run(sql, params = []) {
      const result = await pool.query(toPgSql(sql), params);
      return {
        changes: result.rowCount,
        lastInsertRowid: result.rows[0] && result.rows[0].id ? Number(result.rows[0].id) : undefined,
      };
    },
    async insert(sql, params = []) {
      const withReturning = /returning\s+/i.test(sql) ? sql : `${sql} RETURNING id`;
      const result = await pool.query(toPgSql(withReturning), params);
      return Number(result.rows[0].id);
    },
    async tx(fn) {
      const client = await pool.connect();
      try {
        return await makeClientStore(client).tx(fn);
      } finally {
        client.release();
      }
    },
    async close() {
      await pool.end();
    },
  };

  return poolStore;
}

async function seedAccounts(store) {
  for (const code of Object.values(ACCOUNTS)) {
    const type = code.split(':')[0];
    if (store.driver === 'postgres') {
      await store.run('INSERT INTO accounts (code, type) VALUES (?, ?) ON CONFLICT (code) DO NOTHING', [code, type]);
    } else {
      await store.run('INSERT OR IGNORE INTO accounts (code, type) VALUES (?, ?)', [code, type]);
    }
  }
}

async function openSqlite(filename = ':memory:') {
  const { DatabaseSync } = require('node:sqlite');
  if (filename !== ':memory:') fs.mkdirSync(path.dirname(path.resolve(filename)), { recursive: true });
  const db = new DatabaseSync(filename);
  const store = sqliteStore(db);
  await store.exec(SQLITE_SCHEMA);
  await seedAccounts(store);
  return store;
}

async function openPostgres(connectionString) {
  const { Pool } = require('pg');
  const local = /localhost|127\.0\.0\.1/.test(connectionString);
  const pool = new Pool({
    connectionString,
    max: Number(process.env.PG_POOL_MAX) || 1,
    ssl: local ? false : { rejectUnauthorized: false },
  });
  const store = pgStore(pool);
  await store.exec(PG_SCHEMA);
  await seedAccounts(store);
  return store;
}

async function openStore(options = {}) {
  const connectionString = options.connectionString || process.env.DATABASE_URL;
  const useSqlite = options.driver === 'sqlite' || process.env.DB_DRIVER === 'sqlite' || !connectionString;
  if (!useSqlite && !/^postgres(ql)?:\/\//i.test(connectionString)) {
    throw new Error('DATABASE_URL deve usar postgres:// ou postgresql://');
  }
  if (!useSqlite && process.env.VERCEL && process.env.NODE_ENV === 'production') {
    process.env.DATABASE_DRIVER = 'postgres';
  }
  if (useSqlite && process.env.VERCEL && process.env.ALLOW_EPHEMERAL_DB !== 'true') {
    throw new Error('DATABASE_URL ausente na Vercel; SQLite em /tmp seria efemero');
  }
  if (!useSqlite) return openPostgres(connectionString);
  const filename =
    options.filename ||
    process.env.DB_PATH ||
    (process.env.VERCEL ? '/tmp/prisma.db' : path.join(process.cwd(), '.data', 'prisma.db'));
  return openSqlite(filename);
}

async function userAccount(store, userId) {
  const code = `LIABILITY:USER:${userId}`;
  let row = await store.get('SELECT id FROM accounts WHERE code = ?', [code]);
  if (!row) {
    const id = await store.insert("INSERT INTO accounts (code, type, user_id) VALUES (?, 'LIABILITY', ?)", [code, userId]);
    row = { id };
  }
  return Number(row.id);
}

async function accountId(store, code) {
  const row = await store.get('SELECT id FROM accounts WHERE code = ?', [code]);
  if (!row) throw new Error('conta inexistente: ' + code);
  return Number(row.id);
}

module.exports = {
  openStore,
  now,
  futureDate,
  ACCOUNTS,
  userAccount,
  accountId,
  hashPassword,
  verifyPassword,
};
