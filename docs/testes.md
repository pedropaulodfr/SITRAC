# Testes

> **Regra de ouro (briefing, seção 11):** testes automatizados **nunca** alteram dados oficiais. Eles rodam contra um **RCC simulado**, rotulado como tal.
> Contra o RCC oficial só se fez o que não grava nada: leituras e chamadas de escrita sobre uma CTR que não existe (e as respostas foram guardadas como fixtures).
> **O sucesso de nenhuma escrita (emitir, enviar, retirar, excluir) foi verificado no serviço oficial.** Veja a seção 4.

## 1. Resultado da rodada final (2026-12-12)

| Camada | Ferramenta | Resultado |
|---|---|---|
| Tipos (servidor, interface e testes de navegador) | `tsc` | **sem erros** |
| Unidade e integração | Vitest | **371 testes em 21 arquivos, todos passando** (26 deles são ataques da auditoria, em `server/test/app/seguranca-auditoria.test.ts`) (cerca de 4 s) |
| Navegador (3 dispositivos) | Playwright Test + axe-core | **153 testes definidos (51 por dispositivo): 151 passaram, 2 foram ignorados por desenho, 0 falharam** (4,2 min) |
| Verificação exploratória em celular | `playwright-cli` | 15 telas, emulação de celular de 360 px: sem rolagem horizontal, sem erro de console, sem resposta HTTP ≥ 400 |
| Teste de mutação manual | script avulso | 8 de 8 defeitos reintroduzidos foram pegos pelos testes |
| Dependências | `npm audit` | 0 vulnerabilidades (301 dependências) |
| Segredos | `npm run scan:segredos` | **OK** (a pendência do `.env.example` foi resolvida: `docs/seguranca.md`, seções 6.1 e 8) |

Os 2 testes ignorados são o do bloqueio por tentativas erradas, que só roda no "computador" (o limite é por endereço e conta; basta prová-lo uma vez por execução).

## 2. Como rodar

```powershell
npm run typecheck
npm test
```

O teste de navegador sobe sozinho o RCC simulado (porta 4110) e o SITRAC compilado (porta 3100, `NODE_ENV=test`):

```powershell
npx playwright install chromium
npm run test:e2e
```

Para ver um dispositivo só, acrescente `--project=celular` (ou `desktop`, `tablet`). Para conferir a conexão e as leituras com o RCC **oficial**, usando as credenciais de teste do `.env`:

```powershell
npm run rcc:smoke
```

Esse comando só lê. Com `-- --escritas-seguras` ele também chama `EnviaCacambaObra`, `RetirarCacambaObra` e `EnviaBasculante` com o número `ZZ-00000000`, que não existe, para
conferir o formato dos envelopes de escrita sem gravar nada. Ele nunca emite CTR nem exclui. A saída traz só contagens, tempos e códigos: nenhum dado pessoal, usuário ou senha.

## 3. O que cada camada cobre

**Unidade e integração (Vitest, `server/test`, `shared`, `web/src/lib`)**

- **Contrato com o RCC:** o catálogo de métodos é comparado com o WSDL oficial (nomes, tipos e **ordem** dos parâmetros); montagem do envelope (escape, caracteres proibidos, listas); leitura segura da resposta (recusa `DOCTYPE`, tamanho excessivo, XML sem `<codigo>`); mapeamento das estruturas reais; tabela de códigos **por método**.
- **Cliente:** cada método com sucesso, recusa de negócio, indisponibilidade (`99`, falha de rede, 5xx, *Fault*), tempo esgotado, resposta ilegível e **resultado incerto**; escrita nunca repetida; leitura repetida uma vez; login classificado **pelo código** (`01/02/03`).
- **API (integração com o RCC simulado):** login e sessão, CSRF e origem, consultas, **isolamento entre transportadores e cache**, as escritas (os cinco modelos de emissão, envio com e sem local, retirada, basculante, exclusão desligada), repetição segura (mesma chave, chaves simultâneas, resultado incerto), proteção contra tentativas de senha, TRUST_PROXY, e que **nada sensível vai para a resposta nem para o log**.
- **Segurança:** cifra da sessão (AES-GCM, AAD, subchaves), configuração que **falha fechado**, validação dos campos, limites e o varredor de segredos.

**Navegador (Playwright, `e2e/specs`)** — nos três dispositivos (computador 1280×800, tablet 768×1024, celular Pixel 7):

| Arquivo | O que prova |
|---|---|
| `01-fluxo-principal` | prefeitura → login → painel → lista → detalhe com a ficha → **emissão convencional** → **envio** → **retirada** (com destino escolhido numa lista com busca e confirmação explícita) → o painel já reflete as mudanças |
| `02-login` | campos vazios, senha errada, RCC fora do ar, cookie `HttpOnly` e nenhuma senha guardada, pausa por tentativas erradas |
| `03-sessao` | link direto sem sessão, sair, **sair sem conseguir avisar o servidor** (não afirma que saiu), sessão que termina no meio, isolamento entre empresas |
| `04-operacoes` | erros de preenchimento, "Voltar e corrigir", recusa do RCC, **resultado incerto**, falhas do RCC no painel e na lista, erro técnico que nunca aparece na tela |
| `05-acessibilidade-responsivo` | axe-core (WCAG 2.1 A e AA) em 3 telas públicas e 17 internas, sem rolagem horizontal, alvos de toque de 44 px, teclado e foco visível |
| `06-seguranca` | cabeçalhos, API sem sessão, CSRF e origem, validação no servidor, chave de repetição, texto digitado nunca vira código, exclusão ausente |

## 4. Simulado × oficial: o que cada um prova

| Assunto | RCC simulado (testes) | RCC oficial (verificado à mão) |
|---|---|---|
| Listas de referência, consultas por situação, CTR por número, link da ficha, `ListaMTRs` | estruturas **iguais às reais** (fixtures capturadas e anonimizadas) | **sim**, 2026-12-12, com a conta da prefeitura de teste |
| Login e erros de login | simulado | **sim** (cidade inexistente, indisponibilidade); textos de `02`/`03` **nunca observados**: não foram provocados, para não arriscar o bloqueio da conta de teste |
| Recusas de `EnviaCacambaObra*`, `RetirarCacambaObra` | mesmas regras observadas (placa, caçamba, local, CTR inexistente) | **sim**, só com CTR inexistente ou dado inválido |
| `EnviaBasculante` com CTR inexistente | *Fault* como no real | **sim** (o servidor evita a chamada: confere a CTR antes) |
| **Sucesso** de emitir, enviar, retirar caçamba e basculante | **suposição**, só no simulado | **não verificado**: exigiria gravar dado oficial |
| `ExcluiCTR` | simulado, **desligado por padrão** | **nunca chamado com credenciais válidas** |

O que o simulado devolve como sucesso das escritas é a nossa **suposição** sobre o formato; por isso o simulado é rotulado em todas as telas e o teste de navegador **se recusa a rodar**
se o servidor não disser `simulado` (`e2e/global-setup.ts`). Um roteiro de homologação sugerido (emitir **uma** CTR de teste, enviar, retirar e conferir as situações) está em `docs/rcc/integracao.md`, seção 10; ele exige autorização específica.

## 5. O que os testes de segurança provaram (e como sabemos que provam)

Uma revisão de segurança assistida por IA encontrou falhas reais (resumidas em `docs/seguranca.md`, seção 7). Depois das correções, para conferir que **os testes realmente pegam** cada
defeito, eles foram **reintroduzidos um a um** e a suíte foi executada: prefixo de invalidação das obras, gravação de dado em consulta anterior à escrita, login classificado só pelo texto,
chave de repetição opcional, limite de tentativas por conta, expressão regular de e-mail vulnerável e chave de sessão fraca. **Os 7 foram pegos** (2 a 4 testes falharam em cada). Os arquivos foram
restaurados e conferidos. Uma oitava mutação (o modelo PGRCC chamando o método dos múltiplos resíduos) foi feita depois de acrescentar os testes de emissão: também foi pega.

O teste de navegador de "sair sem conseguir avisar o servidor" **revelou um defeito real** que os testes unitários não viam: a tela dizia "Você saiu" antes de saber se o servidor tinha encerrado
a sessão. Foi corrigido (`web/src/state/session.tsx`); agora ela diz "Não deu para confirmar a saída" e explica que a sessão expira sozinha.

## 6. Verificação exploratória em celular

Com o `playwright-cli`, em emulação de celular (Pixel, 360 px, toque e ponteiro grosseiro), foi feito login no RCC simulado e percorridas as 15 telas (as 14 mais um detalhe de CTR):
sem rolagem horizontal, um `h1` por tela, campos com 16 px (sem zoom do iOS), realce de toque desligado, `overscroll` desligado, nenhum erro nem aviso de console e nenhuma resposta HTTP ≥ 400.
Achado e corrigido: o atalho "Ir para o conteúdo" tinha 41 px de altura quando recebia foco (agora 44 px). As caixas de seleção de 20 px ficam dentro de um rótulo clicável de 51 px ou mais.

## 7. O que ainda não foi testado

- **Celular de verdade.** Só houve emulação. Não foi possível reproduzir: realce de toque, *hover* "pegajoso", barra de endereço que muda a altura (`dvh`), teclado virtual cobrindo campos (a barra inferior fixa **não** foi configurada para subir com o teclado:
  decisão de manter o padrão do navegador), entalhe e área segura, rolagem elástica. Teste em pelo menos um Android e um iPhone antes de abrir para usuários.
- **Formulários de emissão por múltiplos resíduos, PGRCC, por local, envio com local e basculante, pela interface.** Os testes de navegador percorrem de ponta a ponta apenas a emissão convencional, o envio e a retirada.
  Os outros modelos têm testes de **montagem das chamadas** (comparadas com o WSDL), de **validação** e de **API** contra o simulado (seção 3), e as telas são verificadas quanto a renderização, acessibilidade e rolagem, mas **nenhum teste de navegador preenche e envia cada um desses formulários**.
- **Teclado no combobox** (setas, Enter, Esc) e leitores de tela reais: só a verificação automática do axe-core.
- **Atrás de um proxy de verdade.** O endereço do cliente (`X-Forwarded-For`) foi testado com a API simulando o proxy, não com um Nginx ou uma plataforma reais.
- **Regras do RCC ainda desconhecidas:** maiúsculas e minúsculas no usuário, bloqueio ou autenticação em duas etapas do lado do RCC, e os textos reais dos códigos `02` e `03` do login.
- **Detector automático do Impeccable:** não conseguiu abrir um navegador no ambiente; a acessibilidade foi conferida com o axe-core.
- **Teste de invasão** e **teste de carga**: não realizados. A revisão de segurança foi assistida por IA e **não substitui** um teste feito por pessoas.
