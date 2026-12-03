import crypto from 'node:crypto';
import fs from 'node:fs';
import { chromium } from 'playwright-core';

const base = (process.argv[2] || process.env.BASE_URL || 'https://prisma-carteira.vercel.app').replace(/\/$/, '');
const candidates = [
  process.env.CHROME_PATH,
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
  '/usr/bin/google-chrome',
  '/usr/bin/google-chrome-stable',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
].filter(Boolean);
const executablePath = candidates.find((candidate) => fs.existsSync(candidate));
if (!executablePath) throw new Error('Chrome/Edge nao encontrado; defina CHROME_PATH');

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

const browser = await chromium.launch({
  executablePath,
  headless: true,
  args: process.platform === 'linux' ? ['--no-sandbox'] : [],
});
const page = await browser.newPage({
  viewport: { width: 390, height: 844 },
  deviceScaleFactor: 1,
  locale: 'pt-BR',
});
const consoleErrors = [];
page.on('console', (message) => {
  if (message.type() === 'error') consoleErrors.push(message.text());
});
page.on('pageerror', (error) => consoleErrors.push(error.message));

try {
  await page.goto(`${base}/?pid=agencia-ui&fromPage=SMOKE`, { waitUntil: 'networkidle' });
  await page.locator('#invite').waitFor({ state: 'visible' });
  if (!(await page.locator('#invite').textContent()).includes('agencia-ui')) throw new Error('convite nao reconhecido');

  await page.getByRole('tab', { name: 'Criar conta' }).click();
  await page.locator('#phone').fill(`119${randomDigits(8)}`);
  await page.locator('#cpf').fill(validCpf());
  await page.getByLabel('Nome').fill('Teste Interface');
  await page.getByLabel('Senha').fill('segredo-interface');
  await page.getByRole('button', { name: 'Criar minha conta' }).click();
  await page.locator('#wallet').waitFor({ state: 'visible' });

  await page.getByRole('button', { name: 'Depositar PIX' }).click();
  await page.locator('#deposit-amount').fill('5,00');
  await page.getByRole('button', { name: 'Gerar QR PIX' }).click();
  await page.locator('#qr-img').waitFor({ state: 'visible' });
  const qr = await page.locator('#qr-img').getAttribute('src');
  if (!qr?.startsWith('data:image/png;base64,')) throw new Error('QR Code nao renderizou');

  await page.getByRole('button', { name: 'Simular pagamento do PSP' }).click();
  await page.getByText('Pago. Saldo atualizado e disponível.').waitFor({ state: 'visible' });
  await page.locator('#wallet').waitFor({ state: 'visible' });

  await page.getByRole('button', { name: 'Sacar' }).click();
  await page.locator('#withdraw-amount').fill('2,00');
  await page.locator('#pix-key').fill('interface@example.com');
  await page.getByRole('button', { name: 'Solicitar saque' }).click();
  await page.locator('#withdraw-box').waitFor({ state: 'visible' });
  await page.getByRole('button', { name: 'Confirmar pagamento' }).click();
  await page.getByText('Saque pago.').waitFor({ state: 'visible' });

  await page.getByRole('button', { name: 'Extrato' }).click();
  await page.locator('#statement-list li').first().waitFor({ state: 'visible' });
  const statement = await page.locator('#statement-list').textContent();
  const normalizedStatement = statement.replace(/\s+/g, ' ').trim();
  if (!statement.includes('Saque pago') || !statement.includes('Depósito PIX')) {
    throw new Error('extrato nao contem os lancamentos esperados');
  }
  if (!normalizedStatement.includes('+ R$ 5,00') || !/[-−] R\$ 2,00/.test(normalizedStatement)) {
    throw new Error(`extrato nao exibiu os valores esperados: ${normalizedStatement}`);
  }

  await page.screenshot({ path: '_ui-smoke.png', fullPage: true });
  if (consoleErrors.length) throw new Error('erros de console: ' + consoleErrors.join(' | '));
  console.log(JSON.stringify({ ok: true, base, viewport: '390x844', statement: true, screenshot: '_ui-smoke.png' }));
} finally {
  await browser.close();
}
