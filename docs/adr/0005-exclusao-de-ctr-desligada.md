# ADR 0005 — Exclusão de CTR desligada

- **Status:** aceita (decisão final pendente do responsável)
- **Data:** 2026-12-12

## Contexto

O briefing (seção 5.12) manda investigar se existe método oficial de exclusão e, se não existir, **não simular**, não remover registros
localmente e não emular com outro método. A investigação (WSDL, `.docx`, `.md` e chamada real) mostrou que:

- a documentação **não descreve** nenhum método de exclusão;
- o WSDL **tem** `ExcluiCTR(iCodCidade, stLoginUser, stSenhaUser, stNumeroCTR, stMotivoAlteracao)` e ele **responde** (observado: `01 "Cidade Não Localizada"`
  com uma cidade inexistente);
- não se sabe quais situações aceitam exclusão, se é definitiva ou só cancelamento, quais códigos existem nem se afeta a caçamba.

## Decisão

O método está implementado e testado **só contra o RCC simulado**, mas **desligado por padrão** (`RCC_FEATURE_EXCLUI_CTR=false`): a rota recusa, a interface não
mostra botão e, com a trava desligada, o cliente **nem faz a chamada de rede**. Ligado, o fluxo exige motivo, confirmação explícita e **só trata a CTR como excluída depois de
reconsultar o RCC e ela ter sumido** (o `00` sozinho não prova nada, porque os códigos do método não são documentados).

**Nenhuma exclusão real foi executada e `ExcluiCTR` nunca foi chamado com credenciais válidas.**

## Consequências

- (+) Cumpre o briefing: nada simulado, nada removido localmente.
- (−) O usuário não consegue excluir CTR pelo SITRAC; deve usar o RCC ou a prefeitura.

## Para ligar

Confirmar com o RCC as regras e os códigos de `ExcluiCTR`, validar numa prefeitura de homologação com uma CTR criada para isso e só então ligar a variável.
