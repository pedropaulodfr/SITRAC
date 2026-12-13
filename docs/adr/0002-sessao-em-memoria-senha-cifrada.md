# ADR 0002 — Sessão em memória, com a senha do RCC cifrada

- **Status:** aceita
- **Data:** 2026-12-12

## Contexto

Como cada chamada ao RCC exige a senha, o servidor precisa **lembrá-la** durante a sessão. O briefing proíbe guardar senha em
texto puro e expô-la em frontend, logs, repositório ou documentação. O RCC é quem autentica: não deve haver cadastro paralelo.

## Decisão

- A senha vive **somente na memória do processo**, cifrada com **AES-256-GCM**; o **id da sessão entra como dado associado**, então a
  cifra de uma sessão não abre em outra. A chave (`SESSION_ENCRYPTION_KEY`, 32 bytes) é obrigatória em produção, e a cifra e o HMAC usam
  subchaves distintas (HKDF-SHA256).
- O cookie (`__Host-sitrac.sid`, `HttpOnly`, `SameSite=Strict`, `Secure`) leva só um id aleatório de 256 bits.
- Sessão nova a cada login; **30 min** sem uso e **8 h** no total; reiniciar o servidor encerra todas.
- O "transportador" (*tenant*) é um HMAC de prefeitura + usuário e isola cache, repetição segura e limites.

## Consequências

- (+) Nada de segredo em disco, em banco ou em backup; um vazamento de arquivos não vaza senhas.
- (+) Sem cadastro de usuários: a validade do acesso é a do RCC (senha trocada lá encerra a sessão aqui na próxima chamada).
- (−) Reiniciar ou implantar uma nova versão **desloga todo mundo**.
- (−) **Uma única instância**: várias instâncias não compartilhariam sessões (ver `docs/seguranca.md`, seção 6.3).

## Alternativas descartadas

- **Guardar a senha no navegador** (`localStorage`, cookie): exporia o segredo a qualquer script e à própria pessoa em aparelho compartilhado.
- **Banco de dados com a senha cifrada:** cria um segredo em repouso para proteger, faz backup do segredo e adiciona um sistema a operar, sem necessidade para o escopo.
- **Pedir a senha a cada operação:** insuportável para quem emite várias CTRs por dia.
- **JWT com a senha dentro:** o token iria ao navegador; mesmo cifrado, seria um segredo de longa vida fora do controle do servidor.
