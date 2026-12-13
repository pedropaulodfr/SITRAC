# Design system do SITRAC

Fonte de verdade visual do SITRAC. Os valores abaixo vêm de [`web/src/styles/tokens.css`](../web/src/styles/tokens.css) e dos componentes em `web/src/components/`; se o código e este arquivo divergirem, vale o código e este arquivo deve ser corrigido.

Contexto do produto (quem usa, o que importa): [`PRODUCT.md`](../PRODUCT.md). Como cada skill de design foi usada: [`docs/design/skills.md`](../docs/design/skills.md).

## Direção

**"Caçamba pintada".** Uma ferramenta de trabalho, não uma página de venda.

- **Modo Operate.** A pessoa abre o SITRAC para fazer uma tarefa (emitir, enviar, retirar, conferir), muitas vezes ao ar livre, no celular, com pouca familiaridade com tecnologia. Legibilidade, previsibilidade e clareza vêm antes de impressionar.
- **Claro e de alto contraste**, legível sob sol. Sem modo escuro por ora (`color-scheme: light`): não faz parte do escopo pedido.
- **Um teal de marca** (`--brand`) para ação e navegação; o resto é neutro esverdeado. Cor nunca é o único sinal: toda situação de CTR leva **ícone + texto**.
- **Estêncil só onde há "chapa"**: o nome SITRAC e o número da CTR (como a numeração pintada numa caçamba). Nunca em texto corrido.
- **Sem decoração**: cartões planos com borda de 1 px, uma única sombra (só para menus flutuantes), sem gradiente, sem vidro, sem animação de entrada em seções.

## Cor

| Papel | Token | Valor | Observação |
|---|---|---|---|
| Fundo | `--bg` | `#f1f6f5` | |
| Superfície | `--surface` / `--surface-2` | `#ffffff` / `#e6efed` | cartões / áreas rebaixadas |
| Texto | `--ink` | `#0f2f2c` | 13:1 sobre o fundo |
| Texto secundário | `--ink-2` | `#3d5955` | 6,4:1 |
| Texto terciário | `--ink-3` | `#587571` | só para apoio; nunca para informação essencial |
| Bordas | `--line` / `--line-strong` | `#d2e0dd` / `#8fada8` | |
| Marca e ação | `--brand` | `#0f766e` | botão primário: branco sobre teal, 5,5:1 |
| Marca, hover / pressionado | `--brand-hover` / `--brand-press` | `#0b625b` / `#094d48` | `--brand-hover` também é a cor do rótulo da aba ativa (5,9:1 sobre `--brand-soft`) |
| Fundo suave da marca | `--brand-soft` | `#d6ede9` | |
| Foco | `--focus` | `#1a56db` | azul, de propósito: se distingue do teal da marca |
| Perigo | `--danger` (+ hover, soft) | `#b42318` | exclusão, recusa, erro |
| Aviso | `--warn-ink` / `--warn-soft` / `--warn-line` | `#7a4a00` / `#fff4d6` / `#e5b64a` | resultado incerto, dados possivelmente velhos |
| Sucesso | `--ok-ink` / `--ok-soft` | `#14532d` / `#e0f5e7` | |
| Informação | `--info-ink` / `--info-soft` | `#0b4a6f` / `#e1f0fa` | |

### Situações da CTR

Sete situações oficiais do RCC, cada uma com fundo/texto próprios (texto sobre fundo ≥ 5:1) **e um ícone** (`web/src/components/status.tsx`):

| Código | Situação (texto do RCC) | Tokens |
|---|---|---|
| 00 | Pendente de envio | `--st-pending-*` |
| 01 | Em obra | `--st-site-*` |
| 02 | Em trânsito | `--st-transit-*` |
| 03 | Baixada sem divergência | `--st-done-*` |
| 04 | Baixada com divergência | `--st-warn-*` |
| 05 | Baixada com inservível | `--st-unfit-*` |
| 06 | Recusada | `--st-refused-*` |

## Tipografia

| Uso | Fonte | Pesos |
|---|---|---|
| Interface e texto | **Fira Sans** | 400, 500, 600, 700 |
| Dados (números de CTR, placas, volumes, horários) | **Fira Code** | 400, 500 |
| Nome da marca e "chapa" da CTR | **Big Shoulders Stencil Display** | 800 |

Todas **hospedadas no próprio app** (`@fontsource`, sem CDN): a política de segurança (CSP) só aceita fontes do próprio domínio e o app não faz pedidos a terceiros.

Escala: `0,8125 / 0,9375 / 1 / 1,125 / 1,375 / 1,75 / 2,25 rem` (`--fs-xs` a `--fs-3xl`). Campos de formulário têm sempre 16 px (evita o zoom automático do iPhone ao focar). Texto corrido é limitado a 52–60 caracteres por linha.

## Espaço, forma e movimento

- **Espaço** em múltiplos de 4 px: `--s-1` (4) a `--s-8` (64).
- **Raios**: 6, 8 e 12 px. Sem cantos totalmente arredondados em cartões.
- **Altura de controle**: `--control-h` = 46 px; alvos de toque nunca abaixo de 44 px (verificado por teste automático no celular).
- **Elevação**: só `--shadow-pop`, em menus flutuantes (lista de prefeituras, listas suspensas). Cartões são planos.
- **Movimento**: 140 ms (resposta) e 200 ms (mudança de estado), curva `ease-out` forte (`cubic-bezier(0.22, 1, 0.36, 1)`). Só `transform`, `opacity` e cor. Efeitos de *hover* ficam em `@media (hover: hover) and (pointer: fine)`, para não "grudarem" no toque. `prefers-reduced-motion` desliga tudo. Nada anima em ação de teclado.

## Layout

Mobile primeiro. Pontos de quebra: `40rem` (640 px), `48rem` (768 px), `64rem` (1024 px), `90rem` (1440 px).

- **Celular**: topo de 60 px e **barra de abas fixa embaixo** (Painel, CTRs, Emitir CTR, Caçambas, Conta), com respeito à área segura do aparelho. "Caçambas em obra" fica fora da barra e é alcançada pelo painel e pelo menu Caçambas.
- **Tablet e computador**: menu lateral de 248 px com todos os itens.
- Largura de conteúdo limitada; formulários em coluna única, com **rótulo sempre visível** acima do campo (nunca só *placeholder*).

## Componentes

| Componente | Arquivo | Regras |
|---|---|---|
| `Button`, `LinkButton`, `BackLink` | `components/ui.tsx` | Verbo + objeto ("Emitir a CTR no RCC"). Primário só um por tela. Desativa e mostra "carregando" durante a chamada. |
| `Field` | `components/ui.tsx` | Rótulo, ajuda e erro ligados ao campo (`aria-describedby`, `aria-invalid`). |
| `Combobox` | `components/combobox.tsx` | Busca da prefeitura (a lista vem do RCC, nada fixo no código). Teclado: setas, Enter, Esc. |
| `Notice`, `ErrorNotice` | `components/ui.tsx` | Info, aviso, perigo, sucesso. Erros usam `role="alert"`. Dizem **o que aconteceu e o que fazer**; trazem o texto oficial do RCC quando existe. |
| `Stamp` | `components/ui.tsx` | "Consultado no RCC às 14:32" + botão de atualizar. Dado operacional nunca aparece sem dizer de quando é. |
| `EmptyState`, `Skeleton*` | `components/ui.tsx` | Vazio convida a agir; carregando reserva o espaço (sem salto de layout). |
| `StatusChip` | `components/status.tsx` | Situação da CTR: ícone + texto + cor. |
| `ReviewScreen` | `components/write.tsx` | Tela de conferência **antes** de qualquer escrita no RCC. |
| `OperationResult` | `components/write.tsx` | Resultado de uma escrita: confirmado pelo RCC, recusado (texto oficial) ou **incerto** (manda conferir a lista antes de repetir). |
| `SimulatedBanner` | `components/shell.tsx` | Faixa fixa quando o servidor está ligado ao RCC simulado. Nada ali pode ser confundido com o RCC oficial. |

## Linguagem

Português do Brasil simples, frases curtas, caixa de frase. Mesmo nome para a mesma ação em todo o fluxo ("Emitir" gera "CTR emitida"). Termos técnicos (SOAP, CSRF, código de retorno) **não aparecem** para a pessoa; o código do RCC só aparece junto da resposta oficial ("Resposta oficial do RCC: código 02").

## Acessibilidade (conferida por teste automático)

WCAG 2.1 A e AA com axe-core nas telas públicas e em 17 rotas internas, nos três tamanhos de tela (computador 1280×800, tablet 768×1024, celular Pixel 7): contraste, nome acessível, um `h1` por tela, rótulos, ordem de foco, *skip link* ("Ir para o conteúdo"), foco visível (anel azul de 3 px, 2 px de afastamento), sem rolagem horizontal, alvos de 44 px no celular. Ver [`docs/testes.md`](../docs/testes.md).

---

## Como o gerador do skill *UI/UX Pro Max* entrou nisto

O skill foi consultado com `search.py --design-system` (saída bruta guardada em [`recomendacao-ui-ux-pro-max.md`](recomendacao-ui-ux-pro-max.md)). O que **foi aproveitado** e o que **foi descartado**, com o motivo:

| Recomendação do gerador | Decisão | Por quê |
|---|---|---|
| Fira Sans (corpo) + Fira Code (dados) | **Adotada** | Combina com um app de dados; ótima leitura de números (CTR, placa, volume). |
| Contraste mínimo 4,5:1, foco visível, ícones SVG (nada de emoji), alvos de 44 px, `prefers-reduced-motion`, sem rolagem horizontal | **Adotadas** | Já eram requisitos do produto; viraram testes automáticos. |
| Transições de 150–300 ms | **Adotada** (140/200 ms) | Sem `transition: all`: só as propriedades que mudam. |
| Paleta azul-marinho (`#0F172A`) com botão azul (`#0369A1`) | **Descartada** | É a paleta "genérica de B2B/finanças". O SITRAC usa um teal de marca e um **foco azul separado**, para o anel de foco não se confundir com a cor da ação. |
| Padrão "Minimal Single Column" (herói, três benefícios, botão central, rodapé) e estilo "Trust & Authority" (selos, carrossel de certificados) | **Descartados** | São padrões de página de venda. O SITRAC é um app de operação (modo Operate): sem herói, sem selos. |
| Sombras em cartões, elevação ao passar o mouse (`translateY`), `transition: all`, desfoque no fundo de modais | **Descartadas** | Cartões planos; o *hover* não move o layout e só existe com mouse; confirmações não usam modal com desfoque. |
| Anti-padrões: design "divertido", credenciais escondidas, gradientes roxo/rosa | **Respeitados** | |

O gerador **não conhece** o RCC, as situações da CTR nem a regra "nunca mostrar dado velho como atual"; essas decisões vêm do [`PRODUCT.md`](../PRODUCT.md) e da especificação do RCC.
