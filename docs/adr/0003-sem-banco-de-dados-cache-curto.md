# ADR 0003 — Sem banco de dados; cache curto só para leitura

- **Status:** aceita
- **Data:** 2026-12-12

## Contexto

O briefing diz que o RCC é a fonte da verdade, que não deve haver base paralela sem justificativa e que **dado operacional não pode aparecer
velho como se fosse atual**. Ao mesmo tempo, o RCC responde em 0,1 a 0,8 s nas consultas normais, mas chegou a passar de 30 s quando o banco de uma prefeitura estava inacessível, e o painel precisa de **sete**
consultas (uma por situação de CTR) para abrir.

## Decisão

Nenhum banco. Um **cache em memória**, isolado por transportador, com duas famílias (detalhes em [`docs/cache.md`](../cache.md)):

- **referência** (prefeituras, classes, veículos, destinos): 15 min; se o RCC cair, entrega a cópia anterior **marcada como desatualizada**;
- **operacional** (CTRs, obras): **30 s**, **nunca** entregue velho depois de um erro, e **descartado por toda escrita** do transportador.

O detalhe de uma CTR (`/api/ctrs/:numero`) nunca passa pelo cache.

## Consequências

- (+) Não há segunda fonte de verdade para divergir; não há dado pessoal guardado em repouso.
- (+) O painel abre com uma rodada de consultas em vez de várias.
- (−) Sem série histórica, relatórios por período ou busca textual do lado do servidor além do que o RCC devolve.
- (−) Após reiniciar, o cache começa vazio (as primeiras telas são mais lentas).

## Alternativas descartadas

- **Replicar as CTRs num banco:** dado velho, necessidade de sincronização, responsabilidade de proteger dado pessoal (nome e CPF de geradores).
- **Sem nenhum cache:** o painel faria 7 chamadas a cada abertura e a lista mais 7, multiplicadas pelos usuários.
- **Cache longo ou "stale-while-revalidate" para CTR:** mostraria estado antigo como atual, o que o briefing proíbe.
