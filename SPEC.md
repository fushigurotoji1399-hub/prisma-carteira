# SPEC — plataforma de carteira PIX e aquisição por agência

**Versão:** 2.0  
**Estado:** MVP demonstrativo publicado; integração com PSP real pendente  
**Produto provisório:** PRISMA  
**Ambiente de prova:** https://prisma-carteira.vercel.app  
**Banco de produção:** PostgreSQL/Neon  
**Referência funcional:** engenharia reversa read-only do 07OK8, sem cópia de marca ou código

## 1. Objetivo

Entregar uma plataforma mobile-first de carteira PIX, com cadastro, captura de indicação de agência,
depósito, webhook idempotente, saque com hold, extrato e ledger de dupla entrada. A integração de um
PSP PIX real deve ocorrer por adaptador, sem alterar o núcleo contábil.

O produto precisa converter uma base de clientes existente, transmitir confiança no saque e suportar
operação auditável desde a primeira transação.

## 2. Restrições

- Não copiar código, nome, logo ou identidade visual do 07OK8.
- Preço e dinheiro sempre em centavos inteiros; nunca em ponto flutuante.
- A autorização pertence ao servidor; o cliente não define saldo nem estado final.
- Toda mutação de dinheiro exige chave de idempotência única.
- Segredos somente em ambiente/cofre; nunca versionados.
- Interface, mensagens, erros e documentos em português-br.
- Rotas gratuitas ou já provisionadas primeiro; nenhum fallback pago silencioso.
- PRISMA é nome provisório até aprovação formal da marca.
- Dados reais de KYC, antifraude e PSP não entram neste lote.

## 3. Personas e trabalhos

| Persona | Trabalho principal | Dor a resolver |
|---|---|---|
| Jogador | depositar, acompanhar saldo e sacar pelo celular | medo de atraso, status opaco e perda de contexto |
| Agência | indicar clientes e provar atribuição | link sem rastreio e migração insegura |
| Operação | revisar saques e conciliar pagamentos | fila sem estados e ledger sem evidência |
| Suporte | responder sobre pedido e comprovante | falta de identificador e histórico |
| Financeiro | fechar o dia e detectar divergência | webhook duplicado e extrato sem correlação |

## 4. Jornadas e critérios de aceite

### J1 — Chegada por convite

1. A URL pode conter `pid` e `fromPage`.
2. O front preserva o código de agência durante o cadastro.
3. O cadastro grava `referred_by` no servidor.
4. A interface mostra que o convite foi reconhecido.

**Aceite:** recarregar a página não perde o `pid`; cadastro concluído contém a atribuição; ausência de
`pid` não bloqueia a conta.

### J2 — Registro e sessão

1. Telefone brasileiro normalizado para E.164.
2. CPF validado por dígito verificador.
3. Senha mínima de 8 caracteres, derivada com `scrypt`.
4. Telefone e CPF únicos.
5. Sessão com validade de 30 dias e logout revogável.

**Aceite:** duplicidade retorna `409`; credencial inválida retorna `401`; usuário só acessa recursos
da própria conta.

### J3 — Depósito PIX

1. Valor entre R$ 1,00 e R$ 50.000,00.
2. Servidor cria pedido `AWAITING_PAYMENT` e chama o adaptador de PSP.
3. Cliente recebe BR Code e QR.
4. Webhook confere assinatura, pedido, valor e moeda.
5. Pagamento confirmado crédita uma única vez e muda o pedido para `PAID`.

**Aceite:** webhook repetido não duplica saldo; valor divergente retorna `422`; pedido alheio retorna
`404`; QR expõe identificador e horário de expiração.

### J4 — Saque

1. Saque exige saldo livre e chave PIX.
2. O valor sai do saldo livre e entra em hold.
3. Pedido fica `UNDER_REVIEW`.
4. Operação pode confirmar pagamento ou rejeitar com devolução integral.
5. Toda transição tem carimbo de tempo e referência contábil.

**Aceite:** saldo insuficiente retorna `422`; confirmação dupla é idempotente; rejeição libera o hold;
conta A não movimenta saque da conta B.

### J5 — Extrato

1. Lista lançamentos da própria conta em ordem decrescente.
2. Exibe tipo, valor com sinal e horário.
3. Saldo retornado é derivado do ledger.
4. Conta sem lançamentos recebe estado vazio útil.

**Aceite:** depósito aparece positivo; hold e saque aparecem negativos; não há lançamento de terceiro.

## 5. Requisitos funcionais

- `RF-01` cadastro por telefone, CPF, nome e senha.
- `RF-02` login, sessão e logout.
- `RF-03` captura e persistência de indicação.
- `RF-04` consulta de perfil e saldo livres.
- `RF-05` criação de cobrança PIX por adaptador.
- `RF-06` webhook assinado, idempotente e com verificação de valor.
- `RF-07` simulação de pagamento somente quando habilitada.
- `RF-08` solicitação de saque com hold.
- `RF-09` confirmação e rejeição de saque.
- `RF-10` extrato com valores e status legíveis.
- `RF-11` health check com driver e versão.
- `RF-12` interface responsiva, acessível e com estados de carregamento/erro.

## 6. Requisitos não funcionais

- `RNF-01` Node.js 22; CommonJS; sem framework obrigatório.
- `RNF-02` SQLite no desenvolvimento e PostgreSQL em produção.
- `RNF-03` transações ACID e soma zero em todo lançamento.
- `RNF-04` resposta da API em JSON; erros sem stack trace ao cliente.
- `RNF-05` cabeçalhos CSP, `nosniff`, referrer policy e permissions policy.
- `RNF-06` sessões e credenciais nunca em log.
- `RNF-07` tempo de função serverless máximo de 30 s.
- `RNF-08` deploy reproduzível pela Vercel e CI no GitHub.
- `RNF-09` contraste mínimo AA nos textos e foco de teclado visível.
- `RNF-10` mobile first de 320 px até desktop.

## 7. Modelo de domínio e dinheiro

Contas contábeis:

- `ASSET:PSP_CLEARING`
- `LIABILITY:USER:<id>`
- `LIABILITY:WITHDRAW_HOLD`
- `EQUITY:HOUSE`

Regras:

- depósito: débito em `PSP_CLEARING`, crédito em `USER`;
- hold: débito em `USER`, crédito em `WITHDRAW_HOLD`;
- saque pago: débito em `WITHDRAW_HOLD`, crédito em `PSP_CLEARING`;
- rejeição: débito em `WITHDRAW_HOLD`, crédito em `USER`;
- saldo livre do usuário é o saldo derivado da conta `LIABILITY:USER:<id>`.

Chaves de idempotência:

- depósito: `psp:<orderId>`;
- hold: `withdraw:<withdrawId>`;
- liquidação: `withdraw-settle:<withdrawId>`;
- rejeição: `withdraw-reject:<withdrawId>`.

## 8. Contrato HTTP

| Método | Rota | Auth | Resultado |
|---|---|---|---|
| POST | `/api/auth/register` | não | cria conta e sessão |
| POST | `/api/auth/login` | não | cria sessão |
| POST | `/api/auth/logout` | sim | revoga sessão |
| GET | `/api/me` | sim | perfil e saldo |
| POST | `/api/deposit` | sim | cobrança PIX |
| GET | `/api/orders/:id` | sim | estado da cobrança |
| POST | `/api/webhook/psp` | HMAC | confirma pagamento |
| POST | `/api/dev/simulate-payment` | flag | simula webhook |
| POST | `/api/withdraw` | sim | solicita saque |
| POST | `/api/withdraw/:id/confirm` | sim | paga saque |
| POST | `/api/withdraw/:id/reject` | sim | devolve hold |
| GET | `/api/statement` | sim | extrato |
| GET | `/api/health` | não | saúde e driver |

## 9. Contrato do adaptador de PSP

Implementação obrigatória:

```js
createCharge({ amountCents, orderId })
// -> { externalId, brCode, expiresAt }

verify(rawBody, signature)
// -> boolean
```

O adaptador real deve acrescentar:

- criação de cobrança dinâmica por API autenticada;
- assinatura oficial do provedor;
- janela de timestamp e proteção contra replay;
- consulta ativa para conciliação;
- webhook de devolução/estorno;
- mapeamento de erros e timeout;
- teste de contrato com sandbox.

## 10. Persistência

Tabelas mínimas: `users`, `sessions`, `accounts`, `transactions`, `entries`, `pay_orders`,
`withdraw_orders`.

Regras:

- `accounts.code` e `transactions.idempotency_key` são únicos;
- `entries.amount_cents > 0`;
- toda referência estrangeira é validada;
- migrações futuras usam arquivos versionados e ensaio de rollback;
- backup, PITR e retenção são requisitos do provedor PostgreSQL.

## 11. Segurança e antifraude

Implementado no MVP:

- `scrypt` com salt individual;
- comparação de hash em tempo constante;
- sessão opaca aleatória;
- isolamento de pedidos por `user_id`;
- HMAC do webhook em tempo constante;
- validação de valor no servidor;
- limites de corpo JSON, valores e campos;
- CSP e cabeçalhos defensivos.

Próxima camada:

- rate limit distribuído em auth, depósito e saque;
- device fingerprint e reputação;
- KYC documental e face;
- limites por nível de verificação;
- fila manual acima de faixa;
- rollover separado da carteira;
- detecção de conta múltipla e colusão de agência;
- rotação de segredo e double-secret do webhook.

## 12. Observabilidade e operação

- log JSON com `requestId`, `userId`, `orderId` e latência;
- métricas: cadastro, conversão para depósito, webhook duplicado, divergência e saque pago;
- alerta para falha de webhook, saldo negativo e fila de saque acima do SLA;
- conciliação diária pedido × extrato do PSP;
- incidente abre bloqueio de fechamento até classificação.

## 13. Deploy e CI

- CI no GitHub executa `npm ci`, `npm run check`, testes unitários e teste PostgreSQL.
- Vercel publica o diretório `prototipo` com função catch-all em `api/[...path].js`.
- Produção usa `DATABASE_URL` do Neon e driver PostgreSQL.
- O health check público deve retornar `200` com `driver=postgres`.
- O smoke real executa cadastro, PIX, webhook, saque e extrato contra a URL publicada.

## 14. Pronto quando

- [x] testes locais SQLite passam;
- [x] teste PostgreSQL passa;
- [x] deploy de produção responde;
- [x] health check confirma PostgreSQL em produção;
- [x] smoke ponta a ponta passa contra produção;
- [x] CI executa no GitHub;
- [x] captura de agência tem teste ponta a ponta;
- [x] rejeição de saque tem teste de devolução;
- [ ] primeiro PSP sandbox está integrado;
- [ ] conciliação automática está ativa;
- [ ] rate limit e KYC mínimo estão ativos;
- [ ] domínio e marca final foram aprovados.

## 15. Fora de escopo deste lote

- integração de fornecedores de jogo;
- carteira cripto;
- programa completo de bônus e rollover;
- painel administrativo completo;
- certificação PCI;
- licença e parecer jurídico.

## 16. Decisões abertas

1. PRISMA será mantida como marca final?
2. Qual PSP PIX será o primeiro sandbox?
3. O domínio definitivo será próprio ou permanecerá em `vercel.app` durante a homologação?
4. A confirmação de saque será manual ou automática por PSP?
5. Qual limite inicial por CPF e dispositivo?

## 17. Evidências de homologação

**Data:** 2026-12-03

- URL pública responde `200` com CSP e título corretos;
- health público responde `200`, `driver=postgres`, versão `0.3.0`;
- smoke de API contra a URL pública cobre indicação, depósito, idempotência, rejeição,
  confirmação e extrato;
- smoke de interface em Chrome `390x844` cobre convite, cadastro, QR, simulação, saque,
  confirmação e valores do extrato;
- série SQLite: 7/7 testes verdes;
- teste PostgreSQL: 1/1 verde;
- CI público do GitHub verde, incluindo `npm ci`, análise estática, testes SQLite e PostgreSQL;
- repositório público: https://github.com/fushigurotoji1399-hub/prisma-carteira
- workflow público de interface: `.github/workflows/smoke-publico.yml`, execução
  https://github.com/fushigurotoji1399-hub/prisma-carteira/actions/runs/47095099656
