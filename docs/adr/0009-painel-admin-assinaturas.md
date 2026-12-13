# ADR 0009 — Painel de administração das assinaturas

- **Status:** aceita
- **Data:** 2026-12-13

## Contexto

A [ADR 0008](0008-lista-de-assinaturas.md) criou a lista de clientes em arquivo, gerida por linha de comando. Em produção (um celular) isso exige acesso ao aparelho (adb/Termux) a cada mudança.

## Decisão

Um painel web em `/admin`, **desligado por padrão** (`ADMIN_ATIVO`), que edita o **mesmo arquivo** (ele continua sendo a fonte da verdade). Login próprio dos administradores
(hash scrypt em `ADMIN_CREDENCIAIS`, separado do login do RCC), limite de tentativas, sessão curta, cookie próprio, Origin + CSRF, validação antes de gravar,
gravação atômica com permissão 600 e **auditoria** (JSON por linha). Recomenda-se Cloudflare Access na frente.

## Consequências

- (+) Gestão pelo navegador, com histórico de quem mudou o quê; sem banco de dados novo.
- (+) Desligado, a superfície de ataque é zero (as rotas não existem).
- (−) Painel exposto na internet é alvo valioso (libera/bloqueia clientes): mitigado por login forte, limite de tentativas, Cloudflare Access e por poder ficar desligado.
- (−) Sem segundo fator próprio (TOTP) por enquanto; a Cloudflare Access cobre isso. Sessões em memória; uma instância.
- (−) CLI e painel escrevem o mesmo arquivo; não devem ser usados ao mesmo tempo.

## Alternativas descartadas

- **Banco de dados para os clientes:** mais peças e backup; o arquivo atende.
- **Só Cloudflare Access, sem login próprio:** dependeria de uma única camada externa.
