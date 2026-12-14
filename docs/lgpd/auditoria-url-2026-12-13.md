# Relatório de Conformidade LGPD — auditoria externa da URL

**Site:** https://sitrac.spaceapps.online/
**Data:** 2026-12-13 (coletas feitas já em 14/12/2026 UTC)
**Score geral:** **74%** 🟡 (conformidade parcial) — 73% só com a área pública, 74% depois da navegação autenticada (seção "Parte 2" no fim)
**Método:** skill `lgpd-check` v1.0.0, 6 módulos. Análise **só pela URL**, como um visitante novo: navegador isolado (sem cookies nem histórico), `curl` e leitura das páginas públicas. **Não foi lido o código-fonte nem o relatório anterior.** Nenhum dado foi digitado nos formulários e não houve login.

## Resumo executivo

Visto de fora, o site se comporta bem na primeira visita: não grava cookies nem armazenamento local, só carrega recursos do próprio domínio, tem cabeçalhos de segurança fortes e publica uma política de privacidade acessível sem login, em português, com tabela de dados, finalidades, bases legais, prazos, direitos e canal de contato. Os pontos fracos são a **falta de identificação do controlador**, a **transferência internacional sem mecanismo definido** (a própria política admite), um **script de analytics da Cloudflare injetado no HTML** (bloqueado hoje só pela CSP) e o **site responder em HTTP puro, sem redirecionar para HTTPS**.

## Classificação de risco

🟢 90–100% alta · 🟡 70–89% parcial · 🟠 50–69% baixa · 🔴 0–49% não conforme

## Resultados por categoria

Fórmula: `(conformes + parciais×0,5) / aplicáveis × 100`.

| # | Categoria | Conf. | Parc. | Não conf. | Score |
|---|---|---|---|---|---|
| 1 | Política de Privacidade | 2 | 6 | 1 | **56%** 🟠 |
| 2 | Consentimento de Cookies | 1 | 1 | 0 | **75%** 🟡 |
| 3 | Minimização de Dados | 3 | 1 | 0 | **88%** 🟡 |
| 4 | Transferência Internacional | 2 | 1 | 1 | **63%** 🟠 |
| 5 | Direitos do Titular | 5 | 1 | 0 | **92%** 🟢 |
| 6 | Scripts de Terceiros e Analytics | 3 | 2 | 0 | **80%** 🟡 |
| | **Total** | **16** | **12** | **2** | **73%** 🟡 |

### 1. Política de Privacidade — 56%

| Item | Status | Observação |
|---|---|---|
| Publicada, sem login, em português, com data | ⚠️ | `/privacidade`, "Última atualização: 13/12/2026". Link no rodapé e no texto do login. **Não há link na tela `/admin`**; páginas internas (após login) não foram testadas |
| Identificação do controlador | ❌ | Diz apenas "equipe do SITRAC", sem nome ou razão social, documento, endereço. Encarregado indicado só como "canal de privacidade" (e-mail) |
| Dados coletados e finalidades | ✅ | Tabela por dado, finalidade e base legal |
| Base legal por finalidade | ⚠️ | Informada, mas "execução de contrato" sem explicar qual contrato com o titular; "legítimo interesse" sem menção ao teste de proporcionalidade |
| Compartilhamento e transferências | ⚠️ | Cita RCC, Cloudflare, Neon/ViaCEP e OpenStreetMap. Não cita o serviço de analytics da Cloudflare (ver módulo 6) |
| Retenção | ⚠️ | Prazos claros para logs e auditoria; vagos para dados de clientes ("pelo tempo necessário") e sem prazo para o cache do mapa |
| Direitos do Art. 18, prazo de 15 dias e canal | ✅ | Lista completa, canal por e-mail, menciona reclamação à ANPD |
| Cookies | ⚠️ | Texto correto sobre cookie de sessão, mas diz que não há scripts de terceiros enquanto o HTML traz uma tag de terceiros (bloqueada) |
| Incidentes | ⚠️ | Compromisso de avisar ANPD e titulares, sem citar o prazo de 3 dias úteis |
| Crianças e decisões automatizadas | ℹ️ | Declara que não trata dados de crianças nem decide de forma automatizada |

### 2. Consentimento de Cookies — 75%

| Item | Status | Observação |
|---|---|---|
| Nenhum cookie nem armazenamento antes de ação do usuário | ✅ | Primeira visita: `document.cookie` vazio, `localStorage` e `sessionStorage` vazios; nenhuma resposta com `Set-Cookie`, nem com o sinal `Sec-GPC: 1` |
| Scripts de analytics só após aceite | ⚠️ | Nada carrega, mas o HTML inclui `static.cloudflareinsights.com/beacon.min.js`; **só a CSP impede a execução** (erro no console em todas as páginas). Se a CSP mudar, passa a rodar sem consentimento |
| Banner, preferências, revogação, registro | ℹ️ | Dispensáveis enquanto não houver cookie não essencial |
| Atributos do cookie de sessão | ℹ️ | Não verificável sem login |

### 3. Minimização de Dados — 88%

| Item | Status | Observação |
|---|---|---|
| Formulários mínimos | ✅ | Login pede só usuário e senha; `/admin` pede usuário, senha e código do autenticador |
| Sem dados sensíveis | ✅ | Nada de dados sensíveis visível; política diz que não trata |
| Padrões que minimizam exposição | ✅ | Nada guardado no navegador antes do login; `Cache-Control: no-store` nas respostas da API; resposta de sessão anônima só `{"autenticado":false}` |
| Retenção divulgada e definida | ⚠️ | Ver módulo 1 |
| Logs, armazenamento, eliminação automática | ℹ️ | Não verificável por fora |
| Formulários de emissão de CTR (CPF/CNPJ, nome, e-mail, endereço) | ℹ️ | Ficam atrás do login e **não foram testados** |

### 4. Transferência Internacional — 63%

| Item | Status | Observação |
|---|---|---|
| Serviços que recebem dados identificados | ⚠️ | Observado: Cloudflare (`Server: cloudflare`, borda em GRU, mas rede global) e OpenStreetMap (CSP libera `tile.openstreetmap.org`). Política cita os dois, com países de forma genérica ("Estados Unidos", "fora do Brasil") |
| Mecanismo legal (Art. 33) | ❌ | A política afirma que **ainda está sendo definido** |
| Divulgação ao titular | ✅ | Seção 6 transparente, com canal para dúvidas e oposição |
| Não afirma "dados ficam no Brasil" de forma indevida | ✅ | Só afirma isso para o banco de CEPs |
| Contratos com operadores | ℹ️ | Não verificável por fora |

### 5. Direitos do Titular — 92%

| Item | Status | Observação |
|---|---|---|
| Canal sem login, em português | ✅ | `sitracgestao@gmail.com` na política |
| Acesso/confirmação em 15 dias, gratuito | ✅ | Informado |
| Correção, eliminação, portabilidade, compartilhamento, revogação | ✅ | Todos listados |
| Verificação de identidade | ✅ | Informada |
| Petição à ANPD | ✅ | Mencionada |
| Encarregado nomeado com contato público | ⚠️ | Só o canal; sem nome |
| Atendimento real dos pedidos, prazos, registro, plano de incidentes | ℹ️ | **Não dá para testar por fora.** Não foi enviado nenhum e-mail de teste |

### 6. Scripts de Terceiros e Analytics — 80%

| Item | Status | Observação |
|---|---|---|
| Inventário | ⚠️ | Só recursos do próprio domínio carregam. Há 1 tag de terceiro no HTML (Cloudflare Web Analytics), bloqueada |
| Nada de marketing, replay, embeds ou tag manager | ✅ | Não encontrados |
| Fontes e bibliotecas self-hosted | ✅ | Fontes e scripts vêm do próprio domínio |
| Controles técnicos | ✅ | CSP com `script-src 'self'`; `Referrer-Policy: strict-origin-when-cross-origin`; HSTS 1 ano; `X-Content-Type-Options`; `frame-ancestors 'none'` |
| Transferência via recursos externos | ✅ | Imagens de mapa do OpenStreetMap estão liberadas na CSP e descritas na política (carregam só dentro do app, não testado) |
| Divulgação na política | ⚠️ | Não menciona o analytics da Cloudflare |
| GPC | ℹ️ | Sem rastreadores, nenhum efeito esperado; o sinal não mudou o comportamento |

## Outras observações de segurança (Art. 46)

- **HTTP puro funciona:** `http://sitrac.spaceapps.online/` devolve 200 sem redirecionar para HTTPS. O HSTS só vale depois de uma visita em HTTPS. Quem digitar o endereço sem `https://` envia usuário e senha sem cifra. *Esforço: baixo (ativar "Always Use HTTPS" na Cloudflare).*
- **Páginas inexistentes respondem 200** para navegadores (`/termos`, `/cookies`, `/lgpd`, `/robots.txt`…), porque o app devolve a tela inicial. Não é violação, mas confunde rastreadores e auditorias.
- **Sem `security.txt`** para reportar vulnerabilidades.
- **Tela `/admin`** acessível publicamente (login com senha e segundo fator). Sem link para a política.
- **Arquivos sensíveis comuns** (`/.env`, `/.git/config`, `/package.json`, `/assinaturas.json`) respondem 404; `/api/ctrs` sem login responde 401.

## Itens críticos (correção imediata)

1. **Identificar o controlador** na política (nome, documento ou CNPJ, cidade) e nomear o encarregado. *Esforço: baixo.*
2. **Definir o mecanismo de transferência internacional** (Cloudflare, OpenStreetMap). *Esforço: médio a alto, depende de decisão jurídica.*
3. **Forçar HTTPS** (redirecionamento de HTTP) para proteger o login. *Esforço: baixo.*
4. **Remover o analytics da Cloudflare da página** (desativar Web Analytics na conta) ou declará-lo na política; hoje só a CSP o barra. *Esforço: baixo.*

## Recomendações de melhoria

| Recomendação | Esforço |
|---|---|
| Citar na política o prazo de 3 dias úteis para comunicar incidentes e o teste de proporcionalidade do legítimo interesse | Baixo |
| Colocar o link da política também em `/admin` e nas telas internas | Baixo |
| Dar prazo ao cache de coordenadas do mapa e prazo concreto aos dados de clientes | Baixo |
| Publicar `/.well-known/security.txt` | Baixo |
| Responder 404 real a rotas inexistentes quando não houver tela | Médio |
| Repetir esta auditoria **autenticada** (formulários de emissão, cookie de sessão, mapa, links internos) | Médio |

## Referências legais

LGPD Art. 6º (finalidade, necessidade, transparência, segurança), Art. 7º (bases legais), Art. 9º (acesso às informações), Art. 18–19 (direitos e prazos), Art. 33–36 (transferência internacional), Art. 41 (encarregado), Art. 46 (segurança e boas práticas), Art. 48 (incidentes). Resolução CD/ANPD 15/2024 e 19/2024 (citadas pela skill; confirmar nos textos oficiais).

## Limites

- Esta seção (partes 1 a 6) cobre só a área pública; a navegação autenticada está na Parte 2. Na área pública, **tudo que exigia login ficou de fora** (formulários com CPF/CNPJ e endereços, cookie de sessão, mapa, links internos, comportamento das sessões).
- Retenção, logs, contratos, atendimento de pedidos e plano de incidentes **não são verificáveis por fora**; os itens correspondentes só foram avaliados pelo que a política declara.
- Não foi enviado e-mail de teste ao canal de privacidade.
## Parte 2: navegação autenticada (2026-12-13, após o login feito pelo responsável)

**Escopo:** o responsável entrou no navegador de teste; a auditoria só **leu** as telas Painel, CTR com mapa, Emitir CTR convencional e Minha conta. Nenhum formulário foi enviado, nenhuma CTR emitida ou alterada, a senha não foi digitada pela auditoria e a sessão **não foi encerrada** (o responsável deve clicar em "Sair"). Dados pessoais exibidos nas telas não são reproduzidos aqui.

| Verificação | Resultado |
|---|---|
| Armazenamento local depois do login | ✅ `localStorage` e `sessionStorage` **vazios**; nenhum cookie legível por script (`document.cookie` vazio), o que indica que o cookie de sessão é `HttpOnly`. `Secure` e `SameSite` **não são observáveis** por este método |
| Terceiros carregados no navegador | ✅ Só `tile.openstreetmap.org` (imagens do mapa, ao abrir uma CTR) e a tag bloqueada da Cloudflare. Nenhuma chamada do navegador ao ViaCEP/Nominatim: a localização vem de `/api/ctrs/<n>/localizacao`, do próprio servidor |
| Mapa | ✅ Atribuição "© OpenStreetMap" visível. As imagens são pedidas pelo navegador ao OpenStreetMap (IP e região do mapa), **como a política descreve**. O `Referrer-Policy` limita o que o OpenStreetMap recebe à origem do site, sem o endereço da CTR |
| Link da política nas telas internas | ✅ Rodapé "Política de Privacidade" em Painel, Emitir CTR, Minha conta e CTR. Continua **ausente em `/admin`** |
| Formulário de emissão de CTR | ⚠️ Campos: documento (CPF/CNPJ), nome (opcional), e-mail (opcional), endereço do gerador e da obra, equipamento, resíduo, volume. Opcionais marcados, `autocomplete="off"`, endereço preenchido pelo CEP. **Sem nenhum aviso de privacidade no ponto de coleta**: só o link no rodapé |
| Consistência com a política | ✅ "Minha conta" confirma sessão de 30 min parado, senha só na memória e que o SITRAC não guarda dados do RCC. O texto bate com a política |
| Cookie de sessão: tempo | ✅ "Minha conta" mostra fim da sessão em 8 h e inatividade de 30 min, como na política |

**Novo achado: os titulares dos dados do gerador não são usuários do SITRAC.** O CPF/CNPJ, nome, e-mail e endereço do gerador são digitados pelo usuário sobre outra pessoa. Essa pessoa nunca vê a política (que está no login e no rodapé) e não tem aviso no momento da coleta. Isso afeta o dever de transparência (Art. 6º, VI e Art. 9º). *Esforço: baixo (aviso curto no formulário, com link para a política e um lembrete de que o usuário deve ter fundamento para informar esses dados).*

> **Decisão do responsável (2026-12-13): pendência assumida.** O responsável pelo SITRAC decidiu **não** adicionar o aviso de privacidade ao formulário de emissão por enquanto. O item permanece em aberto neste relatório (módulo 3, aviso no ponto de coleta: ⚠️ parcial), e o score de 74% já o considera assim. Revisar se a política de privacidade for completada ou se houver orientação jurídica em contrário.

### Score revisado

| # | Categoria | Conf. | Parc. | Não conf. | Score |
|---|---|---|---|---|---|
| 1 | Política de Privacidade | 2 | 6 | 1 | 56% 🟠 |
| 2 | Consentimento de Cookies | 2 | 1 | 0 | 83% 🟡 |
| 3 | Minimização de Dados | 4 | 2 | 0 | 83% 🟡 |
| 4 | Transferência Internacional | 2 | 1 | 1 | 63% 🟠 |
| 5 | Direitos do Titular | 5 | 1 | 0 | 92% 🟢 |
| 6 | Scripts de Terceiros e Analytics | 3 | 2 | 0 | 80% 🟡 |
| | **Total** | **18** | **13** | **2** | **74%** 🟡 |

### Ainda não verificado

- Flags `Secure` e `SameSite` do cookie de sessão (exigem inspecionar os cabeçalhos de resposta).
- Gravação dos dados do último gerador no navegador (só acontece depois de emitir uma CTR, o que a auditoria não fez).
- Encerramento de sessão ("Sair") e expiração por inatividade.
- Atendimento real de pedidos no canal de privacidade.

---
⚠️ **Aviso importante:** Este relatório é uma ferramenta de apoio técnico. Não substitui parecer jurídico nem a consulta a um advogado especializado em proteção de dados.
