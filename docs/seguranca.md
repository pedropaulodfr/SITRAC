# Segurança

Este documento descreve **o que o SITRAC faz** para proteger credenciais, sessões e operações, **o que foi encontrado e
corrigido** na revisão de segurança desta entrega e **o que continua pendente**. Onde algo não foi verificado em ambiente
real, está escrito.

> **Alerta para quem recebe o projeto:** o arquivo `.env.example` desta entrega ainda contém valores nas três variáveis
> `RCC_TEST_*` (seção 6). Ele não deve ser compartilhado nem versionado assim. `npm run scan:segredos` aponta as linhas.

## 1. Princípios

1. **O RCC é a fonte da verdade e a única autoridade sobre a senha.** O SITRAC não tem cadastro de usuários, não guarda
   senha em arquivo, não tem banco de dados e não mostra como feito o que o RCC não confirmou.
2. **Credenciais nunca chegam ao navegador, a logs, a cache nem a disco.** Só existem na memória do servidor, cifradas.
3. **Falhar fechado.** Configuração insegura impede o servidor de subir; um pedido duvidoso é recusado, não "tentado mesmo assim".
4. **Mostrar o que o RCC disse.** Os erros de negócio trazem código e texto oficiais. Os de login **não**, de propósito (seção 4).

## 2. Credenciais e sessão

| Item | Como é |
|---|---|
| Login | O usuário digita prefeitura, usuário e senha **do RCC**. O servidor valida chamando o próprio RCC (`ListaClassificacao`). Não existe senha do SITRAC. |
| Onde fica a senha | **Só na memória do servidor**, cifrada com **AES-256-GCM** (etiqueta de 16 bytes, IV aleatório de 12). O id da sessão entra como *dado autenticado associado*: a senha cifrada de uma sessão não abre em outra. A cifra e o HMAC usam **subchaves distintas** derivadas por HKDF-SHA256 da `SESSION_ENCRYPTION_KEY`. |
| Quando é decifrada | Só no instante de montar cada chamada SOAP; o texto claro não é guardado. |
| Cookie | `__Host-sitrac.sid` em produção (`Secure`, `Path=/`, sem `Domain`), `sitrac.sid` fora dela; `HttpOnly`; `SameSite=Strict`. O valor é um id aleatório de 256 bits e **nada do RCC** vai nele. |
| Sessão nova a cada login | O id nunca é reaproveitado (evita fixação de sessão); a sessão anterior, se houver, é encerrada. |
| Duração | **30 min sem uso** e **8 h no total**, o que vier primeiro (`SESSION_IDLE_MINUTES`, `SESSION_MAX_HOURS`). |
| Limites | No máximo 5 sessões por usuário e 5000 no total; ao passar, a mais antiga sai. |
| Reinício do servidor | Encerra **todas** as sessões. É uma consequência aceita: sem persistência não há segredo em disco. |
| Sair | Encerra a sessão no servidor e apaga o cookie. A tela só afirma "**Você saiu do SITRAC**" quando o servidor confirmou (ou já não conhecia a sessão). Se o pedido de saída falhar (sem internet, erro), mostra **"Não deu para confirmar a saída"** e explica que a sessão pode continuar aberta até terminar sozinha. Coberto por teste no navegador. |
| Isolamento | O "transportador" (*tenant*) é um HMAC de *prefeitura + usuário*. Cache, idempotência e limites usam esse identificador; nenhuma chave leva o nome do usuário. Dois usuários nunca compartilham entradas. |

## 3. Proteção das requisições

**Pedidos que alteram dados (CSRF).** Três camadas, todas exigidas (`server/src/auth/guard.ts`):

1. cookie `SameSite=Strict` (o navegador não o envia em requisições originadas em outro site);
2. cabeçalho `Origin` (ou `Referer`) precisa ser uma origem permitida (`PUBLIC_ORIGIN` + `ALLOWED_ORIGINS`) e `Sec-Fetch-Site: cross-site` é recusado;
3. cabeçalho `x-csrf-token` igual ao token da sessão, comparado em tempo constante.

O login ainda não tem sessão: usa a camada 2 e **exige corpo JSON** (um formulário de outro site não consegue enviar JSON).

**Cabeçalhos.** CSP restritiva sem `unsafe-inline` nem `unsafe-eval` (`default-src/script-src/style-src/img-src/font-src/connect-src 'self'`,
`object-src 'none'`, `base-uri 'none'`, `form-action 'self'`, `frame-ancestors 'none'`), `Strict-Transport-Security`
(1 ano, em produção), `upgrade-insecure-requests` (produção), `Referrer-Policy: strict-origin-when-cross-origin`,
`Cross-Origin-Resource-Policy: same-origin`, `X-Content-Type-Options` e demais padrões do `helmet`. Não há CORS: nenhuma origem
externa lê a API. Toda resposta de `/api/*` sai com `Cache-Control: no-store` e `x-request-id`.

**Limites.** Corpo máximo de **128 KiB**; **30 s** para o cliente terminar de enviar a requisição (`requestTimeout`, contra conexões
lentas de propósito); **600 requisições/min por endereço** em geral e **30 por 15 min** na rota de login (somadas às camadas da seção 4).

**Validação.** Todo dado é validado no servidor com `zod` (`shared/contracts.ts`) **antes** de qualquer chamada ao RCC: formato de CPF/CNPJ
com dígitos verificadores, CEP, placa (inclui Mercosul), datas, números de CTR, volumes e e-mail. O mesmo código roda na interface, para
mensagem imediata, mas **a validação do servidor é a que vale**. Erros voltam por campo, em português.

**Erros.** Traduzidos para texto simples (`server/src/http/errors.ts`). Nunca saem XML, *stack trace*, URL interna, usuário ou senha.
Um defeito interno devolve só um código de referência (o `x-request-id`).

## 4. Proteção contra tentativa de adivinhar senha

A entrada usa **três contadores** (`server/src/auth/login-throttle.ts`), sempre em cima de falhas de **credencial** (RCC fora do ar não conta):

| Contador | Limite | Para que serve |
|---|---|---|
| par **conta + endereço** | 5 falhas / 15 min → bloqueio de 15 min | quem erra a senha espera, sem atrapalhar ninguém mais |
| **conta** (todos os endereços) | 30 falhas / 15 min | ataque distribuído contra uma conta |
| **endereço** (todas as contas) | 25 falhas / 15 min | um endereço testando muitas contas |

Consequências desejadas: **um atacante não consegue trancar o dono da conta** (o par é por endereço); entrar com sucesso zera só o seu
par, não apaga as falhas de outros endereços; a resposta é **idêntica** para usuário inexistente e senha errada ("Usuário ou senha não conferem",
sem código nem texto do RCC), para não revelar qual dos dois está certo.

A decisão de "isto foi falha de credencial" **no login** é pelo **código** `01/02/03` de `ListaClassificacao`, não pelo texto: se o RCC mudar a
redação da mensagem, a contagem continua funcionando. Nas operações o texto continua mandando (seção 2 de `docs/rcc/integracao.md`).

O endereço do cliente depende de `TRUST_PROXY` estar certo (ver [`docs/configuracao.md`](configuracao.md)). Os contadores ficam em memória.

## 5. Comunicação com o RCC

- **Só o servidor fala com o RCC**, por SOAP. O navegador nunca vê o endereço, o XML, a senha nem o *stack trace* do serviço.
- **HTTPS obrigatório em produção.** `redirect: 'error'` (nenhum redirecionamento é seguido), resposta limitada a 16 MiB, tipo de conteúdo conferido, tempos máximos de 40 s (leitura) e 60 s (escrita).
- **XML.** Respostas com `DOCTYPE`/`ENTITY` são recusadas **antes** do parser (XXE e "billion laughs"). Os valores enviados são escapados e caracteres de controle inválidos em XML são removidos. Nomes e **ordem** dos parâmetros são conferidos contra o WSDL por um teste.
- **Escritas.** Validadas antes; **nunca repetidas sozinhas**; só valem como feitas depois do `00` lido e interpretado; depois do `00` a CTR é reconsultada. Se não dá para saber se o RCC registrou (tempo esgotado, conexão caída depois do envio, `99`, *Fault*), o resultado é mostrado como **incerto** e a pessoa é orientada a conferir a lista antes de repetir.
- **Repetição segura.** Toda escrita exige o cabeçalho `Idempotency-Key` (8 a 80 caracteres `A-Za-z0-9_-`; o navegador cria uma nova a cada tentativa de envio). Sem a chave, ou com ela fora do formato, a escrita **é recusada** (422) e nada chega ao RCC. Com ela, vale a identidade *transportador + chave + conteúdo do pedido*:
  - o **mesmo pedido** chegando enquanto o primeiro ainda roda (duplo clique, rede lenta) é recusado (409);
  - o **mesmo pedido** repetido depois de um sucesso devolve a **mesma resposta** (`Idempotent-Replay: true`), sem chamar o RCC de novo;
  - depois de um resultado **incerto** (tempo esgotado, queda depois do envio) devolve o mesmo aviso, **sem reenviar**: repetir é decisão da pessoa, com chave nova, depois de conferir a lista;
  - uma recusa definitiva do RCC não fica guardada: dá para corrigir e enviar de novo;
  - a mesma chave com **conteúdo diferente** é outro pedido (não herda a resposta do primeiro).
  A memória dessas respostas dura 10 min e tem teto de 5000 entradas; ao encher, saem as mais antigas e **nunca** as que ainda estão em andamento.
- **Ficha de impressão.** O link vem do RCC e só é exibido se for `http(s)`, sem usuário/senha embutidos, não for um IP e pertencer a um domínio permitido (`RCC_FICHA_ALLOWED_HOSTS`). O SITRAC nunca reescreve o endereço.
- **Exclusão de CTR** desligada (`ExcluiCTR` não é documentado). Com ela desligada nem a chamada de rede é feita.

## 6. Pendências e riscos conhecidos

### 6.1 `.env.example` com valores (resolvido em 2026-12-12)

O `.env.example` chegou a trazer **valores preenchidos** em `RCC_TEST_CITY_CODE`, `RCC_TEST_USERNAME` e `RCC_TEST_PASSWORD`. Na auditoria da seção 8 os três valores foram
**apagados** (o arquivo agora tem só nomes), o comentário de `TRUST_PROXY` foi corrigido e as variáveis que faltavam foram acrescentadas. Os mesmos valores continuam no `.env`
(conferido sem imprimi-los), e `npm run scan:segredos` passou a responder `OK`.

**Ação que continua sendo sua:** esses valores foram exibidos em saídas de ferramentas durante o desenvolvimento. Trate a **senha de teste do RCC como exposta** e peça a troca.

### 6.2 Verificador de segredos

`npm run scan:segredos` procura no projeto os **valores** guardados no seu `.env` (senhas, chaves, tokens, usuários) e confere se o `.env.example` tem só nomes.
A saída traz **variável, arquivo e linha, nunca o valor**, e o comando termina com erro se achar algo (serve para CI). Limites: só lê arquivos de texto (um `.docx` ou `.zip` não
é examinado), ignora `node_modules`/`dist`/relatórios e não procura segredos que não estejam no `.env`. Esta pasta **não é um repositório Git**: antes de versionar,
rode também uma ferramenta de varredura de histórico no repositório de destino.

### 6.3 Outras pendências

| # | Risco / limitação | Situação |
|---|---|---|
| 1 | **Justiça entre transportadores no limite do RCC.** As 8 chamadas simultâneas são compartilhadas; um transportador muito ativo pode ocupar a fila de outros. | Não implementado. Sugestão: teto por transportador. |
| 2 | **Endpoints de administração do RCC simulado** (`/__mock/*`) não têm autenticação. | Ferramenta só de desenvolvimento, escuta apenas em `127.0.0.1`. Não use fora da sua máquina. |
| 3 | **Link da ficha** aceita `http:` (o RCC de teste usa `http`) e qualquer subdomínio dos domínios permitidos. | Comportamento documentado do RCC. Restrinja `RCC_FICHA_ALLOWED_HOSTS` ao necessário. |
| 4 | **Uma única instância.** Sessões, cache, limites de login e repetição segura ficam na memória de um processo. | Suportado: 1 instância. Para várias, mover esses estados para um armazenamento compartilhado. |
| 5 | **Sem teste de invasão real** e sem teste em celular de verdade (só emulação). | Recomendado antes de abrir para usuários. |
| 6 | **Não se sabe** se o RCC bloqueia a conta depois de tentativas erradas, nem se oferece verificação em duas etapas. | Fora do controle do SITRAC. Os limites da seção 4 protegem deste lado, mas não substituem o RCC. |
| 7 | **Mensagens reais do RCC para senha/usuário inválidos** (`02`/`03`) nunca foram observadas. | Não foram provocadas para não arriscar bloquear a conta de teste. O login decide pelo código. |

## 7. Revisão de segurança desta entrega

Foram feitas duas coisas diferentes, e é importante não confundi-las:

1. **Revisão independente, por IA.** Um agente separado, sem o contexto da implementação, leu o código procurando falhas. Cada apontamento foi
   **conferido por mim no código** antes de qualquer correção (nenhum foi aceito só porque foi dito). Isso **não é** um teste de invasão
   nem uma auditoria profissional.
2. **Auditoria de dependências.** `npm audit`, executado contra o registro oficial por HTTPS em 2026-12-12: **0 vulnerabilidades em 301 pacotes** (103 de produção).
   O `package-lock.json` tem as 301 URLs em `https` e todas com hash de integridade. Repita periodicamente.

| Achado | Risco | O que mudou | Teste que o protege |
|---|---|---|---|
| Invalidação do cache de **obras** nunca coincidia com a chave | Dado desatualizado depois de uma escrita (violava a regra do briefing) | Troca para remoção da chave exata + descarte de buscas em andamento | `ttl-cache.test.ts`, `rcc-data.test.ts`, `api.test.ts` |
| `TRUST_PROXY=true` confiava em qualquer `X-Forwarded-For` | Atacante escolhe o próprio endereço e escapa do limite de login | `true` é recusado; aceita nº de proxies (1–10) ou lista de IPs/faixas | `env.test.ts`, `api.test.ts` (atrás de proxy) |
| Limite de login por **conta** (5 falhas) | Qualquer um trancava o dono da conta; ataque distribuído passava | Três contadores (seção 4) | `login-throttle.test.ts`, `api.test.ts` |
| Login dependia do **texto** da mensagem do RCC | Se o RCC mudasse a redação, falhas não eram contadas | No login, `01/02/03` valem por código | `client.test.ts`, `api.test.ts` |
| Regex de e-mail com custo superlinear | Um e-mail de 40 mil pontos travava o servidor por ~1,9 s por requisição | Validação linear (`isValidEmail`) e limite de tamanho | `validators.test.ts`, `contracts.test.ts` |
| Chave de sessão fraca aceita; mesma chave para cifra e HMAC | Chave previsível enfraquece a cifra | Recusa chaves previsíveis; HKDF com subchaves; etiqueta GCM de 16 bytes validada | `crypto.test.ts` |
| `.env` lido também em produção | Valores de desenvolvimento podiam vazar para produção | Em produção o `.env` **não** é lido | `env.test.ts` |
| Origens "opacas" (`file:`, `null`), `HOST` aberto à rede e `RCC_ENDPOINT` `http` sem trava | Pedidos forjados; senha do RCC em texto puro | Validação de origens, de `HOST` e do endereço do RCC (seção 2 de `docs/configuracao.md`) | `env.test.ts` |
| Escrita sem chave de repetição; limpeza da memória de repetição apagava tudo | Duplicidade de CTR; perda da proteção sob carga | Chave **obrigatória**; limpeza só remove as mais antigas e **nunca** as em andamento; `requestTimeout` | `idempotency.test.ts`, `api.test.ts`, E2E |
| Aviso "Você saiu" mesmo quando o servidor não confirmou | Pessoa em aparelho compartilhado acha que saiu e a sessão segue aberta | Aviso honesto "Não deu para confirmar a saída" | E2E (`03-sessao`) |

> **Como cada correção foi verificada.** Os testes novos foram submetidos a um *teste de mutação*: reintroduzi cada defeito original, um por vez, e
> confirmei que a suíte **falha**. Os sete defeitos reintroduzidos (obras, busca em andamento, login por código, chave obrigatória, teto da conta,
> e-mail, chave fraca) foram pegos. Depois, os arquivos voltaram ao estado correto.
>
> **Um defeito meu que o teste de navegador revelou.** A primeira correção do aviso de saída parecia pronta e passava no teste de unidade, mas o
> teste de navegador mostrou que o aviso otimista ainda vencia: o motivo era gravado antes da resposta do servidor e a tela de redirecionamento o
> lia depois. Agora o motivo só é gravado depois de saber o resultado.

## 8. Auditoria de segurança e preparação para produção (2026-12-12)

Auditoria pedida depois da entrega, com ataques reais contra a API (`server/test/app/seguranca-auditoria.test.ts`, 26 testes), contra o servidor compilado em modo produção
(porta própria, RCC oficial só para a rota de prefeituras) e com varredura de segredos. Antes de mexer em qualquer coisa foi feito um ponto de restauração (arquivo compactado do projeto sem
`node_modules`, `dist` e `.env`, guardado fora do projeto).

### 8.1 Resultado por item

| Nº | Verificação | Resultado | Evidência resumida |
|---|---|---|---|
| 1 | Chaves de API protegidas | APROVADO | O SITRAC não usa chave de API: usa o usuário e a senha do RCC de cada transportador, só no servidor, cifrados na sessão. O pacote da interface não contém o endereço do RCC nem nome de variável sensível. |
| 2 | `.env` nunca exposto | APROVADO | Em produção o servidor só entrega `dist/web`; 23 caminhos de ataque e rotas indevidas (`/.env`, `..%2f`, `%2e%2e`, `..\\`, `/package.json`, mapas de código) devolveram 404 ou a página da interface. O build não leva o `.env` ao navegador. Em produção o `.env` nem é lido. |
| 3 | Nenhuma senha no código | APROVADO | `scan:segredos`: OK. Valores do `.env` procurados também em `dist`, relatórios, rastros do navegador e docs: nenhuma ocorrência. As contas do RCC **simulado** são fictícias e só valem nele. |
| 4 | Não confiar em IDs e dados de identidade enviados pela tela | APROVADO | `cityCode`, `username`, `tenant`, `isAdmin`, `role` na URL ou no corpo são ignorados; a identidade vem só da sessão. |
| 5 | Isolamento entre transportadores | APROVADO | B não envia, não consulta e não altera a CTR de A; mesma Idempotency-Key em duas contas não repete o resultado da outra; cookie de A com token CSRF de B é recusado; caches isolados. |
| 6 | Regras do Storage protegidas | NÃO APLICÁVEL | O SITRAC não tem armazenamento de arquivos. |
| 7 | Área administrativa protegida | NÃO APLICÁVEL **(desatualizado: o painel `/admin` foi criado depois desta auditoria; ver seção 9)** | Na data da auditoria não existia área administrativa; `/admin`, `/api/admin`, `/api/debug` e similares respondiam 404. (O RCC simulado tem comandos de administração, mas é ferramenta de teste e não entra no pacote de produção.) |
| 8 | Debug desativado em produção | APROVADO | Sem rotas de depuração; log `info`; stack só no log interno. Falha encontrada e corrigida: ver 8.2. |
| 9 | Erros sem detalhes internos | APROVADO | JSON quebrado, tipo errado, rota inexistente, método não permitido, URL malformada, falha de rede e XML hostil: sem stack, sem caminho, sem texto do framework. |
| 10 | Validação de entradas no backend | APROVADO | Esquemas no servidor; corpo acima de 128 KB: 413; 5000 resíduos, objetos no lugar de números, campos a mais: recusados sem chamar o RCC. |
| 11 | Sanitização e escaping adequados | APROVADO | A interface não usa `dangerouslySetInnerHTML` nem `eval`; CSP sem `unsafe-inline`/`unsafe-eval`; nomes com `<`, `&` e `'` são escapados no XML enviado ao RCC (não dá para injetar elementos); o link da ficha só aceita http(s) de domínio do RCC. |
| 12 | Upload protegido | NÃO APLICÁVEL | Não há upload. |
| 13 | Proteção contra SQL Injection | NÃO APLICÁVEL **(desatualizado: há um Postgres só de CEPs, ver seção 9)** | Na data da auditoria não havia banco de dados. Textos de injeção SQL foram enviados mesmo assim: não geram erro 500 nem chegam ao RCC. |
| 14 | Limite de tentativas e rate limiting | PARCIAL | Login: três contadores (conta, endereço, par), sem bloqueio permanente; limite geral de 600 pedidos por minuto por endereço (provado com rajada); corpo limitado. **Limitação:** os contadores ficam em memória, então só valem para **uma instância**. |
| 15 | Git sem credenciais vazadas | NÃO VALIDADO | A pasta **não é um repositório Git**: não há histórico para auditar. Se for versionado, rode `npm run scan:segredos` antes do primeiro commit e uma ferramenta de histórico (gitleaks ou semelhante) depois. |
| 16 | Headers e CORS configurados corretamente | APROVADO | CSP (tudo `'self'`), HSTS, nosniff, Referrer-Policy, X-Frame-Options/frame-ancestors, COOP/CORP, `no-store` na API, sem `X-Powered-By`. Não há CORS: preflight e requisições de origens estranhas não recebem `Access-Control-Allow-*`. |

### 8.2 Vulnerabilidades encontradas

| Id | Gravidade | Onde | Evidência | Correção | Reteste |
|---|---|---|---|---|---|
| A-1 | MÉDIA | `.env.example` | Três linhas com valores reais de teste do RCC, em um arquivo que o `.gitignore` manda versionar. | Valores apagados; variáveis que faltavam acrescentadas; comentário de `TRUST_PROXY` corrigido. | `scan:segredos` OK; o exemplo carrega pela validação de configuração. |
| A-2 | BAIXA | Tratamento de erros | Endereço malformado (`/%`) devolvia o erro **padrão do Fastify**, com o código `FST_ERR_BAD_URL` e o texto da biblioteca. | `frameworkErrors` em `server/src/app.ts`: resposta 400 genérica com identificador do pedido. | Teste de erros genéricos passa; `/%` em produção: 400 sem texto do framework. |
| A-3 | INFORMATIVA | Ponto de restauração | O arquivo de restauração criado no início continha o `.env.example` antigo. | O `.env.example` foi retirado do arquivo. | Conferido. |

Nenhuma vulnerabilidade **crítica** ou **alta** foi encontrada. A-1 só vira risco de verdade se o arquivo for versionado ou compartilhado.

### 8.3 O que **não** foi provado

- **Teste de invasão por pessoas** e teste de carga: não feitos. Os ataques acima foram escritos por quem construiu o sistema.
- **Várias instâncias do servidor:** sessões, limites de tentativa e idempotência são em memória; com mais de uma instância o sistema se comporta de forma incorreta (veja `docs/implantacao.md`).
- **HTTPS, proxy e `TRUST_PROXY` reais:** testados só com cabeçalhos simulados.
- **Histórico do Git:** não existe.
- **Comportamento do RCC** sob bloqueio de conta, 2FA e os textos reais de login 02/03: nunca observados.

### 8.4 Parecer

**APTO para publicação em uma única instância, atrás de HTTPS e proxy configurados como em `docs/implantacao.md`, depois que a senha de teste do RCC for trocada.** Não é apto para várias instâncias. A publicação só deve acontecer com a autorização do responsável pelo projeto; nada foi publicado.

## 9. Painel de administração, assinaturas, banco de CEP e privacidade (LGPD)

Itens que surgiram **depois** da auditoria da seção 8 e que ela não cobre (o painel `/admin`, a lista de assinaturas e o banco de CEPs):

- **Painel `/admin`** (só com `ADMIN_ATIVO=true`): login próprio (scrypt), segundo fator (TOTP), limite de tentativas, cookie `__Host-sitrac.adm`, Origin + CSRF e **histórico de ações** (`auditoria.ts`). O histórico guarda o **IP truncado** (`203.0.113.0`) e apaga sozinho registros com mais de `AUDITORIA_RETENCAO_DIAS` (180 por padrão). Não guarda senha nem o e-mail do cliente.
- **Lista de assinaturas** (`ASSINATURAS_ARQUIVO`): JSON com empresa, prefeitura, usuários do RCC e e-mail de contato. Gravação atômica, permissão 600. **Não é cifrada em repouso** (pendência).
- **Banco de CEPs** (Postgres, `CEP_DATABASE_URL`): guarda só endereço público por CEP, sem vínculo com pessoa.
- **Logs do servidor:** sem cookie, senha, corpo, query string nem IP. Em `deploy/j4core/start.sh` o log é rotacionado a cada partida e os arquivos com mais de 30 dias são apagados.
- **Privacidade:** política pública em `/privacidade` (`web/src/pages/privacidade.tsx`) e relatório de conformidade em [`docs/lgpd-auditoria.md`](lgpd-auditoria.md).
