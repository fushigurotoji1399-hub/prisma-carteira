# PRISMA — aplicação

Núcleo executável da carteira PIX. A visão geral, a especificação e o briefing ficam no
[repositório pai](../README.md).

## Rodar

```powershell
npm ci
npm test
npm start
```

Abra `http://localhost:3000`. Sem `DATABASE_URL`, o armazenamento usa SQLite local em `.data`.

## Verificar

```powershell
npm run check
npm test
npm run test:postgres
```

## Rotas

| Método | Rota | Função |
|---|---|---|
| POST | `/api/auth/register` | cadastro e atribuição de agência |
| POST | `/api/auth/login` | sessão |
| POST | `/api/auth/logout` | revoga a sessão |
| GET | `/api/me` | perfil e saldo |
| POST | `/api/deposit` | cria cobrança PIX simulada |
| GET | `/api/orders/:id` | status da cobrança |
| POST | `/api/webhook/psp` | webhook HMAC idempotente |
| POST | `/api/dev/simulate-payment` | simula pagamento confirmado |
| POST | `/api/withdraw` | solicita saque com hold |
| POST | `/api/withdraw/:id/confirm` | liquida o saque |
| POST | `/api/withdraw/:id/reject` | devolve o hold |
| GET | `/api/statement` | extrato e saldo |
| GET | `/api/health` | driver, versão e horário |

## Contrato para trocar o PSP

Implemente `createCharge` e `verify` em `psp.js`, preservando o formato do webhook aceito em
`server.js`. O ledger não deve ser alterado por fornecedor.

## Deploy público

https://prisma-carteira.vercel.app

Smoke:

```powershell
npm run smoke:live -- https://prisma-carteira.vercel.app
```
