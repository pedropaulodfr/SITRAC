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
- **Backup:** não há banco nem arquivo de dados. O que precisa ser guardado são as variáveis de ambiente (em especial `SESSION_ENCRYPTION_KEY`) e o código.
- **Dependências:** rode `npm audit` periodicamente (na entrega: 0 vulnerabilidades).

## 7. Antes de abrir para usuários

1. `npm run scan:segredos` termina com `OK` e o `.env.example` tem só nomes (ver `docs/seguranca.md`, seção 6.1).
2. A senha de teste do RCC que esteve no `.env.example` foi trocada.
3. `npm run rcc:smoke` com as credenciais de teste confere o login e as leituras contra o RCC oficial.
4. **Homologar as escritas** numa prefeitura de teste, seguindo o roteiro de `docs/rcc/integracao.md` (seção 10). **Nenhum caminho de sucesso de escrita foi verificado no serviço real.**
5. Testar as telas em **um celular de verdade** (só emulação foi usada).
6. `TRUST_PROXY` conferido: tente entrar 6 vezes com um **usuário que não existe** (assim nenhuma conta real é arriscada) e veja o bloqueio valer **para você**; uma segunda pessoa, de outro endereço, deve conseguir tentar normalmente. Se o bloqueio atingir todo mundo, o servidor está enxergando só o endereço do proxy.
7. Um teste de invasão ou revisão externa, se a base de usuários for relevante.
