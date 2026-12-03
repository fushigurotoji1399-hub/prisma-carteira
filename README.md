# PRISMA

Carteira PIX mobile-first construída a partir da engenharia reversa funcional do 07OK8, sem cópia
de marca ou código. O repositório reúne o produto executável, a especificação, o briefing de marca,
o dossiê de reconhecimento e o relatório defensivo.

> **Estado:** homologação com PSP simulado. A interface pública e o PostgreSQL estão ativos; a
> integração com um PSP PIX real ainda depende da escolha e das credenciais do provedor.

## Links

- Aplicação pública: https://prisma-carteira.vercel.app
- Saúde da aplicação: https://prisma-carteira.vercel.app/api/health
- Repositório público: https://github.com/fushigurotoji1399-hub/prisma-carteira
- CI público: https://github.com/fushigurotoji1399-hub/prisma-carteira/actions
- Especificação: [SPEC.md](SPEC.md)
- Briefing da marca: [BRIEFING-MARCA.md](BRIEFING-MARCA.md)
- Arquitetura de pagamentos: [ARQUITETURA-PAGAMENTOS.md](ARQUITETURA-PAGAMENTOS.md)
- Relatório de defesa: [RELATORIO-DEFESA.md](RELATORIO-DEFESA.md)
- Dossiê da engenharia reversa: [DOSSIER-RE.md](DOSSIER-RE.md)

## O que está implementado

- cadastro por telefone, CPF, nome e senha com `scrypt`;
- captura persistente de `pid`/agência;
- sessão revogável e isolamento de dados por usuário;
- depósito PIX simulado com QR, BR Code e expiração;
- webhook HMAC com janela de timestamp e idempotência;
- ledger de dupla entrada e saldo derivado;
- saque com hold, confirmação, rejeição e devolução integral;
- extrato com valores, horários e estados;
- SQLite local e PostgreSQL em produção;
- cabeçalhos CSP, CI no GitHub e smoke ponta a ponta contra URL pública.

## Estrutura

```text
.
├── SPEC.md
├── BRIEFING-MARCA.md
├── ARQUITETURA-PAGAMENTOS.md
├── RELATORIO-DEFESA.md
├── DOSSIER-RE.md
└── prototipo
    ├── api
    ├── public
    ├── scripts
    └── test
```

## Executar localmente

Requer Node.js 22.5 ou superior.

```powershell
cd prototipo
npm ci
npm test
npm start
```

Acesse `http://localhost:3000`. O banco local é SQLite e fica em `prototipo/.data`.

## Verificar

```powershell
cd prototipo
npm run check
npm test
npm run test:postgres
```

O teste PostgreSQL usa `TEST_POSTGRES_URL` ou `DATABASE_URL`. O CI cria um serviço PostgreSQL
efêmero e executa a suíte automaticamente.

## Homologar uma URL publicada

```powershell
cd prototipo
npm run smoke:live -- https://prisma-carteira.vercel.app
```

O smoke cria uma conta descartável, gera depósito, simula o webhook, verifica idempotência, saca,
confirma o saque e valida o saldo final. Cada execução deixa uma conta de teste no banco.

## Limites da homologação

- O QR Code usa um BR Code demonstrativo, não um PSP real.
- A simulação de pagamento fica pública para permitir o teste de terceiros.
- O saque é confirmado pelo próprio cliente para facilitar a demonstração.
- Rate limit distribuído, KYC, antifraude, conciliação e painel operacional são a próxima camada.
- PRISMA é o nome provisório até busca de anterioridade e aprovação formal.

## Deploy

O projeto Vercel usa a raiz `prototipo`, função catch-all em `api/[...path].js` e PostgreSQL Neon.
Segredos ficam somente nas variáveis de ambiente da Vercel. Nenhum valor secreto pertence ao Git.
