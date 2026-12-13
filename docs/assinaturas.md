# Assinaturas: bloquear só quem não pagou

O SITRAC não tem cadastro de usuários (o login é o do RCC). Para poder suspender **uma empresa sem afetar as outras**, o servidor lê uma
**lista de clientes** (um arquivo JSON, só dados comerciais, nunca CTRs). Decisão: [ADR 0008](adr/0008-lista-de-assinaturas.md).

## Regras

| Situação do cliente | O que acontece |
|---|---|
| Fora da lista | não entra ("sem contrato") |
| `suspensa` | não entra; quem já estava logado é derrubado no pedido seguinte |
| `aviso` | entra, vendo uma faixa vermelha de pendência |
| `ativa` | entra. Se tem `vencimento` e ele passou: faixa de aviso por `ASSINATURAS_CARENCIA_DIAS` dias (padrão 5) e depois bloqueio automático |

A conferência acontece **depois** de o RCC aceitar o login, para que ninguém descubra quais empresas são clientes. O servidor relê o arquivo
a cada poucos segundos: mudar a lista **não exige reiniciar**. Se o arquivo quebrar depois de o servidor subir, vale a última lista boa; se estiver
quebrado ou ausente **na partida**, o servidor não sobe (melhor do que liberar ou bloquear todo mundo por engano).

## Passo a passo

1. Defina `ASSINATURAS_ARQUIVO` (ex.: `/dados/assinaturas.json`, em disco persistente). **Cadastre antes todos os clientes atuais**, senão serão bloqueados.
2. Gerencie pelo comando (cada empresa pode ter vários usuários do RCC):

```powershell
npm run assinaturas -- adicionar --empresa "Transportadora X" --prefeitura 01 --usuario joao,maria --vencimento 2026-12-31
npm run assinaturas -- listar
npm run assinaturas -- avisar 01 joao        # pendência: entra com faixa de aviso
npm run assinaturas -- suspender 01 joao     # bloqueia a empresa inteira
npm run assinaturas -- reativar 01 joao      # pagou: volta ao normal
npm run assinaturas -- vencimento 01 joao 2027-01-31
npm run assinaturas -- remover 01 joao
```

Os comandos agem sobre a **empresa** (todos os usuários dela). Use `--arquivo caminho.json` se não quiser a variável de ambiente.

## Limites

- Bloqueia o acesso **ao SITRAC**. A empresa continua podendo usar o RCC diretamente.
- O arquivo fica no servidor: com mais de uma instância ele precisa estar num disco compartilhado (hoje só há uma instância, ver `docs/seguranca.md`).
- A cobrança em si ainda é manual. Próximo passo possível: um provedor de pagamento (Pix/boleto recorrente) mudando a situação por webhook.

## Proteção do arquivo

O arquivo traz nomes de empresas, usuários do RCC e quem está em atraso: trate como dado sensível.

- O servidor **não sobe** se `ASSINATURAS_ARQUIVO` estiver dentro da pasta da interface (`WEB_DIST_DIR`, `web/`), de onde poderia ser baixado pelo navegador.
- O `.gitignore` ignora `assinaturas*.json` e `*.assinaturas.json`. Use um desses nomes ou guarde o arquivo fora do repositório.
- O comando `npm run assinaturas` grava com permissão `600` (só o dono). No Linux, o servidor registra um aviso no log se o arquivo estiver legível ou gravável por outros usuários (`chmod 600 arquivo`).
- Guarde-o em disco persistente, fora da pasta do código, e dê escrita só a quem administra a lista.
- Faça backup cifrado. Não coloque telefone, CNPJ ou outro dado sensível no campo `observacao`.

## Painel de administração (`/admin`)

Gerencia a mesma lista pelo navegador: resumo por situação, busca, adicionar cliente, suspender, avisar pendência, reativar, mudar vencimento,
adicionar/remover usuários do RCC, remover cliente e **histórico das alterações**. Decisão: [ADR 0009](adr/0009-painel-admin-assinaturas.md).

**Desligado por padrão.** Para ligar:

1. Gere a senha de cada administrador (digitada sem aparecer; só o hash é mostrado; mínimo 12 caracteres):
   ```powershell
   npm run admin:senha -- ana
   ```
2. No `.env.prod` (nunca no Git) coloque `ADMIN_ATIVO=true` e `ADMIN_CREDENCIAIS='ana:<hash>'` (vários administradores: separe por vírgula, dentro das mesmas aspas). **As aspas simples são obrigatórias:** o hash contém o caractere `$` e o `start.sh` lê o `.env.prod` como script de shell, que o expandiria e quebraria a configuração (o servidor não sobe). Exige `ASSINATURAS_ARQUIVO`.
3. **Segundo fator (recomendado):** `npm run admin:totp -- ana` mostra uma chave. Cadastre-a no app autenticador (Google Authenticator, Authy, 1Password…: "inserir chave de configuração", baseada em tempo) e coloque no `.env.prod` a linha `ADMIN_TOTP='ana:<chave>'` (também entre aspas simples). Daí o login pede senha **e** o código de 6 dígitos; cada código vale uma vez só.
4. Reinicie o servidor e abra `https://seu-endereço/admin`.

Proteções: login próprio (hash scrypt, não o do RCC), limite de tentativas, sessão curta (15 min parado, 2 h no máximo), cookie `HttpOnly`/`SameSite=Strict`,
`Origin` + token CSRF em toda alteração, validação antes de gravar (uma alteração que deixaria a lista inválida é recusada e nada é gravado) e auditoria em
`ASSINATURAS_AUDITORIA`. As mensagens de login não dizem se o erro foi o usuário ou a senha.

### Camada extra recomendada: Cloudflare Access

O SITRAC já sai para a internet por um túnel da Cloudflare. Em *Zero Trust → Access → Applications*, crie uma aplicação **self-hosted** para
`sitrac.spaceapps.online/admin*` com uma política "Allow" só para os e-mails dos administradores (código por e-mail ou Google). Assim quem não for
administrador nem chega ao login do painel. É configuração na sua conta da Cloudflare, não código do SITRAC.

### Limites

- Quem entrar no painel libera ou bloqueia qualquer cliente (mas não vê CTRs nem senhas do RCC): por isso as camadas acima e o painel desligado quando não for usado.
- O comando `npm run assinaturas` e o painel gravam o mesmo arquivo; não os use ao mesmo tempo.
- As sessões do painel ficam na memória: reiniciar o servidor exige entrar de novo. Continua valendo uma instância só.
