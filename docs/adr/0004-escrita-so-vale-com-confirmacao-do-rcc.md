# ADR 0004 — Escrita só vale com a confirmação do RCC; nunca é repetida sozinha; exige chave de repetição

- **Status:** aceita
- **Data:** 2026-12-12

## Contexto

Emitir CTR, enviar e retirar caçamba e enviar basculante **alteram dados oficiais**. O briefing proíbe contar como feita uma operação cujo
retorno oficial não foi lido e interpretado. O serviço do RCC pode estourar o tempo **depois** de ter gravado, e há um defeito conhecido
(`EnviaBasculante` com CTR inexistente devolve *SOAP Fault*, não um código).

## Decisão

1. Tudo é **validado antes** de chamar o RCC (esquemas `zod` compartilhados).
2. A operação só é "feita" quando o RCC devolve `00`, lido por método. Em seguida a **CTR é reconsultada** e a situação que o RCC informa é mostrada.
3. **Escrita nunca é repetida automaticamente** (nem pelo cliente HTTP, nem pelo servidor).
4. Quando não dá para saber se o RCC registrou (tempo esgotado, queda após o envio, `99`, *Fault*), o resultado é **incerto**: a interface manda
   conferir a lista **antes** de repetir.
5. Toda escrita exige `Idempotency-Key`. Mesmo pedido em andamento → 409; mesmo pedido repetido → mesma resposta, sem nova chamada ao RCC;
   resultado incerto repetido → o mesmo aviso, sem reenviar.
6. Para `EnviaBasculante`, a CTR é conferida antes (`ConsultaCTRs` por número), por causa do defeito acima.

## Consequências

- (+) Duplo clique, rede lenta e *retry* de navegador não geram CTR duplicada.
- (+) A interface nunca afirma sucesso sem o RCC.
- (−) Mais uma consulta por operação (a reconsulta) e uma exigência de cabeçalho para qualquer cliente da API.
- (−) Em caso incerto a pessoa precisa conferir manualmente (é a única forma honesta de saber).

## Alternativas descartadas

- **Repetir automaticamente em caso de erro:** poderia duplicar CTRs ou envios de caçamba.
- **Considerar sucesso quando o HTTP é 200:** o RCC responde erro de negócio também com HTTP 200; o `<codigo>` é que decide.
- **Idempotência opcional:** um duplo clique viraria duas CTRs; por isso é obrigatória.
