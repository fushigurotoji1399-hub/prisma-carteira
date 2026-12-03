# Relatório de defesa — contraparte da engenharia reversa

**Alvo analisado:** `07ok8.com`  
**Método:** reconhecimento público read-only  
**Produto avaliado:** PRISMA  
**Data:** 2026-12-03

## 1. Vetores observados no alvo

- enumeração de rotas do SPA e procedimentos tRPC pelo bundle;
- configuração privada embutida com ofuscação reversível;
- contratos públicos de autenticação, carteira, depósito, saque e agência;
- inferência do fluxo financeiro pela forma de entrada do cliente.

Marcadores completos e evidência estão em `DOSSIER-RE.md`.

## 2. Achados e impacto

| ID | Achado observável | Impacto | Estado na PRISMA |
|---|---|---|---|
| A1 | configuração privada no bundle | baixo–médio: topologia e tenant expostos | segredo e banco ficam no ambiente |
| A2 | superfície tRPC ampla e previsível | médio: mapa para teste autenticado | rotas pequenas e explícitas |
| A3 | autorização privada não verificada publicamente | não medido | autorização por dono no servidor |
| A4 | cliente conhece ordem de operações de dinheiro | médio se confiar no cliente | servidor valida estado, valor e dono |

## 3. Controles implementados

### Dinheiro

- ledger de dupla entrada com soma zero;
- saldo derivado;
- chave idempotente por operação;
- webhook HMAC em tempo constante;
- validação de pedido, `externalId` e valor;
- saque com hold e rejeição com devolução;
- bloqueio da conta no PostgreSQL;
- transações ACID.

### Conta

- CPF com dígito verificador;
- telefone normalizado;
- `scrypt` com salt;
- sessão aleatória com validade;
- logout revogável;
- isolamento de pedido por usuário.

### Borda

- limite de corpo JSON;
- limite de valor;
- limites de campos;
- respostas sem stack trace;
- CSP, `nosniff`, referrer e permissions policy.

## 4. Evidências automatizadas

| Controle | Evidência |
|---|---|
| webhook não duplica crédito | teste `webhook duplicado nao duplica saldo` |
| lançamento desbalanceado falha | teste `lancamento desbalanceado e rejeitado` |
| saque usa hold e liquida | teste `saque reduz saldo livre e pagamento liquida o hold` |
| rejeição devolve hold | teste `rejeicao devolve o hold` |
| fluxo completo | cadastro, depósito, webhook, saque e extrato |
| PostgreSQL | teste real com depósito, saque e rollback aninhado |
| produção | smoke real em `https://prisma-carteira.vercel.app` |

## 5. Detecção e logging

Planejado para a integração:

- `requestId` ponta a ponta;
- alerta de webhook inválido, duplicado e divergente;
- alerta de saldo derivado negativo;
- velocidade de cadastro por IP/dispositivo;
- saque acima da faixa;
- conciliação diária com divergência bloqueante.

## 6. Priorização

1. **Alto:** PSP real com assinatura oficial, rate limit distribuído, KYC mínimo e conciliação.
2. **Médio:** device reputation, limites por nível, painel de auditoria e rotação de segredo.
3. **Baixo:** telemetria de funil e refinamento de mensagens.

## 7. Lacunas atuais

- HMAC usa segredo de desenvolvimento se não configurado;
- rate limit é de instância, não distribuído;
- não há KYC documental;
- confirmação de saque é acionada pelo próprio usuário no MVP;
- não há conciliação automática;
- sessão fica em `localStorage`;
- não há teste de IDOR automatizado, embora a consulta seja filtrada por `user_id`;
- não há teste de carga.

## 8. Recomendação de liberação

O MVP pode receber tráfego controlado para demonstração e captação. Para dinheiro real, liberar em
duas etapas:

1. sandbox do PSP, KYC mínimo, rate limit e conciliação;
2. limite baixo, fila manual e observação assistida;
3. aumento gradual após sete dias sem divergência.

## 9. Evidência de produção

- `/api/health`: `200`, `driver=postgres`;
- `/`: `200`;
- smoke completo: depósito e saque concluídos;
- saldo final esperado: `1000` centavos.
