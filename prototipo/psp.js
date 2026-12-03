'use strict';
const crypto = require('node:crypto');

// Simulador de PSP PIX: gera BR Code EMV estático com CRC e assina webhook com HMAC.
// Não é o padrão Pix completo do BACEN; serve para provar o fluxo ponta a ponta local.

const SECRET = process.env.PSP_WEBHOOK_SECRET || 'psp-dev-secret';

function tlv(id, value) {
  const len = String(value.length).padStart(2, '0');
  return `${id}${len}${value}`;
}

function crc16(payload) {
  let crc = 0xffff;
  for (let i = 0; i < payload.length; i++) {
    crc ^= payload.charCodeAt(i) << 8;
    for (let b = 0; b < 8; b++) {
      crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
    }
  }
  return crc.toString(16).toUpperCase().padStart(4, '0');
}

function buildBrCode({ pixKey, merchant, city, amountCents, txid }) {
  const gui = tlv('00', 'br.gov.bcb.pix');
  const key = tlv('01', pixKey);
  const amount = (amountCents / 100).toFixed(2);
  const payload = [
    tlv('00', '01'),
    tlv('26', gui + key),
    tlv('52', '0000'),
    tlv('53', '986'),
    tlv('54', amount),
    tlv('58', 'BR'),
    tlv('59', merchant.slice(0, 25)),
    tlv('60', city.slice(0, 15)),
    tlv('62', tlv('05', txid.slice(0, 25))),
  ].join('');
  const withCrcId = payload + '6304';
  return withCrcId + crc16(withCrcId);
}

function createCharge({ amountCents, orderId }) {
  const externalId = 'psp_' + crypto.randomBytes(8).toString('hex');
  const brCode = buildBrCode({
    pixKey: process.env.PSP_PIX_KEY || 'prisma@dev.local',
    merchant: 'PRISMA JOGOS',
    city: 'SAO PAULO',
    amountCents,
    txid: orderId.replace(/[^A-Za-z0-9]/g, '').slice(0, 25),
  });
  return { externalId, brCode, expiresAt: new Date(Date.now() + 30 * 60 * 1000).toISOString() };
}

function sign(body) {
  return crypto.createHmac('sha256', SECRET).update(body).digest('hex');
}

function verify(body, signature) {
  if (!signature) return false;
  const expected = Buffer.from(sign(body));
  const given = Buffer.from(String(signature));
  return expected.length === given.length && crypto.timingSafeEqual(expected, given);
}

// Webhook que o "PSP" enviaria ao receber o pagamento.
function buildWebhook({ externalId, orderId, amountCents, status = 'PAID', at = new Date().toISOString() }) {
  const body = JSON.stringify({ externalId, orderId, amountCents, status, at });
  return { body, signature: sign(body) };
}

module.exports = { createCharge, sign, verify, buildWebhook, crc16, buildBrCode };
