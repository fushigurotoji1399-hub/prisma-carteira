# Briefing de marca — PRISMA

**Estado:** nome provisório, sujeito a aprovação e registro  
**Categoria:** carteira PIX para entretenimento e apostas  
**Mercado:** Brasil, mobile-first, público 21+  
**Princípio:** clareza de dinheiro, não espetáculo de cassino

## 1. Contexto

Existe uma base de clientes captada pela agência. O desafio é migrar essa audiência para uma casa
própria sem perder confiança no caminho. A marca não precisa parecer maior que o produto; precisa
parecer segura justamente nos momentos em que dinheiro entra, fica parado e sai.

O 07OK8 serve como benchmark funcional. A nova marca deve ter vocabulário, cor, tipografia e gestos
próprios.

## 2. Verdade da marca

**Essência:** transformar um processo opaco em algo visível.  
**Símbolo:** um prisma separa luz em partes legíveis; a plataforma separa depósito, saldo, análise e
PIX em estados claros.  
**Promessa:** “Seu dinheiro, sem névoa.”  
**Promessa funcional:** “Ganhou, cai no PIX.”  
**Prova:** status à vista, prazo exposto, comprovante e suporte com contexto.

## 3. Posicionamento

Para o jogador brasileiro que já usa PIX, mas desconfia de saque atrasado, PRISMA é a carteira que
mostra cada etapa antes de pedir confiança. Diferente de casas que escondem regras atrás de neon e
bônus, PRISMA trata clareza como parte do produto.

### Pilares

1. **Visível:** estado, prazo e comprovante.
2. **Direto:** uma decisão por tela.
3. **Quente:** brasileiro sem informalidade forçada.
4. **Contido:** celebra o resultado, não cada clique.

### Anti-posicionamento

- banco frio e corporativo;
- cassino neon genérico;
- “VIP” em toda frase;
- bônus com regra escondida;
- cópia cromática ou estrutural do OK8.

## 4. Público

**Primário:** jogador mobile, 21–45 anos, já habituado a PIX, entra por indicação e decide em poucos
segundos se confia.

**Secundário:** agência parceira, que precisa de link rastreável, material simples e leitura rápida da
atribuição.

**Terciário:** suporte e operação, que precisam localizar pedido, status e histórico sem ambiguidade.

## 5. Arquétipo

**O Guia Lúcido.** Não é o mágico que promete prêmio, nem o banco que explica tudo. É quem ilumina o
caminho e aponta o próximo passo.

Traços: preciso, caloroso, transparente, adulto, calmo.  
Sombra a evitar: frieza técnica, excesso de instrução, tom de manual.

## 6. Voz

### Princípios

- presente e voz ativa;
- frase curta;
- resultado antes de mecanismo;
- status com nome humano e prazo;
- regra junto do benefício.

### Exemplos

| Contexto | Escrever | Evitar |
|---|---|---|
| Hero | “Seu PIX, do início ao comprovante.” | “A melhor plataforma do Brasil!!” |
| Saque | “Em análise. Prazo: até 30 min.” | “Processando…” |
| Erro | “Saldo insuficiente. Faltam R$ 12,00.” | “Operação inválida.” |
| Sucesso | “Pago. Comprovante disponível.” | “Parabéns, você é VIP!” |
| Convite | “Convite do agente 466582068 reconhecido.” | “Indicação aplicada.” |

### Léxico

Usar: saldo livre, pedido, prazo, análise, comprovante, chave PIX.  
Evitar: créditos, wallet, cashout, request, processing, “instantâneo” sem prova.

## 7. Nome e arquitetura

PRISMA é curto, pronunciável e independente do universo de aposta. O nome precisa passar por busca de
marca e domínio antes de se tornar definitivo.

Arquitetura de produto:

- **PRISMA** — marca mãe;
- **PRISMA PIX** — assinatura funcional da carteira;
- **PRISMA Agências** — portal de indicação;
- **PRISMA Ajuda** — suporte e central de confiança.

## 8. Identidade visual

### Direção

Fundo grafite quente, superfícies de papel mineral e um acento coral luminoso. O prisma aparece como
geometria de refração, não como ilustração literal em todas as telas.

### Paleta

| Token | Hex | Uso |
|---|---|---|
| `--ink-950` | `#120e14` | fundo principal |
| `--ink-900` | `#1e1822` | superfície |
| `--ink-800` | `#2a2130` | superfície elevada |
| `--paper` | `#f6eef2` | texto |
| `--muted` | `#aa96a5` | texto secundário |
| `--coral` | `#ff5a3c` | ação principal |
| `--amber` | `#ffb13c` | refração e destaque |
| `--mint` | `#3ecf8e` | sucesso |
| `--danger` | `#ff5971` | erro |

A cor nunca é o único indicador de estado. Todo status tem ícone ou texto.

### Tipografia

- texto: sans humanista com boa legibilidade em 14–16 px;
- números: mesma família, peso alto e `font-variant-numeric: tabular-nums`;
- display: peso 700–800, caixa alta curta apenas na marca e nos valores.

Tamanho mínimo de corpo: 14 px. Botão e campo: 16 px para evitar zoom no iOS.

### Logotipo

Prisma triangular formado por três lâminas, com uma aresta coral e duas âmbar. Deve funcionar em 16 px
(favicon), 32 px (app), monocromático e fundo claro. A palavra PRISMA usa tracking de 0,12 em.

### Forma e movimento

- raios de 12–18 px;
- bordas finas com contraste discreto;
- entrada de valor com elevação curta;
- transição de estado por refração de cor, 180–240 ms;
- respeito a `prefers-reduced-motion`.

## 9. Interface

### Regras

- uma ação primária por tela;
- saldo e status acima da dobra;
- QR e chave PIX com cópia explícita;
- prazo e próximo passo sempre visíveis;
- extrato com valor, horário e recibo;
- navegação inferior com no máximo três destinos;
- foco de teclado e contraste AA.

### Assinatura

O card de saldo é o objeto central. Uma faixa de refração indica o estado do dinheiro: repouso,
entrada, análise e pago. O restante da tela permanece quieto.

## 10. Aquisição por agência

O link contém `pid` e `fromPage`. A marca trata a indicação como contexto, não como anúncio:

> “Convite do agente 466582068 reconhecido. Ele fica vinculado à sua conta.”

Regras:

- nunca perder o `pid` ao navegar ou recarregar;
- mostrar o vínculo antes do cadastro;
- não prometer comissão ao jogador sem regra;
- material de agência usa a mesma paleta e uma frase por peça.

## 11. Conteúdo de confiança

- “Saque com status e comprovante.”
- “Saldo livre sempre à vista.”
- “Regra do bônus junto do valor.”
- “Atendimento com número do pedido.”
- “Seus dados e sua chave PIX ficam na sua conta.”

Cada frase precisa ter implementação correspondente. Não usar prova social sem fonte.

## 12. Métricas

- conclusão de cadastro por origem;
- tempo até primeiro depósito;
- taxa de conclusão de saque;
- reclamações de atraso por 1.000 saques;
- NPS de suporte;
- retenção D7 por coorte de agência.

## 13. Governança

### Aprovações necessárias

1. nome e domínio;
2. busca de anterioridade;
3. logotipo final;
4. paleta e tipografia licenciadas;
5. persona e horário do suporte;
6. licença e selo regulatório exibidos.

### Guardrails

- não usar o nome OK8 como parte da marca;
- não reutilizar ilustrações do alvo;
- não prometer prazo sem medir;
- não publicar bônus sem regra e vigência;
- revisar contraste e leitura em 320 px antes de cada release.

## 14. Entregáveis do sistema de marca

- logotipo horizontal e símbolo;
- favicon e ícone PWA;
- tokens claro/escuro;
- biblioteca de botões, campos, cards, status e extrato;
- kit de convite de agência;
- guia de tom;
- modelos de comprovante e erro;
- assinatura de suporte.
