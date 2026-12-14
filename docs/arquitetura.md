# Arquitetura

O SITRAC é uma **camada de uso e de gestão** sobre o RCC / Coletas Online. O RCC continua sendo a fonte oficial dos dados e
quem processa as operações. O SITRAC **não tem banco de dados de CTRs** (só um Postgres de apoio com endereços públicos por CEP, uma lista de assinaturas em arquivo e o painel `/admin`; ver seção 9 de [`seguranca.md`](seguranca.md)), não guarda CTR e não duplica regra de negócio: tudo que
aparece vem de uma consulta ao RCC e tudo que é feito passa pelo RCC.

Diagramas (SVG/HTML autônomos, na pasta [`docs/diagramas/`](diagramas/README.md)): arquitetura geral, autenticação,
comunicação com o RCC, emissão de CTR e consulta de CTR.

## 1. Visão geral

```
 Navegador (React)  ──HTTPS──►  Servidor SITRAC (Fastify, BFF)  ──HTTPS/SOAP──►  RCC (ws.coletas.online)
  telas, formulários            sessão, CSRF, validação, cache,                   fonte da verdade
  sem nenhum segredo            idempotência, cliente SOAP                         (consulta e operações)
```

- O navegador **só** fala com o servidor do SITRAC (`/api/*`). Nunca com o RCC.
- O servidor guarda a sessão (em memória), valida tudo, fala SOAP com o RCC e devolve JSON em português simples.
- Uma única origem serve a interface e a API em produção (`SERVE_WEB`), o que permite cookie `SameSite=Strict` e CSP `'self'`.

## 2. Stack

| Camada | Tecnologia | Por quê |
|---|---|---|
| Servidor | Node 24 (≥ 22), TypeScript, **Fastify 5** | O RCC exige usuário e senha em cada chamada e responde XML: as credenciais não podem chegar ao navegador, então um servidor é obrigatório. Fastify é pequeno, rápido e tem *hooks* claros para cookie, limites e cabeçalhos. |
| SOAP | `fetch` + montagem de envelope própria + `fast-xml-parser` | O contrato é pequeno (21 operações no WSDL; 18 no catálogo do SITRAC, 8 de leitura e 10 de escrita, e as 3 restantes são do Destino Final) e tem peculiaridades (`xs:any`, ordem de parâmetros). Uma biblioteca SOAP genérica esconderia justamente o que precisa ser controlado. |
| Validação | **zod 4**, no pacote `shared/` | O mesmo esquema valida no servidor (a que vale) e na interface (resposta imediata). |
| Interface | **React 19**, Vite 8, react-router, TanStack Query, react-hook-form | Estado de servidor com cache e revalidação (TanStack Query), formulários grandes (react-hook-form). |
| Estilo | **CSS simples com tokens** (`web/src/styles/tokens.css`) e fontes locais (`@fontsource`) | Controle total do contraste, do foco e do toque; nenhuma dependência de estilo em execução; nenhuma fonte baixada de terceiros (a CSP é `'self'`). Avaliação do Astryx: ADR 0006. |
| Testes | **Vitest** (unidade/integração) e **Playwright** (navegador, 3 dispositivos) | Ver [`docs/testes.md`](testes.md). |
| Build | `tsup` (servidor), Vite (interface), `tsx` (desenvolvimento) | Um único pacote `npm`, sem *monorepo*. |

## 3. Estrutura de diretórios

```
SITRAC/
├─ server/src/
│  ├─ main.ts, app.ts, context.ts     inicialização, montagem do Fastify, contexto compartilhado
│  ├─ config/env.ts                   variáveis de ambiente validadas (falha fechado)
│  ├─ auth/                           crypto (AES-GCM, HKDF, HMAC), guard (CSRF/origem), session-store, login-throttle
│  ├─ routes/                         sessao.ts (login/saída), consultas.ts (leituras), operacoes.ts (escritas)
│  ├─ services/                       rcc-data.ts (cache), idempotency.ts, ctr-query.ts (busca/ordem/página)
│  ├─ cache/ttl-cache.ts              cache com TTL e "uma busca por vez"
│  ├─ rcc/                            TUDO que fala com o RCC
│  │  ├─ client.ts                    uma função por método do RCC
│  │  ├─ builders.ts                  entrada validada → parâmetros SOAP (escolhe o método, formata campos)
│  │  ├─ mappers.ts                   XML do RCC → DTOs do SITRAC (nada é perdido: o que não se conhece vai para `extras`)
│  │  ├─ codes.ts                     códigos de retorno POR MÉTODO + texto em linguagem simples
│  │  ├─ errors.ts, ficha-link.ts, factory.ts
│  │  └─ soap/                        methods.ts (catálogo conferido com o WSDL), envelope.ts, parse.ts, transport.ts
│  ├─ http/errors.ts                  qualquer erro → resposta padrão em português
│  └─ lib/semaphore.ts                limite de chamadas simultâneas ao RCC
├─ shared/                            contratos (zod), validadores, situações da CTR: usados por servidor E interface
├─ web/src/                           pages/, components/, api/ (cliente da API), state/session.tsx, lib/, styles/
├─ tools/                             mock-rcc/ (RCC simulado), rcc-smoke.ts (teste real), scan-secrets.ts, diagramas/
├─ e2e/                               Playwright: specs, support, playwright.config.ts
├─ docs/                              esta documentação, referência do RCC e diagramas
└─ design-system/                     recomendação de design e regras aplicadas (MASTER.md)
```

## 4. O cliente do RCC, por dentro

Uma chamada percorre sempre o mesmo caminho, e **cada etapa tem um único dono**:

```
rota ─► builders (escolhe método, formata) ─► envelope (ordem do WSDL, escapa) ─► transport (fila, tempo, HTTPS)
                                                                                         │
 mappers (DTO) ◄─ codes (código POR MÉTODO) ◄─ parse (XML seguro, <codigo>) ◄────────────┘
```

Regras que esse desenho garante (e que têm teste):

- **Nenhuma chamada inventada.** Os nomes, os tipos e a **ordem** dos parâmetros vêm de `methods.ts`, e um teste compara o catálogo com o WSDL oficial.
- **Cada método tem a sua própria tabela de códigos** (`codes.ts`). `04` significa coisas diferentes em `ConsultarCTR`, `SolicitaCTR` e `EnviaCacambaObra`; nunca se generaliza.
- **Código e texto oficiais acompanham todo erro de negócio.** Só as falhas de **login** os omitem (para não revelar se foi o usuário ou a senha).
- **Retentativa só em leitura** (uma vez, em queda de conexão ou 502/503/504). **Escrita nunca é repetida sozinha.**
- **Resultado incerto é incerto.** Se uma escrita estoura o tempo, cai depois do envio, recebe `99` ou um *Fault*, o cliente marca `uncertain` e a interface manda conferir a lista.
- **Fila de chamadas.** No máximo `RCC_MAX_CONCURRENCY` (8) simultâneas, com fila e tempo de espera; acima disso o usuário vê "muitas consultas ao mesmo tempo".

Detalhes do contrato real, divergências entre documentação e serviço (25 registradas) e métodos: [`docs/rcc/integracao.md`](rcc/integracao.md).

## 5. Fluxos

**Leitura (ex.: lista de CTRs).** `GET /api/ctrs?situacao=01` → `guard.requireSession` (cookie) → `RccData.ctrsPorSituacao` (cache de 30 s, uma busca por vez) → `RccClient.consultaCtrs` → SOAP → mapeado em DTO → busca/ordem/página sobre a lista (`ctr-query.ts`) → JSON com `obtidoEm`. O RCC não tem busca, ordem nem paginação; isso é feito sobre o que ele devolveu, sem inventar campo.

**Escrita (ex.: emitir CTR).** `POST /api/ctrs` → sessão + origem + CSRF → **validação zod** → `Idempotency-Key` obrigatória → `Idempotency.run` → `viaRcc` (decifra a senha só para a chamada) → `RccClient.solicitaCtr` → `00`? → invalida o cache operacional do transportador → **reconsulta a CTR no RCC** → resposta com código, mensagem oficial e a situação que o RCC informa agora. Se a senha deixou de valer no RCC, a sessão é encerrada e a pessoa é mandada entrar de novo.

**Login.** `POST /api/sessao/entrar` → origem + JSON → limite de tentativas (3 contadores) → `RccClient.verificarLogin` (`ListaClassificacao`) → sessão **nova**, senha cifrada, cookie → descarta o cache operacional do transportador. Detalhes: [`docs/seguranca.md`](seguranca.md).

## 6. Várias prefeituras, vários transportadores

- A **primeira tela** lista as prefeituras vindas de `ListaPrefeituras` (cache global de 15 min). Nenhuma lista é fixa no código.
- O **transportador** (*tenant*) é um HMAC de *prefeitura + usuário*. Sessão, cache, repetição segura e limites são indexados por ele. Há um teste de API e um de navegador provando que uma conta não enxerga as CTRs de outra.
- Não existe "usuário do SITRAC": quem decide quem pode entrar é o RCC.

## 7. O que o SITRAC deliberadamente não faz

- **Não tem banco de dados nem fila.** Persistir CTRs criaria uma segunda fonte de verdade; um cache de 30 s em memória basta para evitar repetição de consultas ([`docs/cache.md`](cache.md)).
- **Não filtra por período**, porque `ConsultaCTRs` só filtra por situação e por número. O painel mostra contagens por situação e o tempo em obra, sem série histórica.
- **Não exclui CTR** (ver ADR 0005).
- **Não escala para várias instâncias** sem trocar o armazenamento de sessão, cache, limites e repetição segura (seção 6.3 de `docs/seguranca.md`).

## 8. Decisões de arquitetura

| ADR | Decisão |
|---|---|
| [0001](adr/0001-servidor-intermediario-bff.md) | Servidor intermediário (BFF) entre navegador e RCC |
| [0002](adr/0002-sessao-em-memoria-senha-cifrada.md) | Sessão em memória, com a senha do RCC cifrada |
| [0003](adr/0003-sem-banco-de-dados-cache-curto.md) | Sem banco de dados; cache curto só de leitura |
| [0004](adr/0004-escrita-so-vale-com-confirmacao-do-rcc.md) | Escrita só vale com a confirmação do RCC, nunca é repetida sozinha e exige chave de repetição |
| [0005](adr/0005-exclusao-de-ctr-desligada.md) | Exclusão de CTR desligada |
| [0006](adr/0006-css-simples-astryx-nao-adotado.md) | CSS simples com tokens; Astryx avaliado e não adotado |
| [0007](adr/0007-rcc-simulado-para-testes-automatizados.md) | RCC simulado e rotulado para os testes automatizados |

## 9. Como estender

- **Novo método do RCC:** acrescente-o a `server/src/rcc/soap/methods.ts` (nome, tipo, ordem, leitura/escrita), uma tabela de códigos em `codes.ts`, uma função em `client.ts` e, se for escrita, uma rota em `routes/operacoes.ts`. Os testes de WSDL e de códigos dirão se algo ficou para trás.
- **Nova tela:** rota em `web/src/app.tsx`, página em `web/src/pages/`, hooks em `web/src/api/hooks.ts` e, se for formulário, esquema em `shared/contracts.ts` (o servidor e a interface passam a validar igual).
