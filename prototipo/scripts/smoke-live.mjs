import crypto from 'node:crypto';

const base = (process.argv[2] || process.env.BASE_URL || 'http://127.0.0.1:3000').replace(/\/$/, '');

function randomDigits(size) {
  let output = '';
  for (let i = 0; i < size; i += 1) output += crypto.randomInt(0, 10);
  return output;
}

function validCpf() {
  const baseCpf = randomDigits(9).split('').map(Number);
  const calc = (items) => {
    const factor = items.length + 1;
    const sum = items.reduce((total, item, index) => total + item * (factor - index), 0);
    const rest = (sum * 10) % 11;
    return rest === 10 ? 0 : rest;
  };
  baseCpf.push(calc(baseCpf));
  baseCpf.push(calc(baseCpf));
  return baseCpf.join('');
}

async function request(method, path, body, token) {
  const headers = { 'content-type': 'application/json' };
  if (token) headers.authorization = `Bearer ${token}`;
  const response = await fetch(base + path, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(`${method} ${path}: ${response.status} ${JSON.stringify(data)}`);
  return data;
}

async function waitForServer() {
  const deadline = Date.now() + 60_000;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(base + '/api/health');
      if (response.ok) return response.json();
    } catch {
      // Aguarda a funcao ou o servidor iniciar.
    }
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  throw new Error(`servidor nao respondeu em ${base}/api/health`);
}

const health = await waitForServer();
const phone = `+55119${randomDigits(8)}`;
const registration = await request('POST', '/api/auth/register', {
  phone,
  cpf: validCpf(),
  name: 'Smoke Vivo',
  password: 'segredo-seguro',
  referredBy: 'smoke',
});
const token = registration.token;
if (registration.user.referredBy !== 'smoke') throw new Error('atribuicao de agencia ausente');

try {
  const deposit = await request('POST', '/api/deposit', { amountCents: 1234 }, token);
  if (!deposit.qrDataUrl?.startsWith('data:image/png;base64,')) throw new Error('QR Code ausente');

  await request('POST', '/api/dev/simulate-payment', { orderId: deposit.orderId }, token);
  const duplicate = await request('POST', '/api/dev/simulate-payment', { orderId: deposit.orderId }, token);
  if (!duplicate.duplicate) throw new Error('webhook duplicado nao foi idempotente');

  const afterDeposit = await request('GET', '/api/me', undefined, token);
  if (afterDeposit.user.balanceCents !== 1234) throw new Error('saldo incorreto apos deposito');

  const rejectedWithdrawal = await request(
    'POST',
    '/api/withdraw',
    { amountCents: 234, pixKey: 'smoke@example.com' },
    token
  );
  if (rejectedWithdrawal.balanceCents !== 1000) throw new Error('hold de saque nao reduziu o saldo livre');

  const rejected = await request('POST', `/api/withdraw/${rejectedWithdrawal.withdrawId}/reject`, undefined, token);
  if (rejected.balanceCents !== 1234) throw new Error('rejeicao nao devolveu o hold');

  const withdrawal = await request(
    'POST',
    '/api/withdraw',
    { amountCents: 234, pixKey: 'smoke@example.com' },
    token
  );

  await request('POST', `/api/withdraw/${withdrawal.withdrawId}/confirm`, undefined, token);
  const statement = await request('GET', '/api/statement', undefined, token);
  if (statement.balanceCents !== 1000) throw new Error('saldo final incorreto');
  if (!statement.entries.some((entry) => entry.kind === 'DEPOSIT')) throw new Error('extrato sem deposito');
  if (!statement.entries.some((entry) => entry.kind === 'WITHDRAW_REJECTED')) throw new Error('extrato sem rejeicao');

  console.log(
    JSON.stringify({
      ok: true,
      base,
      driver: health.driver,
      version: health.version,
      depositId: deposit.orderId,
      rejectedWithdrawId: rejectedWithdrawal.withdrawId,
      withdrawId: withdrawal.withdrawId,
      finalBalanceCents: statement.balanceCents,
    })
  );
} finally {
  await request('POST', '/api/auth/logout', undefined, token).catch(() => {});
}
