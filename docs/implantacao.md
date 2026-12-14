# Implantação

> **O que foi e o que não foi verificado.** O build de produção (`npm run build`) é gerado e usado pelo E2E (que roda em `NODE_ENV=test`). O **modo
> `NODE_ENV=production`** foi iniciado localmente (porta de teste, chave descartável) e conferido: sobe, entrega a interface, emite os cabeçalhos de
> segurança (CSP, HSTS, `nosniff`, `no-store`), mostra o aviso de `TRUST_PROXY` e recusa origem estranha, corpo que não é JSON e acesso sem sessão. **Nenhuma
> implantação em servidor ou hospedagem foi feita**, e o Dockerfile e a configuração de proxy abaixo são **exemplos não testados**.

## 1. Requisitos

- **Node.js 22 ou superior** (desenvolvido e testado com o 24).
- **HTTPS na frente do servidor** (proxy reverso ou a própria plataforma). Em produção o cookie é `__Host-` + `Secure`: sem HTTPS o navegador não o aceita e **ninguém consegue entrar**.
- Saída para `https://ws.coletas.online` (porta 443).
- **Uma única instância** do servidor (as sessões, o cache, os limites de login e a repetição segura ficam na memória do processo; ver `docs/seguranca.md`, seção 6.3).

## 2. Variáveis obrigatórias em produção

| Variável | Valor |
|---|---|
| `NODE_ENV` | `production` |
| `PUBLIC_ORIGIN` | o endereço **https** público, ex.: `https://sitrac.suaempresa.com.br` |
| `SESSION_ENCRYPTION_KEY` | 32 bytes aleatórios: `openssl rand -base64 32` (guarde no cofre de segredos da hospedagem; trocá-la derruba as sessões) |
| `TRUST_PROXY` | **`1`** se há um proxy na frente (ver `docs/configuracao.md`, seção 2). `true` é recusado |

Em produção o `.env` **não é lido**: as variáveis precisam estar no ambiente do processo. As demais (`HOST`, `PORT`, tempos, `RCC_*`) têm padrões
adequados; veja a lista completa em [`docs/configuracao.md`](configuracao.md). **Não** defina `RCC_ENDPOINT` para o RCC oficial (é o padrão) e **nunca** use `RCC_TEST_*`
no servidor: elas não são lidas e só servem ao `npm run rcc:smoke`.

## 3. Passo a passo

```powershell
npm ci                    # instala exatamente o que está no package-lock.json
npm run typecheck
npm test                  # unidade e integração
npm run build             # gera dist/web (interface) e dist/server (servidor)
npm start                 # node dist/server/main.js
```

Verificação rápida depois de subir:

```powershell
curl https://sitrac.suaempresa.com.br/api/saude
# {"ok":true,"versao":"0.1.0","ambiente":{"tipo":"oficial","rotulo":"RCC oficial"}}
```

`"tipo":"oficial"` confirma que o servidor aponta para o RCC oficial; `"simulado"` significa que `RCC_ENDPOINT` aponta para outro lugar e as telas mostram o aviso de demonstração.

## 4. Exemplo de proxy reverso (Nginx) — não testado

```nginx
server {
  listen 443 ssl http2;
  server_name sitrac.suaempresa.com.br;
  # ssl_certificate / ssl_certificate_key ...

  location / {
    proxy_pass http://127.0.0.1:3001;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-For $remote_addr;      # SOBRESCREVE: não repasse o que o cliente mandou
    proxy_set_header X-Forwarded-Proto https;
    proxy_read_timeout 90s;                              # o servidor espera até 60 s por uma escrita no RCC
  }
}
```

Com `proxy_set_header X-Forwarded-For $remote_addr` o cabeçalho que o cliente escreveu é descartado, e `TRUST_PROXY=1` está correto. Se usar
`$proxy_add_x_forwarded_for`, o que o cliente escreveu fica à esquerda e o endereço real (o que o Nginx enxergou na conexão) é acrescentado à direita; o SITRAC lê **da direita** e continua correto com `TRUST_PROXY=1`.

## 5. Exemplo de Dockerfile — não testado

```dockerfile
FROM node:24-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build

FROM node:24-slim
WORKDIR /app
ENV NODE_ENV=production
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
COPY --from=build /app/dist ./dist
USER node
EXPOSE 3001
# HOST precisa aceitar conexões do contêiner (em produção qualquer HOST é permitido)
ENV HOST=0.0.0.0 PORT=3001
CMD ["node", "dist/server/main.js"]
```

O servidor compilado (`dist/server/main.js`) contém só o código do SITRAC e o de `shared/`; as bibliotecas (`fastify`, `zod`, `fast-xml-parser`, `@fastify/*`) ficam em `node_modules`, por isso a imagem final precisa de `npm ci --omit=dev`. **Rode o contêiner uma vez antes de confiar nele**: este exemplo não foi executado.

## 6. Operação

- **Saúde:** `GET /api/saude` (não consulta o RCC; responde mesmo com o RCC fora do ar).
- **Logs:** JSON, uma linha por evento, em `stdout`. Cada requisição tem um `x-request-id`, devolvido ao usuário nos erros internos para o suporte localizar. **Nunca** há cookie, token, senha, corpo nem a query string nos logs.
- **Reiniciar ou atualizar** desloga todos os usuários (as sessões estão na memória). Avise antes, ou faça em horário de pouco uso.
- **Encerramento:** o servidor trata `SIGINT` e `SIGTERM` e fecha as conexões em ordem.
- **Backup:** o SITRAC não guarda dados operacionais: tudo vem do RCC. O único banco é o de CEPs (abaixo), que é só um cache e pode ser recriado. O que precisa ser guardado são as variáveis de ambiente (em especial `SESSION_ENCRYPTION_KEY` e `CEP_DATABASE_URL`) e o código.
- **Busca de CEP:** ao digitar o CEP do gerador ou da obra, o formulário chama `GET /api/cep/:cep` (exige sessão, 60 por minuto por endereço). O servidor procura primeiro no banco próprio (Postgres, tabela `cep`, variável `CEP_DATABASE_URL`); se não achar, consulta o ViaCEP (`CEP_VIACEP_URL`) e grava a resposta. Se o banco ou o ViaCEP falharem, a pessoa escreve o endereço à mão. Tabela: `cep(cep char(8) PK, logradouro, bairro, localidade, uf, criado_em)`. O banco de produção está num projeto Neon chamado `sitrac` (região São Paulo).
- **Dependências:** rode `npm audit` periodicamente (na entrega: 0 vulnerabilidades).

## 7. Antes de abrir para usuários

1. `npm run scan:segredos` termina com `OK` e o `.env.example` tem só nomes (ver `docs/seguranca.md`, seção 6.1).
2. A senha de teste do RCC que esteve no `.env.example` foi trocada.
3. `npm run rcc:smoke` com as credenciais de teste confere o login e as leituras contra o RCC oficial.
4. **Homologar as escritas** numa prefeitura de teste, seguindo o roteiro de `docs/rcc/integracao.md` (seção 10). **Nenhum caminho de sucesso de escrita foi verificado no serviço real.**
5. Testar as telas em **um celular de verdade** (só emulação foi usada).
6. `TRUST_PROXY` conferido: tente entrar 6 vezes com um **usuário que não existe** (assim nenhuma conta real é arriscada) e veja o bloqueio valer **para você**; uma segunda pessoa, de outro endereço, deve conseguir tentar normalmente. Se o bloqueio atingir todo mundo, o servidor está enxergando só o endereço do proxy.
7. Um teste de invasão ou revisão externa, se a base de usuários for relevante.

## J4 Core: publicado em `https://sitrac.spaceapps.online` (2026-12-12)

O SITRAC roda num **Samsung Galaxy J4 Core** (Android 8.1, ARM 32 bits, 858 MB de RAM) que serve os sites de `spaceapps.online` por um túnel nomeado da Cloudflare. A descrição do servidor
está em `D:\Documentos\deepseek-harness\default-workspace\j4core-demo\README.md`. Isto aqui é o que é específico do SITRAC.

| Item | Valor |
|---|---|
| Endereço | `https://sitrac.spaceapps.online` (CNAME proxied para o túnel `j4core`, criado com `cloudflared tunnel route dns`) |
| Processo | `node dist/server/main.js` em `~/sitrac` (Node 26 do Termux), `127.0.0.1:3210`, cerca de 55 MB de RAM |
| Túnel | `config.yml` ganhou `sitrac.spaceapps.online → http://127.0.0.1:3210` (antes do `http_status:404`) |
| Supervisão | `~/watchdog.sh` ganhou um bloco que recria o SITRAC em até 30 s se ele cair |
| Segredos | `~/sitrac/.env.prod` (permissão 600, **só no celular**): `SESSION_ENCRYPTION_KEY` aleatória gerada lá, `TRUST_PROXY=1`, `PUBLIC_ORIGIN=https://sitrac.spaceapps.online`, `NODE_ENV=production`. Nada disso vai ao Git. |
| RCC | o oficial (`https://ws.coletas.online`); o celular o alcança normalmente |

### Atualizar

Com o celular no cabo ou com adb por Wi-Fi, no PC:

```powershell
.\deploy\j4core\atualizar.ps1
```

Compila, monta o pacote só de JavaScript (o celular não compila), confere a integridade, instala numa pasta de espera, troca `dist` e `node_modules`, reinicia e confere o endereço público.
Se a versão nova não responder em 60 s, a anterior volta sozinha. O `.env.prod` nunca é tocado.

### O que mudou nos arquivos do servidor

`watchdog.sh` e `config.yml` do celular foram alterados (cópias de segurança do original ficaram fora do projeto). Eu também apliquei a mesma alteração nas cópias que o
redeploy do portal usa (`SpaceAppsPage\deploy\j4core\watchdog.sh` e `config.yml`) e em `j4core-demo\watchdog.sh`; sem isso, um redeploy do portal apagaria a rota e a supervisão do SITRAC.

### Limites que valem para este servidor

- **Uma instância**, no aparelho. Se o celular desligar (bateria, reinício), o SITRAC cai e **todos saem da sessão**; depois de um reinício do aparelho nada sobe sozinho, é preciso religar com `j4core.cmd restart-all` (com cabo).
- O túnel precisa subir em **primeiro plano** (`tunnel-fg.sh`): em segundo plano o `cloudflared` trava neste aparelho. Foi assim que o túnel foi religado depois da mudança do `config.yml`.
- A listagem de prefeituras e o login dependem do RCC e do Wi-Fi do aparelho; a primeira consulta leva alguns segundos.
- Ainda valem as pendências da seção 8 do `docs/seguranca.md` (trocar a senha de teste do RCC, teste de invasão por pessoas).

### Login por usuário (assinaturas ligadas)

Com `ASSINATURAS_ARQUIVO` definido, a tela inicial é só usuário e senha: o servidor descobre a prefeitura pela lista de clientes e confere a senha no RCC.
Se o mesmo login estiver em mais de uma prefeitura, a pessoa escolhe entre todas as vinculadas, desde que a senha tenha valido em ao menos uma (nenhuma sessão é criada antes da escolha; o RCC confere a senha de novo na prefeitura escolhida).
Usuário fora da lista e senha errada recebem a mesma resposta. Sem a lista (desenvolvimento e testes) a escolha da prefeitura continua sendo o primeiro passo.
No painel `/admin`, o cadastro de cliente escolhe a prefeitura numa lista lida do RCC (`ListaPrefeituras`); um código fora dessa lista é recusado.
A sessão que termina (inatividade, fim do prazo, servidor reiniciado, acesso suspenso) tira a pessoa da tela sozinha: o navegador confere ao voltar para a aba e quando o tempo vence, sem precisar clicar.

## Mapa da CTR

Na tela de uma CTR, a seção "Obra" mostra o endereço no mapa.

- **Endereço → ponto:** o servidor lê o endereço da obra da própria CTR no RCC e pergunta o ponto ao Nominatim (OpenStreetMap), no máximo 1 pedido por segundo. Tenta rua com número, depois só a rua, o bairro e a cidade; quando não acha o número exato, a tela avisa que a localização é aproximada.
- **Cache:** cada ponto é guardado no mesmo banco Neon dos CEPs, na tabela `geocodificacao` (chave = hash do endereço, latitude, longitude e precisão; o texto do endereço não é gravado). Sem banco, o ponto fica só na memória e é refeito após reiniciar.
- **Tabela:** `CREATE TABLE geocodificacao (chave char(64) PRIMARY KEY, lat double precision NOT NULL, lon double precision NOT NULL, precisao text NOT NULL, criado_em timestamptz NOT NULL DEFAULT now())`.
- **Imagens do mapa:** o navegador baixa direto de `tile.openstreetmap.org` (única origem externa liberada na CSP). O uso é leve e com atribuição, como a política do OpenStreetMap pede; se o volume crescer, troque por um provedor de mapas próprio ou pago.
- **Falhas:** mapa fora do ar nunca atrapalha a CTR; a seção mostra o aviso e o resto da tela segue normal.
- **Variáveis:** `GEOCODE_URL` e `GEOCODE_USER_AGENT` (opcionais). A política do Nominatim pede identificação do programa; se ele começar a recusar pedidos, ponha um contato no `GEOCODE_USER_AGENT` do `.env.prod`.
