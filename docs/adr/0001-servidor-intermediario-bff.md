# ADR 0001 — Servidor intermediário (BFF) entre o navegador e o RCC

- **Status:** aceita
- **Data:** 2026-12-12

## Contexto

O Web Service do RCC não tem token nem sessão: **toda chamada leva código da cidade, usuário e senha** em texto no corpo SOAP, e a
resposta é XML. O briefing exige que as credenciais nunca fiquem no frontend, em logs ou em documentação, que o SOAP seja
centralizado no backend e que o frontend nunca o chame diretamente.

## Decisão

Um servidor próprio (**Fastify**, Node) fica entre o navegador e o RCC. O navegador fala só com `/api/*` do SITRAC, em JSON. O
servidor monta o envelope SOAP, chama o RCC, interpreta o retorno **por método** e devolve um formato padrão em português.

## Consequências

- (+) A senha do RCC só existe no servidor (cifrada, ver ADR 0002); o navegador recebe apenas um cookie opaco e um token CSRF.
- (+) Um único lugar valida, registra (sem segredos), limita a taxa e traduz erros.
- (+) A interface independe do formato SOAP: se o RCC mudar, muda o cliente, não as telas.
- (−) Há um servidor para operar e proteger (HTTPS, variáveis de ambiente, uma instância).

## Alternativas descartadas

- **Chamar o SOAP direto do navegador.** Colocaria a senha do RCC no JavaScript e em qualquer extensão do navegador; o serviço também não tem CORS preparado para isso.
- **Função serverless por chamada.** Não resolve a sessão (a senha teria de voltar ao navegador a cada chamada) e complica o limite de concorrência ao RCC.
