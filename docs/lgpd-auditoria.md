# Relatório de Conformidade LGPD — SITRAC

**Escopo:** apenas o SITRAC (servidor `server/`, interface `web/`, `shared/`, `deploy/`, `docs/`). O web service do RCC **não** foi avaliado; só aparece como destinatário dos dados.
**Data:** 2026-12-13
**Método:** skill `lgpd-check` v1.0.0 ([lgpd-app/skills](https://github.com/lgpd-app/skills)), seus 6 módulos de verificação. A skill foi feita para auditar um site por URL; aqui foi **adaptada para auditoria do código-fonte**. O site em produção (`sitrac.spaceapps.online`) **não foi acessado**, então cabeçalhos reais, Cloudflare e comportamento em produção não foram testados.
**Score geral:** **34%** — 🔴 faixa "Não conforme" (0–49%)

> **Como ler o score.** Ele é puxado para baixo quase só por **governança e documentação** (política de privacidade, canal do titular, encarregado, contratos, plano de incidentes), que não existem no repositório nem no app. A **parte técnica é forte**: nenhum script de terceiros, CSP restritiva, logs com redação, senha cifrada em memória, sem banco de dados de CTRs. Os itens críticos abaixo são, em sua maioria, de baixo esforço.

## Resumo executivo

O SITRAC foi desenhado com boa privacidade por padrão: não persiste CTRs, não usa analytics nem scripts externos, só grava o cookie de sessão (essencial) e tem logs sem corpo, sem query string e sem IP. Em contrapartida, **o usuário não recebe nenhuma informação sobre o tratamento de dados** (não há política de privacidade, aviso, encarregado nem canal para exercer direitos), **não há mapeamento de operadores/transferências internacionais** (Cloudflare enxerga todo o tráfego) e **não há plano de resposta a incidentes nem prazo de retenção** para o histórico do painel e os logs.

## Papéis no tratamento (premissa a confirmar com o jurídico)

- **Transportadora/prefeitura**: controladoras dos dados das CTRs (CPF/CNPJ, nome, e-mail e endereço de geradores). O SITRAC apenas repassa esses dados ao RCC e **não os persiste**; atua como **operador**.
- **SITRAC (dono do serviço)**: **controlador** dos dados que ele mesmo guarda: usuário do RCC de cada cliente (`assinaturas.json`), e-mail de contato do cliente, histórico de auditoria do painel (usuário do admin + IP) e logs do servidor.

## Classificação de risco

- 🟢 90–100% Conformidade alta · 🟡 70–89% Parcial · 🟠 50–69% Baixa · 🔴 0–49% Não conforme

## Resultados por categoria

Fórmula da skill: `(conformes + parciais×0,5) / aplicáveis × 100`.

| # | Categoria | Conf. | Parc. | Não conf. | N/A | Score |
|---|---|---|---|---|---|---|
| 1 | Política de Privacidade | 0 | 0 | 9 | 2 | **0%** 🔴 |
| 2 | Consentimento de Cookies | 2 | 1 | 0 | 5 | **83%** 🟡 |
| 3 | Minimização de Dados | 3 | 4 | 0 | 0 | **71%** 🟡 |
| 4 | Transferência Internacional | 0 | 1 | 5 | 1 | **8%** 🔴 |
| 5 | Direitos do Titular | 0 | 1 | 9 | 3 | **10%** 🔴 |
| 6 | Scripts de Terceiros e Analytics | 5 | 1 | 0 | 4 | **92%** 🟢 |
| | **Total** | **10** | **8** | **23** | | **34%** 🔴 |

### 1. Política de Privacidade — 0/9 ❌

Nenhuma ocorrência de "privacidade", "LGPD", "termos" ou "encarregado" em `web/`; não há rodapé nem página de política.

| Item | Status | Evidência |
|---|---|---|
| Política publicada e linkada em todas as páginas | ❌ | Inexistente (`web/src/pages/`, `shell.tsx`) |
| Identificação do controlador (razão social, CNPJ, endereço, contato) | ❌ | Não consta no app nem em `docs/` |
| Dados coletados e finalidades | ❌ | Só descritos em docs técnicos, não ao titular |
| Base legal por finalidade | ❌ | Não documentada (provável: Art. 7º, II/V/IX, a confirmar) |
| Compartilhamento e destinatários (RCC, ViaCEP, Cloudflare, Neon) | ❌ | Não informado ao usuário |
| Prazos de retenção | ❌ | Não informado |
| Direitos do Art. 18 e canal | ❌ | Não informado |
| Cookies/armazenamento local | ❌ | Cookie de sessão e `localStorage` sem aviso |
| Incidentes de segurança | ❌ | Não informado |
| Crianças/adolescentes; decisões automatizadas | ℹ️ | Não se aplica: público é profissional e não há decisão automatizada sobre pessoas |

### 2. Consentimento de Cookies — 2,5/3 🟡

| Item | Status | Evidência |
|---|---|---|
| Modelo opt-in / nenhum cookie não essencial | ✅ | Só existe `__Host-sitrac.sid` (sessão; `HttpOnly`, `Secure`, `SameSite=Strict`) e o do painel `__Host-sitrac.adm` (`server/src/app.ts`, `admin/rotas.ts`) |
| Nada de analytics/marketing antes do aceite | ✅ | Não há analytics, pixel nem replay; CSP `'self'` |
| Só cookies realmente necessários isentos | ⚠️ | Sessão e tema são essenciais/preferência, mas o `localStorage` guarda **CPF/CNPJ, nome, e-mail e endereço do último gerador** por até 30 dias (`web/src/lib/ultimo-gerador.ts`). É uma conveniência pedida pelo usuário, apagada ao sair, limitada à mesma prefeitura/usuário — porém **sem aviso** e persistente em computador compartilhado se a aba for fechada sem "Sair" |
| Banner, preferências, revogação, registro de consentimento, crianças | ℹ️ | Dispensados enquanto só houver armazenamento essencial. **Se algum dia entrar analytics, passa a ser obrigatório** |

### 3. Minimização de Dados — 5/7 🟡

| Item | Status | Evidência |
|---|---|---|
| Coleta mínima e finalidade por campo | ⚠️ | Campos de gerador/obra seguem o exigido pelo RCC; e-mail é opcional (`shared/contracts.ts`). Falta documentar a finalidade de cada campo |
| Dados sensíveis (Art. 11) | ✅ | Nenhum coletado |
| Armazenamento (cifra/hash/minimização) | ⚠️ | ✅ senha do RCC cifrada com AES-256-GCM só em memória; CTRs não persistem. ⚠️ `assinaturas.json` (usuários do RCC + e-mail de contato) fica em **texto puro** num celular Android 8.1 (EOL, sem patches de segurança) |
| Logs | ⚠️ | ✅ `loggerOptions` oculta cookie/token/senha, registra só método+caminho+id, sem IP nem query (`app.ts:50`). ⚠️ Histórico do painel (`auditoria.ts`) grava **IP em claro** e usuário do admin |
| Retenção e eliminação automatizada | ⚠️ | ✅ sessão (30 min/8 h), cache (30 s) e idempotência (10 min) expiram sozinhos. ❌ histórico de auditoria e `assinaturas.json` sem prazo; log do servidor roda por **tamanho** (5 MB, 1 arquivo antigo — `deploy/j4core/start.sh`), não por tempo |
| Privacy by design (Art. 46) | ✅ | Sem banco de CTRs, tudo em memória, isolamento por tenant (HMAC), erros sem detalhes internos. (RIPD ausente: ver recomendações) |
| Proporcionalidade | ✅ | Banco de CEP guarda só endereço público (cep, logradouro, bairro, cidade, UF) — sem vínculo com pessoa |

### 4. Transferência Internacional — 0,5/6 🔴

Documento de operadores/transferências **inexistente**. O que o código/documentação revela:

| Operador | Dados que recebe | País | Status |
|---|---|---|---|
| **Cloudflare** (túnel + proxy; Access no painel, recomendado em `docs/adr/0009`) | **Todo o tráfego**: IPs, cookies, senhas do RCC digitadas no login, CPF/CNPJ e dados de CTR (TLS termina na borda) | EUA/global | ❌ sem DPA/SCC/divulgação evidenciados |
| **Neon** (Postgres do banco de CEP, `CEP_DATABASE_URL`) | Apenas CEP+endereço público | região a confirmar | ⚠️ baixo risco (sem dado pessoal), mas região não documentada |
| **ViaCEP** | CEP consultado (a partir do servidor, sem dado do usuário) | Brasil | ✅ sem dado pessoal |
| RCC | Credenciais e dados das CTRs | Brasil | Fora do escopo desta auditoria |

Itens: mapeamento ❌ · mecanismo legal (Art. 33) ❌ · SCCs/TIA ❌ · divulgação na política ❌ · contratos/DPA com operadores estrangeiros ❌ · serviços comuns ⚠️ (Cloudflare/Neon identificados nos docs, sem análise) · adequação UE ℹ️.

### 5. Direitos do Titular — 0,5/10 🔴

| Item | Status | Observação |
|---|---|---|
| Canal para exercer direitos, sem login | ❌ | Inexistente |
| Confirmação/acesso em até 15 dias, gratuito | ❌ | Sem processo |
| Correção | ⚠️ | Painel admin edita e-mail do cliente; dados de CTR são corrigidos no RCC |
| Eliminação/anonimização/bloqueio | ⚠️ | Painel remove cliente (`/admin/api/clientes/remover`), mas o histórico de auditoria mantém empresa e IP sem prazo; sem processo formal |
| Portabilidade; informação sobre compartilhamento; petição à ANPD | ❌ | Não informados |
| Rastreamento/verificação de identidade/log de atendimento de solicitações | ❌ | Inexistente |
| Notificação de incidentes (ANPD e titulares) e registro por 5 anos | ❌ | Sem plano. Existe apenas `x-request-id` e logs que ajudam na investigação |
| Encarregado (Art. 41) com contato público | ❌ | Não nomeado. A skill menciona isenção para agente de pequeno porte, mas o canal de comunicação continua sendo exigido — confirmar com o jurídico |
| Consentimento (Art. 18, VIII–IX); decisões automatizadas (Art. 20) | ℹ️ | Base não é consentimento; bloqueio por assinatura vencida é decisão comercial sobre empresa, não perfilamento de pessoa |

### 6. Scripts de Terceiros e Analytics — 5,5/6 🟢

| Item | Status | Evidência |
|---|---|---|
| Inventário: nenhum script/domínio externo no navegador | ✅ | `web/index.html` só carrega `/tema.js` e `/src/main.tsx` (mesma origem); CSP `default-src 'self'` |
| Nada carrega antes de consentimento (GA, Pixel, Hotjar, embeds, GTM) | ✅ | Inexistentes |
| Sem analytics / sem replay / sem IA de terceiros | ✅ | Idem |
| Fontes e bibliotecas self-hosted | ✅ | `@fontsource` local (`docs/arquitetura.md`) |
| CSP restritiva, Referrer-Policy `strict-origin-when-cross-origin`, HSTS | ✅ | `server/src/app.ts:146` |
| Responsabilidade do controlador / DPA com fornecedores de infraestrutura | ⚠️ | Cloudflare e Neon sem contrato evidenciado (ver módulo 4) |
| GPC, SRI | ℹ️ | Sem rastreadores nem scripts de terceiros: não aplicável |

## Itens críticos (correção imediata)

1. **Publicar política de privacidade/aviso** e linkar no rodapé e na tela de login (módulo 1). *Esforço: baixo.*
2. **Nomear encarregado e abrir canal do titular** (e-mail dedicado) com fluxo interno e prazo de 15 dias (módulo 5). *Esforço: baixo.*
3. **Documentar operadores e transferências** (Cloudflare e Neon; região do Neon) e firmar/registrar os DPAs/cláusulas padrão (módulo 4). *Esforço: médio.*
4. **Definir retenção e eliminação automática** do histórico de auditoria (IP, usuário do admin), rotação dos logs por tempo e política para `assinaturas.json` quando o cliente encerra (módulo 3). *Esforço: médio.*
5. **Plano de resposta a incidentes** com prazos de notificação à ANPD e aos titulares e registro de incidentes (módulo 5). *Esforço: médio.*

## Recomendações de melhoria

| Recomendação | Esforço |
|---|---|
| Aviso curto ao usar "Usar os dados do último gerador" e botão visível para apagá-los; considerar `sessionStorage` (apaga ao fechar a aba) | Baixo |
| Truncar/anonimizar o IP no histórico do painel (ou guardar o HMAC) | Baixo |
| Mapear dados e finalidades por campo (inventário/ROPA) e registrar a base legal de cada tratamento | Médio |
| Elaborar RIPD simplificado (CPF/CNPJ e endereços de geradores em volume, tratados por terceiros) | Médio |
| Cifrar `assinaturas.json`/auditoria em repouso e planejar a saída do Android 8.1 (sem patches) para um servidor com atualizações; manter backup com prazo de expiração | Médio–Alto |
| Revisar contratos com as prefeituras/transportadoras: definir quem é controlador e quem é operador (Art. 39) | Médio |
| Atualizar `docs/seguranca.md` e `docs/arquitetura.md`: dizem que não há área administrativa nem banco de dados, mas existem o painel `/admin`, a lista de assinaturas e o Postgres de CEP | Baixo |
| Se um dia entrar analytics: banner opt-in com "Rejeitar" de mesma proeminência, GPC e registro de consentimento | — |

## Pontos fortes (manter)

- Credenciais do RCC só em memória, cifradas (AES-256-GCM, HKDF) e nunca em log, cache ou navegador.
- Sem persistência de CTRs; cache de 30 s; sessões expiram sozinhas.
- Sem scripts, fontes ou analytics de terceiros; CSP, HSTS e Referrer-Policy adequados; sem CORS.
- Isolamento entre transportadores (HMAC de prefeitura+usuário) com testes automatizados.
- Painel admin com senha scrypt, TOTP, limite de tentativas, CSRF e trilha de auditoria que **não** grava o e-mail.
- Varredura de segredos (`scan:segredos`) e `npm audit` sem vulnerabilidades (2026-12-12).

## Limitações desta auditoria

- Baseada na leitura do código e dos docs; **não houve teste do ambiente em produção**.
- Não li todas as telas (por exemplo, o texto exato de `login.tsx`); a ausência de política foi confirmada por busca em todo `web/`.
- As normas de 2026 citadas pela skill (Resoluções ANPD 15/2024, 19/2024, 32/2026, 33/2026 e prazos) foram **tomadas da skill e não verificadas de forma independente**; confirme com fonte oficial.

## Referências legais

LGPD Art. 6º (finalidade, adequação, necessidade, transparência, segurança, prevenção), Art. 7º (bases legais), Art. 9º (acesso às informações), Art. 15–16 (término e eliminação), Art. 18–19 (direitos e prazos), Art. 33–36 (transferência internacional), Art. 37 (registro das operações), Art. 38 (RIPD), Art. 39 (operador), Art. 41 (encarregado), Art. 46 (segurança e privacy by design), Art. 48 (incidentes).

---
⚠️ **Aviso importante:** Este relatório é uma ferramenta de apoio técnico. Não substitui parecer jurídico nem a consulta a um advogado especializado em proteção de dados.

## Correções aplicadas depois do relatório (2026-12-13)

| Achado | Correção |
|---|---|
| Sem política de privacidade (módulo 1) | Página `/privacidade` (rascunho, incompleta por decisão do responsável) e links no login, na escolha de prefeitura e nas telas logadas |
| IP em claro no histórico do painel (módulo 3) | IP gravado truncado (`ipAnonimo`), com testes |
| Histórico do painel sem prazo (módulo 3) | `AUDITORIA_RETENCAO_DIAS` (180 por padrão): poda na partida e uma vez por dia, com testes |
| Logs do servidor por tamanho, não por tempo (módulo 3) | `deploy/j4core/start.sh`: log rotacionado a cada partida e apagado após 30 dias. **Limite:** só roda quando o servidor reinicia |
| `localStorage` do último gerador sem aviso (módulo 2) | Aviso na tela de emissão e botão "Apagar agora" |
| Docs desatualizados | `seguranca.md` (seção 9 e notas nos itens 7 e 13) e `arquitetura.md` |

**Continuam pendentes:** nome do responsável, encarregado nomeado, mapeamento e contratos com operadores (Cloudflare/Neon), plano de incidentes, canal formal de direitos com registro, RIPD, cifra em repouso de `assinaturas.json` e troca do Android 8.1.

## Documentos criados em 2026-12-13 (segunda rodada)

- [`docs/lgpd/operadores.md`](lgpd/operadores.md): inventário de operadores e transferências (Cloudflare, Neon, ViaCEP), levantado em modo leitura nos painéis. **Neon:** projeto `sitrac` em AWS São Paulo, só a tabela `cep`, sem dado de pessoa. **Cloudflare:** planos gratuitos em conta de pessoa física; DPA v6.4 publicado, mas sem confirmação de aceite na conta e sem menção explícita à LGPD nas partes lidas.
- [`docs/lgpd/procedimento-titulares.md`](lgpd/procedimento-titulares.md): canal formal (e-mail `sitracgestao@gmail.com`), passos, prazos, modelos de resposta e registro.
- [`docs/lgpd/plano-incidentes.md`](lgpd/plano-incidentes.md): contenção, avaliação de risco, comunicação (prazo de 3 dias úteis a confirmar na ANPD) e registro.

**Ainda dependem de decisão sua ou do jurídico:** confirmar o aceite do DPA e o mecanismo de transferência da Cloudflare; nome do responsável e encarregado; RIPD; cifra de `assinaturas.json`; troca do aparelho.

**Atualização (DPA da Cloudflare lido por inteiro, 2026-12-13):** o texto não cita LGPD, Brasil nem ANPD. Os mecanismos de transferência detalhados valem para UE, Suíça e Reino Unido; para o Brasil só há a cláusula genérica de "leis aplicáveis" e a certificação Global PRP. A transferência de dados do SITRAC para a Cloudflare continua **sem mecanismo do Art. 33 claramente documentado**, o que o relatório já marcava como não conforme. Detalhes e opções em [`docs/lgpd/operadores.md`](lgpd/operadores.md).

**Correção de premissa (2026-12-13):** o relatório assumia que prefeitura e transportadora são controladoras dos dados de CTR e o SITRAC, operador. Isso **não está confirmado**: o RCC é gerido por terceiros (CSJ, segundo o responsável pelo SITRAC) e não há contrato nem documento que defina os papéis. A política de privacidade e os procedimentos em `docs/lgpd/` foram ajustados para não afirmar isso. Definir os papéis (controlador, operador) é pendência para o jurídico e para os responsáveis pelo RCC.
