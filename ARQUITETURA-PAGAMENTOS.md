# Arquitetura — carteira PIX pronta para PSP real

**Versão:** 2.0  
**Estado:** MVP executável; adaptador de PSP real pendente  
**Topologia atual:** Vercel Functions + PostgreSQL/Neon  
**Princípio:** dinheiro correto por construção; terceiros entram por borda isolada

## 1. Invariantes

1. O ledger é a fonte da verdade; saldo é derivado.
2. Toda transação tem partidas de débito e crédito com soma zero.
3. Toda borda de dinheiro é idempotente.
4. Estado de pedido só muda por transição válida.
5. O servidor valida valor, dono, estado e assinatura.
6. PSP, KYC e antifraude ficam atrás de adaptadores.
7. Uma divergência de conciliação é incidente, não correção manual silenciosa.

## 2. Contexto de execução

```text
navegador
  ├─ estático: public/
  └─ JSON: /api/*
             │
       Vercel Function
             │
       API CommonJS
        ├─ auth/sessão
        ├─ depósito/saque
        ├─ ledger
        └─ adaptador PSP
             │
        PostgreSQL/Neon
```

O diretório público é servido pela Vercel. A função catch-all `api/[...path].js` preserva o caminho
original e entrega a mesma aplicação usada localmente.

## 3. Componentes

- **Interface:** HTML/CSS/JS sem build, mobile-first, acessível e com estado explícito.
- **API de conta:** cadastro, login, logout, perfil e atribuição de agência.
- **Serviço de depósito:** cria pedido, chama PSP, devolve QR/BR Code e expõe estado.
- **Ingestor de webhook:** verifica HMAC, valor, pedido e idempotência.
- **Serviço de saque:** hold, confirmação, rejeição e comprovante.
- **Ledger:** partidas, idempotência e saldo derivado.
- **Persistência:** SQLite local; PostgreSQL em produção, com transações e bloqueio de conta.
- **Observabilidade:** health check, logs e métricas planejadas.

## 4. Contas contábeis

| Código | Tipo | Função |
|---|---|---|
| `ASSET:PSP_CLEARING` | ativo | dinheiro no PSP |
| `LIABILITY:USER:<id>` | passivo | saldo livre do jogador |
| `LIABILITY:WITHDRAW_HOLD` | passivo | saques em análise |
| `EQUITY:HOUSE` | patrimônio | resultado da casa |

### Lançamentos

| Evento | Débito | Crédito |
|---|---|---|
| depósito pago | `PSP_CLEARING` | `USER` |
| solicitação de saque | `USER` | `WITHDRAW_HOLD` |
| saque pago | `WITHDRAW_HOLD` | `PSP_CLEARING` |
| saque rejeitado | `WITHDRAW_HOLD` | `USER` |

## 5. Estados

Depósito:

```text
CREATED → AWAITING_PAYMENT → PAID → SETTLED
                            └────→ EXPIRED
```

Saque:

```text
UNDER_REVIEW → PAID
             └→ REJECTED (devolve hold)
```

No MVP, `AWAITING_PAYMENT` e `UNDER_REVIEW` são os estados operacionais. A tabela completa é contrato
para a integração real.

## 6. Idempotência

- chave única em `transactions.idempotency_key`;
- depósito: `psp:<orderId>`;
- hold: `withdraw:<withdrawId>`;
- liquidação: `withdraw-settle:<withdrawId>`;
- rejeição: `withdraw-reject:<withdrawId>`;
- repetição retorna o resultado existente sem novo lançamento.

## 7. Webhook

Fluxo:

1. receber corpo cru;
2. verificar HMAC em tempo constante;
3. rejeitar JSON inválido;
4. exigir timestamp dentro da janela de 10 minutos;
5. localizar pedido;
6. conferir `externalId`;
7. conferir valor;
8. ignorar estado terminal;
9. creditar e mudar estado na mesma transação;
10. responder de forma idempotente.

Para o PSP real, acrescentar identificador de evento, rotação de segredo e dead-letter.

## 8. Saque e conciliação

- saque só usa saldo livre;
- `FOR UPDATE` serializa a conta e o pedido de saque no PostgreSQL;
- no SQLite, `BEGIN IMMEDIATE` serializa a operação;
- confirmação liquida o hold;
- rejeição devolve o hold;
- comprovante referencia `withdrawId`;
- job diário casa pedido, webhook e extrato do PSP;
- divergência abre incidente e impede fechamento.

## 9. Adaptador de PSP

Interface mínima:

```js
createCharge({ amountCents, orderId })
verify(rawBody, signature)
```

Implementação real deve ter:

- API autenticada e timeout;
- criação de PIX dinâmico;
- assinatura oficial;
- consulta de status;
- estorno/devolução;
- normalização de erros;
- sandbox e testes de contrato;
- circuit breaker e métricas.

O núcleo `ledger.js` não conhece o provedor.

## 10. Persistência e transações

Tabelas: `users`, `sessions`, `accounts`, `transactions`, `entries`, `pay_orders`, `withdraw_orders`.

Controles:

- foreign keys;
- unicidade de telefone, CPF, código de conta e chave idempotente;
- `amount_cents > 0`;
- transação por operação;
- bloqueio de conta no saque em PostgreSQL;
- backup e PITR no provedor.

SQLite é aceito para desenvolvimento e CI sem infraestrutura. Produção exige PostgreSQL.

## 11. Segurança

Implementado:

- senha `scrypt` com salt;
- hash em tempo constante;
- token de sessão aleatório e expiração;
- autorização por dono;
- HMAC de webhook;
- limite de corpo e valores;
- CSP, `nosniff`, referrer e permissions policy.

Próximo:

- rate limit distribuído;
- captcha progressivo;
- device e IP reputation;
- KYC/AML;
- limite por nível;
- rotação de sessão;
- trilha de auditoria administrativa.

## 12. Observabilidade

Eventos mínimos:

- `auth.register`, `auth.login`, `auth.failure`;
- `deposit.created`, `webhook.received`, `webhook.duplicate`, `webhook.mismatch`;
- `withdraw.created`, `withdraw.paid`, `withdraw.rejected`;
- `health.check`;
- `ledger.imbalance`, `reconciliation.divergence`.

Campos: `requestId`, `userId`, `orderId`, `durationMs`, `driver`, `result`.

## 13. Deploy

- Node 22;
- `DATABASE_URL` aponta para Neon em produção;
- a Vercel usa `api/[...path].js` como função catch-all;
- CI roda em GitHub Actions;
- smoke real só passa quando health, cadastro, depósito, webhook, saldo, saque e extrato funcionam;
- segredos ficam no ambiente da Vercel, nunca no repositório.

## 14. ADRs

- **ADR-01** Ledger de dupla entrada em SQLite/PostgreSQL. Aceito.
- **ADR-02** Saldo derivado, sem campo editável. Aceito.
- **ADR-03** PSP atrás de adaptador. Aceito.
- **ADR-04** Webhook HMAC idempotente. Aceito.
- **ADR-05** Saque com hold e rejeição. Aceito.
- **ADR-06** Front sem framework e sem build. Aceito para reduzir atrito.
- **ADR-07** Tema por tokens. Aceito para marca provisória.
- **ADR-08** Função catch-all na Vercel. Aceito por preservar as rotas.

## 15. Backlog de integração

1. PSP PIX sandbox e teste de contrato.
2. Rate limit distribuído.
3. KYC e antifraude.
4. Conciliação e alertas.
5. Painel de operação.
6. Segundo PSP e roteamento.
7. Cripto.
8. Relatórios contábeis.

## 16. Não objetivos deste lote

- fornecedores de jogo;
- certificação PCI;
- operação regulatória completa;
- aplicativo nativo.
