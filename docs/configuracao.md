# Configuração

Tudo que muda entre desenvolvimento, teste e produção entra por **variáveis de ambiente**, lidas **uma vez** na
inicialização e validadas por `server/src/config/env.ts`. Se algo estiver errado, o servidor **não sobe** e lista **todos**
os problemas de uma vez (sem imprimir valores secretos).

> Quem lê o `.env`: o servidor (`npm run dev:server`, `npm start`) e o `npm run rcc:smoke`. **Em produção
> (`NODE_ENV=production`) o arquivo `.env` NÃO é lido**: as variáveis precisam vir do ambiente do processo (painel da
> hospedagem, `systemd`, contêiner). O `.env` nunca vai para o repositório (`.gitignore`) e uma variável já definida no
> ambiente **não** é sobrescrita pelo arquivo.

## 1. Variáveis do servidor

| Variável | Padrão | Obrigatória? | O que faz |
|---|---|---|---|
| `NODE_ENV` | `development` | — | `development`, `production` ou `test`. Produção liga cookie `__Host-` + `Secure`, HSTS, `upgrade-insecure-requests` e serve a interface web. |
| `HOST` | `127.0.0.1` | — | Endereço em que o servidor escuta. |
| `ALLOW_NON_LOOPBACK_HOST` | `false` | — | Fora de produção, `HOST` diferente de loopback (`127.x`, `::1`, `localhost`) é **recusado** (a chave de sessão pode ser temporária e o cookie não é `Secure`). Esta chave libera, só para testar numa rede de confiança. |
| `PORT` | `3001` | — | Porta (0–65535). |
| `PUBLIC_ORIGIN` | `http://localhost:<PORT>` fora de produção | **Sim, em produção** | Endereço pelo qual o navegador abre o SITRAC (esquema + host + porta). Em produção tem de ser `https`. É a origem aceita nas requisições que alteram dados. |
| `ALLOWED_ORIGINS` | vazio | — | Origens extras aceitas, separadas por vírgula (ex.: o Vite em `http://localhost:5173` no desenvolvimento). Só `http`/`https` (nunca `file:` ou `null`); em produção só `https`. |
| `SESSION_ENCRYPTION_KEY` | gerada na hora fora de produção | **Sim, em produção** | Chave de 32 bytes (base64 ou 64 hexadecimais) que cifra a senha do RCC guardada na sessão. Chaves previsíveis (menos de 12 valores de byte distintos) são recusadas. Sem ela fora de produção, uma chave temporária é criada e **as sessões somem a cada reinício**. Gerar: `openssl rand -base64 32`. |
| `SESSION_IDLE_MINUTES` | `30` | — | Sessão termina após esse tempo sem uso (1–1440). |
| `SESSION_MAX_HOURS` | `8` | — | Duração máxima da sessão, mesmo com uso (1–72). |
| `TRUST_PROXY` | vazio (= sem proxy) | **Sim, atrás de proxy** | Ver a seção 2. **`true` é recusado** de propósito. |
| `LOG_LEVEL` | `silent` em teste, `info` em produção, `debug` no resto | — | `fatal`, `error`, `warn`, `info`, `debug`, `trace` ou `silent`. Os logs nunca levam cookie, token, senha, corpo nem a query string. |
| `ASSINATURAS_ARQUIVO` | vazio (= controle desligado, todos entram) | **Recomendada em produção** | Caminho do arquivo JSON com a lista de clientes liberados. Com ele, quem não está na lista ou está suspenso não entra. Ver [`assinaturas.md`](assinaturas.md). Mantenha o arquivo fora do repositório e em disco persistente. |
| `ASSINATURAS_CARENCIA_DIAS` | `5` | — | Dias de aviso depois do `vencimento` de um cliente antes do bloqueio automático (0–90). |
| `AUDITORIA_RETENCAO_DIAS` | `180` | — | Quantos dias o histórico do painel é mantido (30–3650). Os registros mais velhos são apagados sozinhos na partida e uma vez por dia. O IP é guardado truncado (`203.0.113.0`). |
| `ASSINATURAS_AUDITORIA` | `<ASSINATURAS_ARQUIVO>.auditoria.jsonl` | — | Arquivo do histórico de alterações do painel de administração (uma linha JSON por ação, sem senhas). Também não pode ficar numa pasta servida ao navegador. |
| `ADMIN_ATIVO` | `false` | — | Liga o painel de administração em `/admin`. Desligado, as rotas `/admin/api/*` não existem (404). Exige `ASSINATURAS_ARQUIVO` e `ADMIN_CREDENCIAIS`. Ver [`assinaturas.md`](assinaturas.md). |
| `ADMIN_CREDENCIAIS` | vazio | **Sim, com `ADMIN_ATIVO`** | Administradores no formato `usuario:hash`, separados por vírgula. O hash (scrypt, nunca a senha) sai de `npm run admin:senha -- <usuario>`. |
| `ADMIN_TOTP` | vazio | Recomendado | Segundo fator do painel: `usuario:segredo` (base32), separados por vírgula; o usuário precisa existir em `ADMIN_CREDENCIAIS`. Quem tem segredo só entra com senha **e** o código de 6 dígitos do app autenticador. Gerado por `npm run admin:totp -- <usuario>`. |
| `SERVE_WEB` | `false` (sempre ligado em produção) | — | O servidor entrega a interface compilada. Só funciona se `WEB_DIST_DIR/index.html` existir (`npm run build`). |
| `WEB_DIST_DIR` | `dist/web` | — | Pasta da interface compilada. |

## 2. Atrás de um proxy reverso (`TRUST_PROXY`)

O limite de tentativas de login usa o **endereço do cliente**. Se o SITRAC estiver atrás de um proxy (Nginx, Railway,
Cloudflare…), sem esta variável todos os clientes parecem ter o endereço do proxy; com ela mal configurada, **quem faz a
requisição escolhe o próprio endereço** escrevendo `X-Forwarded-For` e escapa do limite. Por isso:

| Valor | Significado |
|---|---|
| vazio, `0`, `false` | Nenhum proxy: vale o endereço da conexão. É o padrão. |
| `1` a `10` | Existem **N proxies seus** na frente do servidor (1 = um Nginx/Railway). O cliente é o primeiro endereço **de fora**, contando **da direita** de `X-Forwarded-For`; o que o cliente escreve à esquerda não conta. |
| lista de IPs/faixas | Endereços dos proxies, separados por vírgula: `10.0.0.0/8`, `203.0.113.5`, `loopback`, `linklocal`, `uniquelocal`. Faixa `/0` é recusada (cobre a internet inteira). |
| `true`, `sim`, `yes`, `on` | **Recusado** na inicialização, com mensagem explicando o risco. |

Em produção, sem `TRUST_PROXY` o servidor registra um aviso na inicialização lembrando de configurá-lo caso exista proxy.

## 3. Variáveis do RCC

| Variável | Padrão | O que faz |
|---|---|---|
| `RCC_ENDPOINT` | `https://ws.coletas.online/WSColetas.asmx` | Endereço do serviço. Tem de ser `https`. `http` só vale para `localhost`, `127.x`, `::1` e nomes `.test`/`.localhost` **fora de produção** (para o RCC simulado), ou com `RCC_ALLOW_INSECURE_ENDPOINT`. Usuário e senha dentro do endereço são recusados. Se o endereço não for `ws.coletas.online`, a interface mostra o aviso **"ambiente de demonstração: o RCC é simulado"**. |
| `RCC_ALLOW_INSECURE_ENDPOINT` | `false` | Libera `http` para um endereço que não seja de teste. **Proibido em produção.** A senha do RCC viajaria sem criptografia. |
| `RCC_TIMEOUT_READ_MS` | `40000` | Tempo máximo de uma consulta (1000–300000). Uma nova tentativa é feita só em leitura. |
| `RCC_TIMEOUT_WRITE_MS` | `60000` | Tempo máximo de uma escrita. **Escritas nunca são repetidas sozinhas.** |
| `RCC_MAX_CONCURRENCY` | `8` | Chamadas simultâneas ao RCC, somando todos os transportadores (1–64). Há uma fila; se encher, o usuário recebe "muitas consultas ao mesmo tempo". |
| `RCC_FEATURE_EXCLUI_CTR` | `false` | Liga a exclusão de CTR (`ExcluiCTR`, **não documentado** pelo RCC). Ver [`docs/rcc/integracao.md`](rcc/integracao.md), seção 7. Mantenha desligada até o RCC confirmar as regras e os códigos. |
| `RCC_FICHA_ALLOWED_HOSTS` | `coletasonline.com.br,coletas.online` (e subdomínios) | Domínios aceitos no link da ficha de impressão. Quando definida, **substitui** a lista padrão. |

## 4. Credenciais de teste (`RCC_TEST_*`)

Servem **apenas** ao teste de fumaça contra o serviço real (`npm run rcc:smoke`). **O servidor não as lê**: ele só usa o que a
pessoa digita no login.

| Variável | Conteúdo |
|---|---|
| `RCC_TEST_CITY_CODE` | código da prefeitura de teste |
| `RCC_TEST_USERNAME` | usuário de teste |
| `RCC_TEST_PASSWORD` | senha de teste |

Regras:

1. Os valores ficam **só no `.env`** (ignorado pelo Git) ou no ambiente do processo. Nunca em código, em configuração
   versionada, no frontend, em documentação ou em logs.
2. O `.env.example` deve trazer **apenas os nomes**, sem valores. **Atenção:** ver o alerta na seção 6 de
   [`docs/seguranca.md`](seguranca.md): nesta entrega o `.env.example` ainda contém valores e precisa ser limpo.
3. O E2E (Playwright) **não usa** essas credenciais: roda contra o RCC simulado, com contas fictícias que só existem lá.

## 5. Como configurar

Desenvolvimento (RCC simulado, nada de real é tocado):

```powershell
npm install
npm run mock:rcc                       # RCC simulado em http://localhost:4010
```

Em outro terminal, com estas variáveis no `.env` (ou no ambiente):

```
RCC_ENDPOINT=http://localhost:4010/WSColetas.asmx
PUBLIC_ORIGIN=http://localhost:5173
ALLOWED_ORIGINS=http://localhost:5173
RCC_FICHA_ALLOWED_HOSTS=localhost
```

```powershell
npm run dev                            # API em :3001 e interface (Vite) em :5173
```

Contra o RCC **oficial** (somente leitura, com as credenciais de teste no `.env`):

```powershell
npm run rcc:smoke                      # só consultas
npm run rcc:smoke -- --escritas-seguras   # + escritas sobre a CTR inexistente ZZ-00000000 (o RCC recusa; nada é gravado)
```

Produção: ver [`docs/implantacao.md`](implantacao.md).
