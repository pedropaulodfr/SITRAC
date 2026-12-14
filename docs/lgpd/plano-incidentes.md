# Plano de resposta a incidentes de segurança (LGPD, Art. 48)

Vale para o SITRAC (servidor, interface, painel `/admin`, arquivos `assinaturas.json` e de auditoria, banco de CEPs). Contato interno único: **sitracgestao@gmail.com**.

## 1. O que é um incidente

Qualquer evento que possa ter causado **acesso não autorizado, perda, alteração ou vazamento** de dados pessoais. Exemplos neste sistema:
- senha do RCC de um cliente exposta (log, tela, terceiro);
- acesso indevido ao painel `/admin` ou à conta Cloudflare/Neon;
- `assinaturas.json`, `.env.prod` ou o arquivo de auditoria lidos, copiados ou publicados;
- celular do servidor (J4 Core) perdido, roubado ou invadido;
- um cliente enxergando dados de outro;
- vulnerabilidade em dependência explorada.

Na dúvida, trate como incidente e registre.

## 2. Primeiras horas

1. **Anotar** quem percebeu, quando e o que viu (data e hora, sintoma). Não apagar nada.
2. **Conter:**
   - suspeita de painel invadido: `ADMIN_ATIVO=false` e reiniciar; trocar senha e TOTP do admin (`npm run admin:senha`, `npm run admin:totp`);
   - suspeita de vazamento de chave: trocar `SESSION_ENCRYPTION_KEY` (derruba todas as sessões) e pedir a troca da senha do RCC aos clientes afetados;
   - conta Cloudflare ou Neon: trocar a senha, revogar sessões e tokens; no Neon, rotacionar a senha do banco e atualizar `CEP_DATABASE_URL`;
   - aparelho perdido: apagar à distância, revogar o túnel (`cloudflared`) e trocar todos os segredos de `.env.prod`.
3. **Preservar evidências:** copiar `logs/sitrac.log.*` e o histórico de auditoria antes da rotação automática (30 e 180 dias).

## 3. Avaliar o risco (até 1 dia útil)

Responder e anotar:
- Que dados foram afetados? (credenciais do RCC, CPF/CNPJ, e-mails, só CEP?)
- Quantas pessoas e quais clientes?
- Há risco ou dano relevante para elas? (credencial usada para emitir CTR em nome de outro, fraude, exposição de documento)
- O dado estava cifrado ou estava só em memória?

Há **risco relevante** quando envolve credenciais, CPF/CNPJ em volume, dados de mais de um cliente, ou quando não é possível excluir o dano. Incidente só com endereços públicos por CEP normalmente não é.

## 4. Comunicar

Se houver risco ou dano relevante:
- **ANPD:** comunicar em **3 dias úteis** a partir do conhecimento do incidente (Resolução CD/ANPD 15/2024, conforme a skill de LGPD usada na auditoria; **confirme o prazo e o formulário atuais no site da ANPD** antes de usar). Conteúdo: natureza do incidente, dados e titulares afetados, medidas técnicas, riscos, o que foi feito e contato do encarregado.
- **Titulares afetados:** no mesmo prazo, por e-mail, com linguagem simples: o que aconteceu, que dados, o que fazer (trocar a senha do RCC) e contato.
- **Clientes do SITRAC** (transportadoras e prefeituras) cujos dados ou credenciais foram afetados: avisar sem demora. Quem é o controlador dos dados de CTR (RCC, prefeitura ou transportadora) **não está definido**; esclarecer com os responsáveis pelo RCC.
- **RCC:** avisar se credenciais de usuários do RCC foram expostas, para que possa bloquear acessos.
- **Fornecedores:** Cloudflare e Neon, se o incidente tiver origem neles. O DPA da Cloudflare prevê que ela avise o cliente "sem demora indevida" de incidente do lado dela.

Se não houver risco relevante, **não precisa notificar**, mas o registro é obrigatório.

## 5. Depois

- Corrigir a causa e **testar** a correção (`npm test`, `npm run test:e2e`).
- Rodar `npm run scan:segredos` e `npm audit`.
- Registrar o incidente (seção 6) e guardar por **5 anos**, mesmo os não notificados.
- Atualizar `docs/seguranca.md` e este plano se a causa mostrar uma lacuna.

## 6. Registro de incidentes

Copiar o modelo, preencher em local privado (não versionar com dados reais):

```
Incidente nº:               AAAA-NN
Data/hora de ocorrência:
Data/hora de conhecimento:
Quem detectou:
Descrição:
Dados e titulares afetados (tipo e quantidade):
Risco relevante? (sim/não e por quê):
Contenção feita (o que, quando):
Comunicado à ANPD? (data/protocolo ou motivo de não ter comunicado):
Comunicado aos titulares/controladores? (data):
Causa raiz:
Correção e teste:
Encerrado em:
```
