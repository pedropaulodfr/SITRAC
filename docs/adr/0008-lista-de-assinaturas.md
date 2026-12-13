# ADR 0008 — Lista de assinaturas em arquivo para suspender clientes inadimplentes

- **Status:** aceita
- **Data:** 2026-12-13

## Contexto

Não há cadastro de clientes no SITRAC: quem tem login no RCC entra. Sem isso não é possível suspender o transportador X (inadimplente) sem desligar o Y.

## Decisão

Um **arquivo JSON** de clientes (prefeitura + usuários do RCC + situação + vencimento), lido pelo servidor e conferido **no login** (depois de o RCC aceitar a senha) e
**a cada pedido autenticado**. Gerido pelo comando `npm run assinaturas`. Sem `ASSINATURAS_ARQUIVO` o controle fica desligado.

## Consequências

- (+) Não cria banco de dados nem painel web novo (menos superfície de ataque); mantém a ADR 0003: nenhum dado de CTR é guardado.
- (+) Mudança vale em poucos segundos, sem reiniciar; quem está logado é derrubado.
- (−) Gestão manual por linha de comando e acesso ao servidor; cobrança continua fora do sistema.
- (−) Uma instância só (arquivo local), como o resto do estado.

## Alternativas descartadas

- **Banco de dados + painel administrativo + webhook de pagamento:** mais completo, mas desproporcional para começar. Pode vir depois, mantendo a mesma verificação.
- **Chave de licença por cliente:** atrito sem ganho, pois o login do RCC já identifica a empresa.
- **Uma instalação por cliente:** custo e manutenção multiplicados.
