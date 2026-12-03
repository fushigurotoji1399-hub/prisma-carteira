# Dossiê de engenharia reversa — www.07ok8.com (perfil / Agência)

**Classificação global:** RE pública e read-only. Nenhuma sessão autenticada foi usada.
**Data:** 2026-12-03. **Alvo:** `https://www.07ok8.com/main/perfil?pid=466582068&fromPage=AGENCY_ONE`.
**Evidência crua:** `_auditoria/07ok8-re/raw` (imutável).

> Convenção de marcadores usada em todo o documento:
> `LITERAL` (byte/contrato observado), `RECONSTRUIDO` (inferência a partir de contrato observado),
> `DADOS_ACESSÍVEIS` (registro retornado por API pública), `FIXTURE` (dado sintético) e `NAO MEDIDO`.
> "Não observado" nunca significa "seguro".

## 1. Pergunta falsificável

_"Qual é a superfície funcional pública que sustenta aquisição, depósito PIX e saque, e o que
dela pode ser reproduzido localmente sem autenticação, sem promover hipótese a fato?"_

## 2. Baseline

- Documento de entrada: HTTP `200`, SHA-256 `237188a68c11775680dc1226235d48bea4b6ba3a0c2f5f57baee9767ef7069e5` (`LITERAL`).
- 149 requisições / 149 respostas, 71 corpos, DOM renderizado de 208.113 bytes, 1.813 bytes visíveis (`LITERAL`, `network.jsonl`).
- Shell é SPA Vue; rotas reais não retornam shell distinto, por isso a classificação de rota usa a tabela do roteador, não o status isolado.
- Fronteira de origem: `www.07ok8.com` (front) e API pública `api.ycyd123.com` / `api.bcbd123.com` (`LITERAL`, referência cruzada em `network.jsonl`).

## 3. Modelo de tenancy e configuração

| Item | Valor | Marcador |
|---|---|---|
| `tenantId` | `4769642` | `LITERAL` (blob base64 invertido decodificado) |
| Região / moeda / fuso | `BR` / `BRL` / `Etc/GMT+3` | `LITERAL` |
| Título do site | OK8 Portal de Grandes Vitórias | `LITERAL` |
| Idioma | `pt-BR` | `LITERAL` |
| Licença declarada | Curaçao, N.V. `GLH-OCCHKTW0682882023` | `LITERAL` (rodapé) |
| Operador | OK8 N.V, registro 18692 | `LITERAL` (rodapé) |

A configuração privada é embutida ofuscada (reversão de string → Base64 → `decodeURIComponent` → JSON).
Isso é `LITERAL` quanto ao conteúdo, mas a chave de assinatura da API permanece `NAO MEDIDO`.

## 4. Autenticação (superfície pública observada)

`auth.info` (`LITERAL`, `0050-...auth.info`):

- `loginType: ["Phone"]`, `needCpf: true`.
- `captchaSwitch: OFF`, `loginCaptcha: OFF`.
- `imageCaptchaSwitch: ON`, tipo `PUZZLE` (Aliyun Captcha / Turnstile carregados).
- `phoneRegisterSwitch: true`, `fingerprintVerifySwitch: OFF`.
- `thirdPartyLogin` vazio.

Procedimentos de auth mapeados no bundle (`RECONSTRUIDO` a partir dos nomes de procedimento):
`auth.login`, `auth.registe`, `auth.logout`, `auth.token`, `auth.validateUser`,
`auth.forgetPassword`, `auth.chagePassword`, `auth.canForgetPassword`.

Convenção de transporte (`LITERAL`, leitura do cliente tRPC): procedimentos `.query` via **GET**,
`.mutate` via **POST**, no caminho `/api/frontend/trpc/<procedimento>`.

## 5. Mapa de rotas do SPA (`LITERAL` — tabela do roteador)

- Núcleo: `/main/inicio`, `/main/promo`, `/main/perfil`, `/main/withdraw`, `/main/entrar`, `/main/Betby`, `/main/gameSports`.
- Depósito: `/recharge/apply`, `/recharge/pay`, `/recharge/usdt/:orderNo`.
- Saque: `/withdraw/apply`, `/withdrawSubView`, `/withdrawalAccount`, `/withdrawalBindAccount`, `/withdrawPW`, `/withdrawPWCompletion`, `/withdrawAuditDetails`, `/withdrawLimitGame`.
- Agência/MLM: `/mlmAgent`, `/mlmAgent/subordinate`, `/mlmAgent/commissionDetail`, `/mlmAgent/commissionRate`, `/mlmAgent/firstDepositCommission`, `/mlmAgent/invitation`, `/mlmAgent/inviteCommission`, `/mlmAgent/inviteRule/:type`, `/mlmAgent/leaderBord`.
- Conta/segurança: `/security`, `/security/bind/:type`, `/security/confirm/:type`, `/security/verify/:type`, `/bindCPF/:processMode`, `/user/report`.
- Atividade: `/activity/*` (dezenas de campanhas), `/Redeem`, `/subscribeReward`, `/spread`, `/share`.

## 6. Superfície tRPC (nomes de procedimento — `LITERAL` no bundle)

Auth/user: `auth.*`, `user.details`, `user.assets`, `user.bind`, `user.phoneNumber`, `user.email`,
`user.updateAvatar`, `user.validate`, `user.appType`, `user.userId`, `user.tgUserbindPhone`.

Carteira: `wallet.balance`, `wallet.hall`, `bank.list`, `flow.list`, `flow.details`.

Pagamento (depósito): `pay.list`, `pay.channelList`, `pay.getUserPayInfo`, `pay.create`,
`pay.payAgain`, `pay.payConfirm`, `pay.recordList`, `pay.bindCPF`, `pay.updateVoucher`.

Saque: `withdraw.type`, `withdraw.withdrawTypeAndSub`, `withdraw.getUserWithdrawInfo`,
`withdraw.getUserFlow`, `withdraw.getWithdrawAccount`, `withdraw.editAccount`,
`withdraw.deleteWithdrawAccount`, `withdraw.createOrder`, `withdraw.record`,
`withdraw.editAssetPassword`, `withdraw.getRealName`, `withdraw.usdtQuote`.

Agência: `agency.info`, `agency.myInfo`, `agency.config`, `agency.createUser`, `agency.subData`,
`agency.myCommission`, `agency.myCommissionDetail`, `agency.commissionDetail`,
`agency.rankList`, `agency.ratList`, `agency.reward`, `agency.myAchievement`,
`agency.achievementDetail`, `agency.softwareList`.

Atividade: `activity.listPublic`, `activity.activityDetailPublic`, `activity.apply`,
`activity.claimBonus`, `activity.depositAgain`, `activity.directRechargeList`, entre outros.

## 7. Contratos de pagamento (forma de entrada — `RECONSTRUIDO`)

O componente de recarga monta o objeto de criação com:
`{ amount, payTypeSubId, processMode: "THREE_PARTY_PAYMENT", participateReward, lobbyUrl }`
e envia por `pay.create.mutate`.

A resposta de pedido (`orderInfo`) contém: `amount`, `qrCodeUrl`, `status`, `orderNo`,
`expireTime`, `createTime`, `payTypeName`, `isTransfer`, `payerName`, `payerRealName`,
`exchangeRate`, `cryptoAmount`, `transferAccount`, `transferCompany`, `transferRealName`.

Tipos de canal suportados no cliente (`RECONSTRUIDO`):

- PIX / QR dinâmico (`qrCodeUrl`, `QRCodeInfo`).
- Transferência manual com voucher (`isTransfer`, `transferVoucher`, `transferAccount`).
- Cripto USDT com cotação (`withdraw.usdtQuote`, `valueType ∈ {TRC20, ERC20, BEP20}`).
- Conta bancária (`bank.list`, `bankCode`).

Saque monta `{ typeId, subTypeId, amount, ... }` com conta previamente cadastrada
(`withdraw.editAccount` / `withdraw.getWithdrawAccount`) e senha de ativo (`editAssetPassword`).

## 8. Lacunas `NAO MEDIDO`

- Schema exato de entrada/saída de `pay.create`, `pay.payConfirm`, `withdraw.createOrder` (tipos, limites, validações de servidor).
- Status HTTP e códigos de erro reais desses endpoints.
- Regras de limite de saque, rollover, auditoria e KYC.
- Contratos de conciliação, estorno e webhook do PSP.
- Chaves/segredos de assinatura e URL de callback do PSP.

## 9. Jornada reconstruída (`RECONSTRUIDO`)

`/main/perfil` (Agência) → convite com `pid` → `/register` (telefone + CPF) → `/main/inicio` →
`/recharge/apply` → escolha de canal → `pay.create` → QR/voucher → `pay.payConfirm` →
crédito em carteira → `/withdraw/apply` → conta + senha de ativo → `withdraw.createOrder` →
auditoria → pagamento. A rota de origem (`fromPage=AGENCY_ONE`) confirma aquisição via agência.

## 10. Conclusão do dossiê

A superfície pública basta para reconstruir a **jornada** e os **contratos nominais** com fidelidade
de benchmark. O que separa o OK8 de uma base própria é justamente o que falta e será entregue na
arquitetura: ledger de dupla entrada, idempotência de webhook, conciliação, antifraude e saque com
controle — tratados em `ARQUITETURA-PAGAMENTOS.md`.
