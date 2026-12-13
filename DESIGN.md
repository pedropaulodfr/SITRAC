---
name: SITRAC
colors:
  background: '#f1f6f5'
  surface: '#ffffff'
  surface-container: '#e6efed'
  on-background: '#0f2f2c'
  on-surface: '#0f2f2c'
  on-surface-variant: '#3d5955'
  on-surface-muted: '#587571'
  outline: '#8fada8'
  outline-variant: '#d2e0dd'
  primary: '#0f766e'
  on-primary: '#ffffff'
  primary-hover: '#0b625b'
  primary-pressed: '#094d48'
  primary-container: '#d6ede9'
  on-primary-container: '#0b625b'
  focus-ring: '#1a56db'
  error: '#b42318'
  error-hover: '#912018'
  error-container: '#fdecea'
  warning: '#7a4a00'
  warning-container: '#fff4d6'
  warning-outline: '#e5b64a'
  success: '#14532d'
  success-container: '#e0f5e7'
  info: '#0b4a6f'
  info-container: '#e1f0fa'
  status-pending: '#7a4a00'
  status-pending-container: '#fff1cc'
  status-site: '#0b4a6f'
  status-site-container: '#dbeefb'
  status-transit: '#0b5560'
  status-transit-container: '#d3f3f5'
  status-done: '#14532d'
  status-done-container: '#dcf3e3'
  status-divergence: '#8a3200'
  status-divergence-container: '#ffe6d2'
  status-unfit: '#5c3a14'
  status-unfit-container: '#efe4d6'
  status-refused: '#8f1f17'
  status-refused-container: '#fde0de'
  demo-banner: '#3b2f00'
  on-demo-banner: '#fff4c2'
typography:
  display-stencil:
    fontFamily: Big Shoulders Stencil Display
    fontSize: 36px
    fontWeight: '800'
    lineHeight: 41px
    letterSpacing: 0.08em
  wordmark:
    fontFamily: Big Shoulders Stencil Display
    fontSize: 28px
    fontWeight: '800'
    lineHeight: 28px
    letterSpacing: 0.06em
  headline-lg:
    fontFamily: Fira Sans
    fontSize: 28px
    fontWeight: '700'
    lineHeight: 34px
    letterSpacing: -0.01em
  headline-md:
    fontFamily: Fira Sans
    fontSize: 22px
    fontWeight: '700'
    lineHeight: 26px
    letterSpacing: -0.01em
  headline-sm:
    fontFamily: Fira Sans
    fontSize: 18px
    fontWeight: '700'
    lineHeight: 22px
    letterSpacing: -0.01em
  body-base:
    fontFamily: Fira Sans
    fontSize: 16px
    fontWeight: '400'
    lineHeight: 25px
    letterSpacing: '0'
  body-strong:
    fontFamily: Fira Sans
    fontSize: 16px
    fontWeight: '600'
    lineHeight: 25px
    letterSpacing: '0'
  label:
    fontFamily: Fira Sans
    fontSize: 15px
    fontWeight: '600'
    lineHeight: 23px
    letterSpacing: '0'
  caption:
    fontFamily: Fira Sans
    fontSize: 13px
    fontWeight: '600'
    lineHeight: 20px
    letterSpacing: '0'
  data:
    fontFamily: Fira Code
    fontSize: 16px
    fontWeight: '500'
    lineHeight: 25px
    letterSpacing: 0.02em
rounded:
  sm: 0.375rem
  DEFAULT: 0.5rem
  lg: 0.75rem
  full: 999px
spacing:
  unit: 4px
  xs: 4px
  sm: 8px
  md: 12px
  lg: 16px
  xl: 24px
  2xl: 32px
  3xl: 48px
  4xl: 64px
  control-height: 46px
  header-height: 60px
  tabbar-height: 68px
  nav-width: 248px
  page-max: 1152px
  page-max-narrow: 736px
  page-max-form: 864px
---

# Design System: SITRAC

**Sistema Integrado de Transporte e Controle de Caçambas** — "Sua operação sob controle."
Documento extraído do **código-fonte** do frontend (`web/src/styles/tokens.css`, `base.css`, `layout.css`, `components.css`, `pages.css` e
`web/src/components/`), **sem renderizar o Stitch**. Quando este texto e o código divergirem, vale o código. Fonte e justificativas das decisões:
[`design-system/MASTER.md`](design-system/MASTER.md).

## 1. Tema visual e atmosfera (Visual Theme & Atmosphere)

O SITRAC é uma **ferramenta de trabalho, não uma página de venda**. A direção se chama **"caçamba pintada"**: um fundo claro, esverdeado e frio,
quase sem decoração, onde um único **teal de marca** marca as ações e a navegação, como a tinta de uma caçamba num pátio. A pessoa que usa abre o
app para fazer uma tarefa (emitir uma CTR, mandar ou retirar uma caçamba, conferir uma situação), muitas vezes **ao ar livre, no celular, sob sol**, e com
pouca familiaridade com tecnologia. Por isso o contraste é alto, os alvos de toque são grandes (a altura mínima de controle é de 46 px), os textos são curtos e em
português simples, e **nenhuma informação depende só de cor**: cada situação da CTR traz um ícone e uma palavra.

A superfície é **plana e disciplinada**: cartões brancos com borda de 1 px, uma única sombra no projeto (só para menus flutuantes), nenhum gradiente,
nenhum vidro, nenhuma animação de entrada em seções. O movimento existe só para responder ao toque (encolher 2% ao pressionar, 140 ms) e é desligado quando o
sistema pede menos movimento. A tipografia estêncil aparece **apenas onde há "chapa"**: o nome SITRAC e o número da CTR, como a numeração pintada
numa caçamba. Em ambiente de demonstração (RCC simulado), uma **faixa âmbar escura permanente** no topo avisa que os dados são fictícios.

Não existe modo escuro (`color-scheme: light`): não foi pedido, e o uso ao sol favorece o claro.

## 2. Paleta de cores e papéis (Color Palette & Roles)

### Base (Primary Foundation)

- **Névoa de Pinho** (`#f1f6f5`) — fundo de todas as telas: um cinza muito claro com um toque verde-azulado.
- **Branco de Chapa** (`#ffffff`) — cartões, campos, barra inferior e cabeçalho.
- **Verde-Musgo Claro** (`#e6efed`) — trilho de navegação do computador, fundos de pressionado e de passagem do mouse, áreas secundárias.
- **Fio Claro** (`#d2e0dd`) — bordas de 1 px de cartões e divisores. **Fio Forte** (`#8fada8`) — bordas dos campos e da barra inferior (1,5 px nos campos).

### Ação e interação (Accent & Interactive)

- **Teal Caçamba** (`#0f766e`) — a cor da marca: botão primário, nome da marca, item ativo, bordas e texto do botão secundário. Texto branco sobre ele: 5,5:1.
  Estados: passar o mouse `#0b625b`, pressionado `#094d48`, fundo suave (botão secundário em hover, item ativo da navegação) `#d6ede9`.
- **Azul de Foco** (`#1a56db`) — **só** o anel de foco do teclado (borda azul + halo de 3 px a 28% de opacidade). É propositalmente outra cor, para o foco nunca se
  confundir com o teal da marca nem com o estado "ativo".

### Texto e hierarquia (Typography & Text Hierarchy)

- **Tinta Verde-Petróleo** (`#0f2f2c`) — texto principal e títulos (13:1 sobre o fundo).
- **Grafite Esverdeado** (`#3d5955`) — texto secundário, subtítulos, dicas de campo (6,4:1).
- **Cinza-Pinho** (`#587571`) — texto de apoio mais discreto: "opcional", marcador de campo (placeholder).

### Estados funcionais (Functional States)

| Papel | Texto/ícone | Fundo | Observação |
|---|---|---|---|
| Erro | `#b42318` (hover `#912018`) | `#fdecea` | botão destrutivo é cheio, com texto branco |
| Atenção | `#7a4a00` | `#fff4d6` (borda `#e5b64a`) | também usado em "resultado incerto" |
| Sucesso | `#14532d` | `#e0f5e7` | |
| Informação | `#0b4a6f` | `#e1f0fa` | |
| Ambiente de demonstração | `#fff4c2` | `#3b2f00` | faixa permanente no topo quando o RCC é simulado |

### Situações da CTR (sempre ícone + texto, pílula de 999 px)

| Código RCC | Situação | Ícone | Fundo | Texto |
|---|---|---|---|---|
| 00 | Pendente de envio | relógio | `#fff1cc` | `#7a4a00` |
| 01 | Em obra | capacete | `#dbeefb` | `#0b4a6f` |
| 02 | Em trânsito | caminhão | `#d3f3f5` | `#0b5560` |
| 03 | Baixada sem divergência | círculo com visto | `#dcf3e3` | `#14532d` |
| 04 | Baixada com divergência | triângulo de alerta | `#ffe6d2` | `#8a3200` |
| 05 | Baixada com inservível | caixa riscada | `#efe4d6` | `#5c3a14` |
| 06 | Recusada | círculo com X | `#fde0de` | `#8f1f17` |

Todas as combinações de texto sobre fundo têm pelo menos 5:1 de contraste.

## 3. Regras de tipografia (Typography Rules)

Três famílias, todas **hospedadas no próprio app** (nada é baixado de terceiros):

- **Fira Sans** (400, 500, 600, 700) — toda a interface. Uma humanista de aberturas generosas e boa leitura em tamanho pequeno ao sol.
- **Fira Code** (400, 500) — o que é dado e precisa alinhar: número da CTR, placa, volume, código de retorno do RCC.
- **Big Shoulders Stencil Display** (800) — condensada e vazada como a numeração pintada numa caçamba. **Só** no nome SITRAC (28 px, espaçamento 0,06 em)
  e na chapa do número da CTR (36 px, espaçamento 0,08 em, letras claras sobre fundo `#0f2f2c`). Nunca em texto corrido.

### Hierarquia e pesos (Hierarchy & Weights)

| Papel | Tamanho | Peso | Entrelinha | Observação |
|---|---|---|---|---|
| Título da tela (h1) | 28 px | 700 | 1,2 | um por tela; `text-wrap: balance` |
| Seção (h2) | 22 px | 700 | 1,2 | |
| Subseção (h3) | 18 px | 700 | 1,2 | |
| Corpo | 16 px | 400 | 1,55 | mínimo no celular; `text-wrap: pretty` |
| Rótulo de campo | 15 px | 600 | 1,55 | sempre visível, acima do campo |
| Dica / apoio | 15 px | 400 | 1,55 | cor Grafite Esverdeado |
| Chip, aba inferior | 13 px | 600–700 | 1,3 | |

### Princípios de espaçamento do texto (Spacing Principles)

Títulos com espaçamento ligeiramente fechado (−0,01 em); o corpo respira com 1,55. Subtítulos de página limitados a 60 caracteres por linha e textos de
estado vazio a 52. Frases curtas, caixa de frase, mesmo nome para a mesma ação em todo o fluxo ("Emitir" gera "CTR emitida").

## 4. Estilo dos componentes (Component Stylings)

### Botões

Altura mínima **46 px**, raio **8 px**, borda de 1,5 px, texto de 16 px em peso 600, ícone de linha à esquerda (Lucide). Variantes:
**primário** (teal cheio, texto branco), **secundário** (branco com borda e texto teal), **discreto** (sem fundo, texto da tinta), **destrutivo** (vermelho cheio).
Ao pressionar, encolhe para 98% em 140 ms (`ease-out`); o hover só existe com mouse (`(hover: hover) and (pointer: fine)`); desabilitado fica com 55% de opacidade.
Nunca se usa `transition: all`.

### Cartões e contêineres

- **Superfície**: branca, borda de 1 px `#d2e0dd`, raio de 12 px, respiro interno de 24 px. Sem sombra.
- **Linha de lista clicável** (CTRs, obras): linhas separadas por filete de 1 px; ao tocar, encolhe levemente (97–99%).
- **Cartão de situação do painel**: número grande à direita, ícone da situação num círculo colorido à esquerda, nome em negrito; é um link para a lista filtrada.
- **Avisos**: caixa com borda de 1,5 px, ícone, título, texto e, quando vem do RCC, um bloco discreto com o **código e o texto oficiais**; variantes informação, atenção, erro, sucesso e "resultado incerto".

### Navegação

- **Celular e tablet** (até 1023 px): **barra inferior fixa** de 68 px com 5 itens (Painel, CTRs, Emitir CTR, Caçambas, Conta), ícone sobre rótulo de 13 px; o item atual ganha fundo `#d6ede9` e texto `#0b625b`; respeita a área segura do aparelho.
- **Computador** (a partir de 1024 px): **trilho lateral** fixo de 248 px, fundo Verde-Musgo Claro, ícone + rótulo; a barra inferior some.
- **Cabeçalho** fixo de 60 px em todas as larguras: marca (quadrado teal arredondado com ícone de caçamba + nome em estêncil), prefeitura e tipo de acesso ("transportadora"), botão de sair.

### Campos e formulários

Altura mínima 46 px, borda de 1,5 px `#8fada8`, raio de 8 px, **texto de 16 px** (o iOS não dá zoom ao focar). Foco: borda azul + halo de 3 px. Rótulo sempre visível
acima, dica abaixo, e **erro logo abaixo do campo com ícone e texto** (nunca só cor). Opções (rádio e caixa de seleção) vivem dentro de um **cartão-rótulo inteiro clicável**
(51 px ou mais de altura), não na bolinha de 20 px. Listas longas têm busca: na primeira tela, "Procurar prefeitura" filtra a lista; escolhas com muitas opções (como o destino do basculante) usam um combobox com contador de resultados e estado vazio.

### Componentes de domínio

- **Chip de situação**: pílula com ícone de 14 px + texto, nas cores da tabela da seção 2.
- **Carimbo de consulta**: "Consultado no RCC às 20:59" + botão "Atualizar", presente em toda tela com dado operacional (nunca mostrar dado velho como atual).
- **Tela de conferência**: antes de qualquer escrita no RCC, resumo dos dados em linguagem simples ("Estes dados vão para o RCC. Depois de enviados, só o RCC pode alterá-los."), com "Voltar e corrigir" e o botão da ação ("Conferir os dados" leva até ela).
- **Resultado da operação**: aviso verde com o resumo e, abaixo, "Conferido no RCC" (verde) ou "Ainda não conferido no RCC" (âmbar); **recusa** em vermelho, com o código e o texto oficiais; **resultado incerto** em âmbar, com "Conferir na lista de CTRs" como ação principal (repetir o envio só aparece como ação destrutiva secundária).
- **Chapa da CTR**: o número em estêncil de 36 px, claro sobre `#0f2f2c`, raio de 6 px.

## 5. Princípios de layout (Layout Principles)

### Grade e estrutura (Grid & Structure)

Mobile primeiro (consultas `min-width`). Conteúdo numa coluna de largura máxima **1152 px** (telas de lista e painel), **864 px** (formulários) ou **736 px**
(telas estreitas, como conta). Grades de 2 colunas a partir de 640 px, de 3 em listas de cartões; no painel, a área de acompanhamento passa para 2 colunas
(3fr/4fr) só em telas de 1440 px ou mais. Pontos de quebra: 640 px, 768 px, 832 px, 1024 px, 1440 px.

### Estratégia de espaço em branco (Whitespace Strategy)

Escala de **base 4 px**: 4, 8, 12, 16, 24, 32, 48, 64. Margem lateral de 16 px no celular e de 32 px a partir de 1024 px; entre blocos 24 px; o conteúdo do celular reserva
altura para a barra inferior mais a área segura. Densidade **média**: uma tarefa principal por tela, com blocos separados por espaço, não por decoração.

### Alinhamento e equilíbrio (Alignment & Visual Balance)

Tudo alinhado à esquerda, com títulos curtos; números de painel alinhados à direita do cartão. Um título principal por tela, sempre na primeira posição do conteúdo.

### Comportamento responsivo e toque (Responsive Behavior & Touch)

- Alvos de toque de **44 px ou mais** (controles de 46 px; a barra inferior tem 68 px), com espaço entre eles.
- Nenhuma rolagem horizontal em 360 px (verificado em todas as telas).
- Altura de tela em `dvh`; margens de segurança do entalhe com `env(safe-area-inset-*)` e `viewport-fit=cover`.
- Realce de toque do navegador desligado e substituído por feedback próprio (`:active`); puxar para recarregar desligado (`overscroll-behavior`).
- `prefers-reduced-motion` respeitado: nenhuma animação nem transição relevante.

**Não observado / desconhecido:** comportamento do teclado virtual do Android com a barra inferior fixa (decisão registrada: manter o padrão do navegador), e qualquer aparência
em modo escuro (não existe).

## 6. Notas para gerar telas no Stitch (Design System Notes for Stitch Generation)

### Linguagem a usar

"Ferramenta de trabalho clara e plana, em tons de verde-petróleo e teal, de alto contraste e com alvos de toque grandes, para pessoas que usam no celular ao ar livre. Cartões brancos
de borda fina sobre fundo verde-acinzentado muito claro, ícones de linha, sem sombras, sem gradientes. Texto em português simples e direto, em caixa de frase. Números e placas em fonte
monoespaçada; o nome da marca e o número da CTR em letras estêncil condensadas."

### Referências de cor

Névoa de Pinho `#f1f6f5` (fundo) · Branco de Chapa `#ffffff` (superfícies) · Tinta Verde-Petróleo `#0f2f2c` (texto) · Grafite Esverdeado `#3d5955` (texto secundário) ·
Teal Caçamba `#0f766e` (ação) · Azul de Foco `#1a56db` (só foco) · e as sete cores de situação da tabela da seção 2.

### Exemplos de pedido (prompts)

1. *"Painel de uma transportadora de caçambas no celular: título 'Painel', carimbo 'Consultado no RCC às 20:59 · Atualizar', quatro botões de ação (Emitir CTR em teal cheio; Enviar caçamba, Retirar caçamba e
   Ver as CTRs com borda teal), depois cartões brancos de situação com ícone em círculo colorido, nome em negrito e o número grande à direita. Barra inferior fixa com 5 abas."*
2. *"Formulário 'Enviar caçamba para a obra' em coluna única: rótulos de 15 px em negrito sobre campos de 46 px de altura com borda cinza-verde, dica em grafite abaixo do rótulo, botão primário teal 'Conferir os dados' no
   fim da página, e um aviso informativo azul-claro no topo."*
3. *"Detalhe de uma CTR: chapa com o número em letras estêncil claras sobre fundo verde-petróleo, chip de situação 'Em obra' (capacete, azul-claro), lista de dados com rótulos em grafite e valores em fonte monoespaçada,
   e o botão 'Abrir a ficha da CTR'."*

### Iteração incremental

Mude **uma coisa por vez** e preserve: altura de controle de 46 px, raio de 8 px, o teal como única cor de ação, ícone + texto em toda situação e o carimbo de consulta nas telas com dado do RCC. Peça variações só de **layout**
(ordem dos blocos, densidade da lista) antes de variações de cor. Não peça sombras, gradientes, vidro ou animações de entrada: são evitados de propósito.
