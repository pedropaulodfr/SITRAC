# SITRAC — Sistema Integrado de Transporte e Controle de Caçambas

> **Sua operação sob controle.**

Plataforma web para empresas transportadoras de resíduos da construção civil emitirem e acompanharem **CTRs** (Controle de Transporte de Resíduos) e operarem suas **caçambas**
(enviar à obra, retirar, enviar basculante), usando o serviço oficial **RCC / Coletas Online** (SOAP) como **única fonte da verdade**.
O SITRAC não tem banco de dados, não guarda CTR e não cadastra usuários: a pessoa escolhe a prefeitura, entra com o **mesmo usuário e senha do RCC** e tudo o que vê vem de uma consulta ao RCC feita naquele momento.

## Estado da entrega (leia antes de usar)

| | |
|---|---|
| **Funciona e foi testado** | as 14 telas; leituras do RCC **oficial** (prefeituras, login, listas, CTRs por situação, ficha, obras); todas as operações contra o **RCC simulado** do projeto |
| **Testes** | 371 de unidade/integração e 153 de navegador em 3 dispositivos (151 passaram, 2 ignorados por desenho, nenhum falhou); `docs/testes.md` |
| **Não verificado no serviço oficial** | o **sucesso** de emitir CTR, enviar e retirar caçamba e enviar basculante. Só se fez, no oficial, leitura e escrita sobre uma CTR inexistente. Falta homologar numa prefeitura de teste (`docs/rcc/integracao.md`, seção 10) |
| **Desligado de propósito** | **exclusão de CTR** (`ExcluiCTR` existe no serviço, mas não é documentado): `docs/adr/0005-exclusao-de-ctr-desligada.md` |
| **Sem celular de verdade** | o uso em celular foi verificado em emulação; teste em aparelhos reais antes de liberar |
| **Segurança** | auditoria feita em 2026-12-12: nenhuma vulnerabilidade crítica ou alta; **troque a senha de teste do RCC** (ela foi exibida durante o desenvolvimento); só vale para **uma instância**; veja `docs/seguranca.md`, seção 8 |

O briefing pediu que nada seja simulado como se fosse oficial: quando o RCC é o simulado, **todas as telas mostram uma faixa permanente** avisando que os dados são fictícios.

## Requisitos

- Node.js 22 ou superior (desenvolvido com o 24) e npm.
- Para os testes de navegador: `npx playwright install chromium`.

## Começando (modo demonstração, com o RCC simulado)

```powershell
npm ci
npm run mock:rcc
```

Em outro terminal, crie um arquivo `.env` na raiz com:

```
RCC_ENDPOINT=http://localhost:4010/WSColetas.asmx
PUBLIC_ORIGIN=http://localhost:5173
RCC_FICHA_ALLOWED_HOSTS=localhost
```

```powershell
npm run dev
```

Abra <http://localhost:5173>. As contas fictícias do simulado estão em `tools/mock-rcc/core.ts` (`DEFAULT_ACCOUNTS`) e só valem nele.

## Usando o RCC oficial

Por padrão o servidor aponta para `https://ws.coletas.online/WSColetas.asmx`. As credenciais de **teste** (usadas só pelo comando de verificação, nunca pelo servidor) ficam no `.env`:
`RCC_TEST_CITY_CODE`, `RCC_TEST_USERNAME` e `RCC_TEST_PASSWORD`. Para conferir a conexão e as leituras, **sem gravar nada**:

```powershell
npm run rcc:smoke
```

Configuração completa e todas as variáveis: [`docs/configuracao.md`](docs/configuracao.md). **Nunca** coloque credenciais no código, no `.env.example`, na interface, em logs ou na documentação.

## Comandos

| Comando | Para quê |
|---|---|
| `npm run dev` | servidor (porta 3001) e interface (porta 5173) com recarga automática |
| `npm run mock:rcc` | RCC simulado (porta 4010) |
| `npm test` | testes de unidade e integração (Vitest) |
| `npm run test:e2e` | testes de navegador (Playwright), sobem o simulado e o app compilado sozinhos |
| `npm run typecheck` | confere os tipos do servidor, da interface e dos testes |
| `npm run build` e `npm start` | gera `dist/` e inicia o servidor de produção |
| `npm run rcc:smoke` | verificação **real** contra o RCC oficial (só leitura; `-- --escritas-seguras` também faz recusas sobre CTR inexistente) |
| `npm run scan:segredos` | procura no projeto valores do `.env` e exemplos com valores |
| `npm run docs:diagramas` | regenera os diagramas de `docs/diagramas` |

## Como o projeto está organizado

```
server/   servidor Fastify: sessão, segurança, cache, cliente SOAP do RCC e rotas /api
web/      interface React (14 telas) e sistema visual (tokens CSS)
shared/   contratos, validações e situações da CTR, usados pelos dois lados
tools/    RCC simulado, verificação real, varredor de segredos, gerador de diagramas
e2e/      testes de navegador (computador, tablet, celular)
docs/     documentação técnica, referência do RCC, diagramas e decisões (ADRs)
```

## Documentação

| | |
|---|---|
| [`docs/arquitetura.md`](docs/arquitetura.md) | visão geral, stack, estrutura, fluxos |
| [`docs/rcc/integracao.md`](docs/rcc/integracao.md) | o serviço do RCC: métodos, parâmetros, códigos de retorno, **25 divergências** entre a documentação oficial e o serviço |
| [`docs/configuracao.md`](docs/configuracao.md) | variáveis de ambiente e como configurar |
| [`docs/seguranca.md`](docs/seguranca.md) | credenciais, sessão, CSRF, limites, revisão de segurança e pendências |
| [`docs/cache.md`](docs/cache.md) | o que é guardado, por quanto tempo e como é isolado |
| [`docs/testes.md`](docs/testes.md) | estratégia, resultados, o que é real e o que é simulado, o que falta testar |
| [`docs/implantacao.md`](docs/implantacao.md) | como publicar e operar (exemplos de proxy e contêiner **não testados**) |
| [`docs/criterios-de-aceite.md`](docs/criterios-de-aceite.md) | os 21 critérios do briefing, um a um, com a evidência |
| [`docs/diagramas/`](docs/diagramas/README.md) | arquitetura, autenticação, comunicação com o RCC, emissão e consulta |
| [`docs/adr/`](docs/adr) | decisões de arquitetura e o porquê |
| [`docs/design/skills.md`](docs/design/skills.md), [`design-system/`](design-system/MASTER.md), [`DESIGN.md`](DESIGN.md), [`PRODUCT.md`](PRODUCT.md) | identidade visual, uso das skills de design e contexto do produto |
