# ADR 0007 — RCC simulado e rotulado para os testes automatizados

- **Status:** aceita
- **Data:** 2026-12-12

## Contexto

O briefing exige testar contra o serviço oficial com credenciais de teste, começar por leituras, avaliar o impacto antes de escrever, **não
executar ações reais que alterem dados oficiais em testes automatizados sem autorização específica** e nunca apresentar um mock como se fosse
confirmação do RCC. Os testes de interface precisam repetir fluxos de escrita (emitir, enviar, retirar) muitas vezes, em três dispositivos.

## Decisão

- **Contra o RCC real:** só o teste de fumaça manual `npm run rcc:smoke`, que faz **leituras** e, com `--escritas-seguras`, escritas apenas sobre uma CTR que
  **não existe** (`ZZ-00000000`), recusadas pelo RCC. Nenhuma emissão, envio, retirada ou exclusão real foi executada.
- **Testes automatizados (Vitest e Playwright):** rodam contra um **RCC simulado** (`tools/mock-rcc`) que fala o mesmo SOAP. Suas respostas de leitura foram
  moldadas por respostas reais anonimizadas (`tools/mock-rcc/fixtures/real/`). Os caminhos de **sucesso das escritas existem só no simulado**.
- **Rotulagem:** quando `RCC_ENDPOINT` não é o oficial, `/api/saude` informa `simulado` e **todas as telas mostram um aviso permanente** ("Ambiente de demonstração: o
  RCC é simulado e os dados são fictícios"). O E2E **recusa rodar** se o servidor não disser `simulado`, para nunca disparar uma escrita contra o RCC real.
- As contas do simulado são fictícias e só valem nele; as credenciais reais de teste ficam apenas no `.env` e nunca são usadas pelo E2E.

## Consequências

- (+) Testes rápidos, repetíveis e seguros, que podem simular falhas (indisponível, lento, XML ilegível, *Fault*).
- (−) O sucesso das escritas **não foi verificado no serviço real**. Está registrado como pendência em `docs/rcc/integracao.md`, seção 10, com um roteiro de homologação.
- (−) Um simulado pode divergir do serviço real; por isso as leituras foram conferidas contra o real e as divergências estão catalogadas (25 em `docs/rcc/integracao.md`).
