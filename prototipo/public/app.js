'use strict';

const state = {
  token: localStorage.getItem('token') || '',
  mode: 'login',
  poll: null,
  countdown: null,
  referral: readReferral(),
};
const $ = (selector) => document.querySelector(selector);
const brl = (cents) => (Number(cents) / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

function readReferral() {
  const params = new URLSearchParams(location.search);
  const incoming = String(params.get('pid') || '').trim();
  if (/^[A-Za-z0-9_-]{1,80}$/.test(incoming)) {
    const referral = { pid: incoming, fromPage: String(params.get('fromPage') || '').slice(0, 40) };
    localStorage.setItem('prisma_ref', JSON.stringify(referral));
    return referral;
  }
  try {
    const saved = JSON.parse(localStorage.getItem('prisma_ref') || 'null');
    return saved && /^[A-Za-z0-9_-]{1,80}$/.test(saved.pid) ? saved : null;
  } catch {
    return null;
  }
}

function showReferral() {
  if (!state.referral) return;
  const box = $('#invite');
  box.textContent = `Convite do agente ${state.referral.pid} reconhecido. Ele fica vinculado à sua conta.`;
  box.classList.remove('hidden');
}

function toast(message, error = false) {
  const box = $('#toast');
  box.textContent = message;
  box.className = 'toast show' + (error ? ' error' : '');
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => (box.className = 'toast'), 2800);
}

function parseAmount(value) {
  const raw = String(value || '').trim();
  if (!raw) return NaN;
  const normalized = raw.includes(',') ? raw.replace(/\./g, '').replace(',', '.') : raw;
  return Math.round(Number(normalized) * 100);
}

function busy(button, active, label) {
  if (!button.dataset.label) button.dataset.label = button.textContent;
  button.disabled = active;
  button.textContent = active ? label : button.dataset.label;
}

function clearSession() {
  if (state.poll) clearInterval(state.poll);
  if (state.countdown) clearInterval(state.countdown);
  state.poll = null;
  state.countdown = null;
  state.token = '';
  localStorage.removeItem('token');
  $('#bottom-nav').classList.add('hidden');
  show('auth');
}

async function api(method, path, body) {
  const headers = { 'content-type': 'application/json' };
  if (state.token) headers.authorization = 'Bearer ' + state.token;
  const res = await fetch(path, { method, headers, body: body ? JSON.stringify(body) : undefined });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && state.token && !path.startsWith('/api/auth/')) {
    clearSession();
  }
  if (!res.ok) throw new Error(data.error || 'Não foi possível concluir. Tente de novo.');
  return data;
}

function show(id) {
  for (const section of ['auth', 'wallet', 'deposit', 'withdraw', 'statement']) {
    $('#' + section).classList.add('hidden');
  }
  $('#' + id).classList.remove('hidden');
  $('#bottom-nav').classList.toggle('hidden', !['wallet', 'statement'].includes(id));
}

function setUser(user) {
  $('#user-name').textContent = user.name;
  $('#balance').textContent = brl(user.balanceCents);
  show('wallet');
}

async function refresh() {
  const { user } = await api('GET', '/api/me');
  setUser(user);
}

function maskPhone(value) {
  const digits = String(value || '').replace(/\D/g, '').slice(0, 11);
  if (digits.length <= 2) return digits;
  if (digits.length <= 6) return `(${digits.slice(0, 2)}) ${digits.slice(2)}`;
  if (digits.length <= 10) return `(${digits.slice(0, 2)}) ${digits.slice(2, 6)}-${digits.slice(6)}`;
  return `(${digits.slice(0, 2)}) ${digits.slice(2, 7)}-${digits.slice(7)}`;
}

function maskCpf(value) {
  const digits = String(value || '').replace(/\D/g, '').slice(0, 11);
  return digits
    .replace(/^(\d{3})(\d)/, '$1.$2')
    .replace(/^(\d{3})\.(\d{3})(\d)/, '$1.$2.$3')
    .replace(/\.(\d{3})(\d)/, '.$1-$2');
}

$('#phone').addEventListener('input', (event) => (event.target.value = maskPhone(event.target.value)));
$('#cpf').addEventListener('input', (event) => (event.target.value = maskCpf(event.target.value)));

document.querySelectorAll('.tabs button').forEach((button) =>
  button.addEventListener('click', () => {
    state.mode = button.dataset.tab;
    document.querySelectorAll('.tabs button').forEach((item) => {
      const active = item === button;
      item.classList.toggle('active', active);
      item.setAttribute('aria-selected', String(active));
    });
    document.querySelectorAll('.reg').forEach((field) => {
      const visible = state.mode === 'register';
      field.style.display = visible ? '' : 'none';
      field.querySelector('input').required = visible;
    });
    $('#auth-form').elements.password.autocomplete = state.mode === 'register' ? 'new-password' : 'current-password';
    $('#auth-submit').textContent = state.mode === 'register' ? 'Criar minha conta' : 'Entrar';
    $('#auth-submit').dataset.label = $('#auth-submit').textContent;
    $('#auth-msg').textContent = '';
  })
);

$('#auth-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const body = Object.fromEntries(new FormData(event.target).entries());
  const message = $('#auth-msg');
  const submit = $('#auth-submit');
  if (state.mode === 'register' && state.referral) body.referredBy = state.referral.pid;
  message.textContent = '';
  message.className = 'msg';
  busy(submit, true, 'Conectando…');
  try {
    const data = await api('POST', state.mode === 'register' ? '/api/auth/register' : '/api/auth/login', body);
    state.token = data.token;
    localStorage.setItem('token', data.token);
    setUser(data.user);
    toast(state.mode === 'register' ? 'Conta criada.' : 'Bem-vindo de volta.');
  } catch (error) {
    message.textContent = error.message;
    message.className = 'msg err';
  } finally {
    busy(submit, false);
  }
});

$('#go-deposit').addEventListener('click', () => show('deposit'));
$('#go-withdraw').addEventListener('click', () => show('withdraw'));
document.querySelectorAll('[data-back]').forEach((button) => {
  button.addEventListener('click', () => show(button.dataset.back));
});

document.querySelectorAll('.bottom [data-view]').forEach((button) =>
  button.addEventListener('click', () => {
    if (button.dataset.view === 'statement') loadStatement().catch((error) => toast(error.message, true));
    else refresh().catch((error) => toast(error.message, true));
  })
);

$('#logout').addEventListener('click', () => {
  if (state.token) api('POST', '/api/auth/logout').catch(() => {});
  clearSession();
});

document.querySelectorAll('.presets button').forEach((button) =>
  button.addEventListener('click', () => {
    $('#deposit-amount').value = (Number(button.dataset.amount) / 100).toFixed(2).replace('.', ',');
  })
);

function startCountdown(expiresAt) {
  if (state.countdown) clearInterval(state.countdown);
  const end = Date.parse(expiresAt);
  const update = () => {
    const remaining = Math.max(0, end - Date.now());
    const minutes = Math.floor(remaining / 60000);
    const seconds = Math.floor((remaining % 60000) / 1000);
    $('#countdown').textContent = remaining ? `Expira em ${minutes}:${String(seconds).padStart(2, '0')}` : 'QR expirado';
    if (!remaining) clearInterval(state.countdown);
  };
  update();
  state.countdown = setInterval(update, 1000);
}

$('#do-deposit').addEventListener('click', async () => {
  const button = $('#do-deposit');
  try {
    const amountCents = parseAmount($('#deposit-amount').value);
    if (!Number.isFinite(amountCents)) throw new Error('Informe um valor válido.');
    busy(button, true, 'Gerando…');
    const order = await api('POST', '/api/deposit', { amountCents });
    $('#brcode').value = order.brCode;
    $('#qr-img').src = order.qrDataUrl;
    $('#order-id').textContent = order.orderId;
    $('#qr-box').classList.remove('hidden');
    $('#qr-box').dataset.orderId = order.orderId;
    $('#payment-status').textContent = 'Aguardando confirmação do banco.';
    $('#payment-status').className = 'msg status-line';
    $('#simulate-pay').disabled = false;
    $('#simulate-pay').textContent = 'Simular pagamento do PSP';
    startCountdown(order.expiresAt);
    if (state.poll) clearInterval(state.poll);
    state.poll = setInterval(async () => {
      try {
        const { order: current } = await api('GET', `/api/orders/${order.orderId}`);
        if (current.status === 'PAID' || current.status === 'SETTLED') {
          clearInterval(state.poll);
          state.poll = null;
          $('#payment-status').textContent = 'Pago. Saldo atualizado e disponível.';
          $('#payment-status').className = 'msg status-line ok';
          await refresh();
        }
      } catch (error) {
        if (!state.token) return;
      }
    }, 4000);
  } catch (error) {
    toast(error.message, true);
  } finally {
    busy(button, false);
  }
});

$('#copy-brcode').addEventListener('click', async () => {
  const field = $('#brcode');
  try {
    await navigator.clipboard.writeText(field.value);
  } catch {
    field.select();
    document.execCommand('copy');
  }
  toast('Código PIX copiado.');
});

$('#simulate-pay').addEventListener('click', async () => {
  const button = $('#simulate-pay');
  try {
    busy(button, true, 'Confirmando…');
    await api('POST', '/api/dev/simulate-payment', { orderId: $('#qr-box').dataset.orderId });
    $('#payment-status').textContent = 'Pago. Saldo atualizado e disponível.';
    $('#payment-status').className = 'msg status-line ok';
    button.textContent = 'Pago';
    await refresh();
  } catch (error) {
    toast(error.message, true);
    button.disabled = false;
  }
});

$('#do-withdraw').addEventListener('click', async () => {
  const button = $('#do-withdraw');
  try {
    const amountCents = parseAmount($('#withdraw-amount').value);
    if (!Number.isFinite(amountCents)) throw new Error('Informe um valor válido.');
    busy(button, true, 'Reservando…');
    const withdraw = await api('POST', '/api/withdraw', { amountCents, pixKey: $('#pix-key').value });
    $('#withdraw-id').textContent = withdraw.withdrawId;
    $('#withdraw-box').classList.remove('hidden');
    $('#balance').textContent = brl(withdraw.balanceCents);
    $('#confirm-withdraw').disabled = false;
    $('#reject-withdraw').disabled = false;
    toast('Saque em análise. Valor reservado.');
  } catch (error) {
    toast(error.message, true);
  } finally {
    busy(button, false);
  }
});

async function finishWithdraw(action) {
  const button = action === 'confirm' ? $('#confirm-withdraw') : $('#reject-withdraw');
  try {
    busy(button, true, 'Processando…');
    const data = await api('POST', `/api/withdraw/${$('#withdraw-id').textContent}/${action}`);
    $('#confirm-withdraw').disabled = true;
    $('#reject-withdraw').disabled = true;
    toast(data.status === 'PAID' ? 'Saque pago.' : 'Saque rejeitado. Valor devolvido.');
    await refresh();
    show('wallet');
  } catch (error) {
    toast(error.message, true);
    button.disabled = false;
  }
}

$('#confirm-withdraw').addEventListener('click', () => finishWithdraw('confirm'));
$('#reject-withdraw').addEventListener('click', () => finishWithdraw('reject'));

const ENTRY_LABELS = {
  DEPOSIT: 'Depósito PIX',
  WITHDRAW_HOLD: 'Saque em análise',
  WITHDRAW_PAID: 'Saque pago',
  WITHDRAW_REJECTED: 'Saque devolvido',
};

async function loadStatement() {
  const { entries, balanceCents } = await api('GET', '/api/statement');
  $('#balance').textContent = brl(balanceCents);
  const list = $('#statement-list');
  list.replaceChildren();
  $('#statement-empty').classList.toggle('hidden', entries.length > 0);

  for (const entry of entries) {
    const item = document.createElement('li');
    const title = document.createElement('span');
    const date = document.createElement('time');
    const value = document.createElement('span');
    const credit = entry.direction === 'C';
    title.className = 'entry-title';
    title.textContent = ENTRY_LABELS[entry.kind] || entry.kind;
    date.className = 'entry-date';
    date.dateTime = entry.created_at;
    date.textContent = new Date(entry.created_at).toLocaleString('pt-BR');
    value.className = 'entry-value ' + (credit ? 'credit' : 'debit');
    value.textContent = (credit ? '+ ' : '− ') + brl(entry.amount_cents);
    item.append(title, date, value);
    list.appendChild(item);
  }
  show('statement');
}

document.querySelectorAll('.reg').forEach((field) => {
  field.style.display = 'none';
  field.querySelector('input').required = false;
});
showReferral();
if (state.token) refresh().catch(() => clearSession());
else show('auth');
