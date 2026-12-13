# Cache

O briefing pede que o SITRAC **não crie uma base paralela** ao RCC e que **dado operacional nunca apareça velho como se fosse
atual**. A solução é um cache **pequeno, em memória, só para evitar consultas repetidas**, com duas famílias de dados e
regras diferentes. Implementação: `server/src/cache/ttl-cache.ts` e `server/src/services/rcc-data.ts`.

Nada é gravado em disco nem em banco de dados. Reiniciar o servidor esvazia tudo.

## 1. As duas famílias

| | **Referência** | **Operacional** |
|---|---|---|
| O que é | Prefeituras, classes de resíduo, classificações, tipos de veículo, destinos | CTRs por situação, obras/CTRs em obra (`ListaMTRs`) |
| Muda | Raramente | A toda hora |
| Validade | **15 minutos** | **30 segundos** |
| Se o RCC falhar | Entrega a cópia anterior (até **24 h**), **marcada como desatualizada** (`desatualizada: true`) e a tela avisa | **Nunca** entrega cópia velha: o erro aparece |
| Depois de uma escrita | Não é afetado | **É descartado** (só o do transportador que escreveu) |
| Escopo da chave | Prefeituras: global. Demais listas: por transportador | Por transportador |

Por que 30 s no operacional? O painel pede as sete situações de CTR de uma vez e a lista pede de novo logo depois: sem isso
seriam 14 chamadas ao RCC para abrir duas telas. Trinta segundos cobrem a navegação normal sem esconder uma mudança por muito
tempo, e toda escrita descarta o cache. O botão **"Atualizar agora"** ignora o cache (`fresh`), embora chamadas iguais e
simultâneas ainda dividam **uma** ida ao RCC.

## 2. Isolamento entre transportadores

Toda chave começa com o escopo:

- `g:<...>`: dado público, igual para todos (a lista de prefeituras);
- `t:<tenant>:<...>`: dado de **um** transportador.

`<tenant>` é um **HMAC** (chave derivada da `SESSION_ENCRYPTION_KEY`) de *código da prefeitura + usuário*. O nome do usuário
não aparece em chave nenhuma, e dois usuários nunca compartilham entrada. A comparação de usuários **respeita maiúsculas e
minúsculas** de propósito: tratar `Ana` e `ana` como a mesma pessoa só seria correto se o RCC fizesse o mesmo, e isso não foi
verificado; o custo de errar para o outro lado seria uma conta enxergar o cache de outra.

Chaves existentes:

| Chave | Família |
|---|---|
| `g:prefeituras` | referência |
| `t:<tenant>:ref:classes`, `…:classificacoes`, `…:tipos-veiculo`, `…:destinacoes` | referência |
| `t:<tenant>:ctr:<situação 00..06>` | operacional |
| `t:<tenant>:obras` | operacional |

`GET /api/ctrs/:numero` (detalhe de uma CTR) **nunca** passa pelo cache: é sempre uma consulta ao RCC.

## 3. Invalidação

`RccData.invalidarOperacional(tenant)` é chamado:

1. depois de **toda escrita bem-sucedida** (emitir, enviar caçamba, retirar, basculante, excluir), antes de reconsultar a CTR;
2. **no login**: quem acabou de entrar vê o RCC de agora, não o que ficou do uso anterior.

Ela remove as chaves `t:<tenant>:ctr:*` (por prefixo) e a chave exata `t:<tenant>:obras` (`forget`).

> **Defeito corrigido nesta entrega.** A chave das obras é `t:<tenant>:obras`, sem `:` no fim, e o prefixo usado na
> invalidação era `t:<tenant>:obras:`. Os dois nunca coincidiam: depois de uma escrita, a tela "Obras" podia mostrar a
> situação anterior por até 30 s. Agora a invalidação usa `forget` para a chave exata, e há testes para as duas formas
> (`server/test/cache/ttl-cache.test.ts`, `server/test/services/rcc-data.test.ts` e um teste de API que conta as chamadas
> ao RCC antes e depois de uma escrita).

**Buscas em andamento.** Se uma escrita acontece enquanto uma consulta ao RCC ainda está no ar, a resposta dessa consulta pode ter
sido gerada *antes* da escrita. Ela é entregue a quem a pediu (vale "até o momento em que foi lida"), mas **não é guardada**:
o próximo pedido começa uma busca nova e já enxerga a escrita.

## 4. Limites

- No máximo **2000** entradas; acima disso, as menos usadas recentemente saem primeiro.
- "Uma busca por vez": várias requisições iguais esperam a mesma resposta (evita a rajada de chamadas ao RCC).
- A chamada ao RCC passa por um limite global de **8** simultâneas (`RCC_MAX_CONCURRENCY`) com fila.

## 5. O que a tela mostra

- **Referência desatualizada** (o RCC não respondeu e a cópia anterior foi usada) vira um aviso na própria tela: "Lista de
  prefeituras desatualizada" na primeira tela, "Listas desatualizadas" em *Conta e sessão* e "Listas do RCC desatualizadas"
  nos formulários de emissão (com o horário da última leitura). Nos formulários, o RCC confere tudo de novo no envio.
- **Dado operacional** mostra sempre *"Consultado no RCC às HH:MM"* e o botão **Atualizar** (leitura sem cache). Dado
  operacional nunca aparece sem dizer de quando é.
- **Se o RCC estiver fora do ar**, uma lista de CTRs **não aparece**: aparece o erro, com orientação. Isso é intencional: uma
  lista antiga mostrada como atual levaria alguém a enviar uma caçamba duas vezes.

## 6. Limitação conhecida

O cache **não** distingue entre dois processos do servidor: com mais de uma instância, cada uma tem o seu. Como a validade do
operacional é de 30 s e toda escrita invalida a instância que a processou, outra instância pode mostrar dado de até 30 s
atrás depois de uma escrita feita na primeira. As sessões também são em memória; **a implantação suportada é uma única
instância** (ver [`docs/implantacao.md`](implantacao.md)).
