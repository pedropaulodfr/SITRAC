# Diagramas do SITRAC

Cinco diagramas técnicos, desenhados a partir do que o código **faz hoje** (cada um foi conferido contra os arquivos citados abaixo). Cada um existe em dois formatos:

- `.svg`: o desenho solto, para embutir em Markdown (é o que aparece nesta página);
- `.html`: o mesmo desenho numa página autônoma, que rola de lado em tela estreita em vez de encolher o texto.

| # | Diagrama | Responde a | Arquivos do código que ele descreve |
|---|---|---|---|
| 1 | [Arquitetura](01-arquitetura.html) | Quem fala com quem? | `server/src/app.ts`, `server/src/rcc/client.ts`, `server/src/auth/*`, `server/src/services/rcc-data.ts` |
| 2 | [Autenticação](02-autenticacao.html) | Como a pessoa entra e sai? | `server/src/routes/sessao.ts`, `server/src/auth/guard.ts`, `server/src/auth/crypto.ts`, `server/src/auth/session-store.ts` |
| 3 | [Comunicação com o RCC](03-comunicacao-rcc.html) | O que acontece numa chamada SOAP? | `server/src/rcc/client.ts`, `server/src/rcc/soap/transport.ts`, `server/src/rcc/codes.ts` |
| 4 | [Emissão de CTR](04-emissao-ctr.html) | Quando uma CTR conta como emitida? | `server/src/routes/operacoes.ts`, `server/src/services/idempotency.ts`, `server/src/rcc/builders.ts` |
| 5 | [Consulta](05-consulta.html) | De onde vêm os números da tela? | `server/src/routes/consultas.ts`, `server/src/services/rcc-data.ts` |

## 1. Arquitetura

![Arquitetura do SITRAC](01-arquitetura.svg)

- O navegador só conhece a API do próprio SITRAC. Ele nunca chama o RCC e nunca guarda a senha: guarda apenas um cookie opaco (`HttpOnly`, `SameSite=Strict`).
- A **camada SOAP** é o único ponto que fala com o RCC. Rotas, sessões e cache ficam em memória do servidor; não há banco de dados replicando dados do RCC.
- O cache é por prefeitura e por empresa, e só guarda o que o RCC acabou de dizer (ver [cache](../cache.md)).
- O RCC simulado (`tools/mock-rcc`) existe só para desenvolvimento e testes automáticos. O servidor se declara **simulado** sempre que o endereço do RCC não for `ws.coletas.online`, e os testes de ponta a ponta recusam rodar fora desse modo.

## 2. Autenticação

![Fluxo de autenticação](02-autenticacao.svg)

- Não existe cadastro de usuários no SITRAC: o login é conferido no RCC (`ListaClassificacao`, a menor consulta autenticada).
- Só em caso de sucesso nasce uma sessão nova (a anterior é destruída) com a senha **cifrada em memória** (AES-256-GCM, amarrada ao id da sessão). O token CSRF volta no corpo da resposta e é exigido no cabeçalho `x-csrf-token` em toda escrita.
- Falha de credencial responde 401 sem detalhes e conta para o limite de tentativas. Indisponibilidade do RCC **não** conta como tentativa errada.
- Ao sair, a sessão e a senha somem da memória e o cookie é limpo.

## 3. Comunicação com o RCC

![Comunicação com o RCC](03-comunicacao-rcc.svg)

- Envelope SOAP 1.1, `SOAPAction` próprio de cada método, XML sempre escapado.
- No máximo 8 chamadas ao mesmo tempo; 40 s de limite em leituras e 60 s em escritas.
- Leituras podem tentar de novo **uma vez** em falhas passageiras. **Escritas nunca são repetidas**: falha depois do envio vira resultado *incerto*.
- Sucesso é o código `00` **daquele método** (as tabelas de código são por método, nunca generalizadas). Em erro de negócio a tela mostra o texto oficial do RCC.

## 4. Emissão de CTR

![Fluxo de emissão de CTR](04-emissao-ctr.svg)

- Uma emissão só é dada como feita quando o RCC devolve `00`. Depois disso o servidor reconsulta a CTR pelo número só para mostrar a situação; se essa reconsulta falhar, a operação **continua confirmada** e a tela avisa.
- Resposta ilegível, fora de prazo ou com falha de transporte depois do envio é **incerta**: o SITRAC não repete sozinho e orienta conferir a lista de CTRs antes de tentar de novo.
- A `Idempotency-Key` evita emissão em duplicidade quando a pessoa clica duas vezes ou o navegador reenvia.

## 5. Consulta

![Fluxo de consulta](05-consulta.svg)

- Painel, lista e obras usam uma cópia de até 30 s **da mesma prefeitura e empresa**. Ao entrar e depois de qualquer escrita bem-sucedida, a cópia operacional da empresa é descartada.
- Se o RCC não responde, a tela mostra "Não carregou" com **Tentar de novo**. O SITRAC nunca mostra um número antigo como se fosse o de agora.
- O detalhe de uma CTR (`/api/ctrs/:numero`) **não usa cópia**: sempre consulta o RCC.

## Como foram feitos e como regenerar

Os diagramas são gerados por [`tools/diagramas/build.mjs`](../../tools/diagramas/build.mjs), sem dependências, com as cores e fontes do SITRAC (`web/src/styles/tokens.css`) e a gramática do skill *diagram-design*: conectores ortogonais, rótulos sobre máscara opaca, grade de 4 px, no máximo 9 caixas e 12 setas por diagrama, um ou dois destaques.

```powershell
npm run docs:diagramas
```

Depois de mudar o gerador, rode os verificadores do skill (precisam do Python: no Windows use `py -3`) e olhe o resultado:

```powershell
py -3 "$HOME/.claude/skills/diagram-design/scripts/self_check.py" --offline docs/diagramas/01-arquitetura.html
py -3 "$HOME/.claude/skills/diagram-design/scripts/verify_geometry.py" docs/diagramas/01-arquitetura.html
```

Se o fluxo do código mudar, **altere o gerador e gere de novo**; não edite os `.svg` à mão.

Os diagramas seguem a fonte de verdade do projeto: o que o RCC realmente faz está em [`docs/rcc/integracao.md`](../rcc/integracao.md), com as divergências entre a documentação oficial e o serviço real.
