# Procedimento: pedidos de titulares de dados (LGPD, Art. 18)

**Canal oficial:** e-mail **sitracgestao@gmail.com**, informado na política de privacidade (`/privacidade`). Prazo de resposta completa: **15 dias** corridos a partir do recebimento (Art. 19, II). A confirmação de recebimento sai em até 2 dias úteis.

## 1. Onde há dados que o SITRAC controla

| Dado | Onde está | Como achar | Como corrigir / apagar |
|---|---|---|---|
| Empresa, usuários do RCC, situação e e-mail de contato | arquivo `ASSINATURAS_ARQUIVO` (`assinaturas.json`) | Painel `/admin` → Clientes | Painel: editar e-mail, remover usuário ou remover cliente |
| Histórico de ações do painel (usuário do admin, IP truncado) | `*.auditoria.jsonl` | Painel `/admin` → Histórico | Apagado sozinho após `AUDITORIA_RETENCAO_DIAS` (180). Não editar à mão; apagar antes só a pedido justificado |
| Registros técnicos do servidor | `logs/sitrac.log.*` | Buscar pelo `x-request-id` (sem nome, senha nem IP) | Apagados após 30 dias |
| Sessão e cache | memória do servidor | Não há como buscar por pessoa | Expiram sozinhos (minutos) |
| Dados de CTR (gerador, obra) | **RCC**, não o SITRAC | — | Orientar a pessoa a procurar os responsáveis pelo RCC (passo 5) |
| Dados do último gerador | `localStorage` do navegador da própria pessoa | Ela mesma, na tela de emissão | Botão "Apagar agora" ou "Sair" |

## 2. Passo a passo

1. **Receber e registrar.** Anotar no registro (seção 4): data de entrada, nome e e-mail de quem pediu, tipo de pedido e um protocolo `AAAA-NNN` (ex.: `2026-001`). Responder confirmando o recebimento e o protocolo.
2. **Confirmar quem é.** Responder sempre **para o e-mail já cadastrado** do cliente, ou pedir uma confirmação que só o titular teria (usuário do RCC + empresa). Não enviar dado pessoal para e-mail novo sem essa confirmação. Não pedir documento além do necessário.
3. **Identificar o tipo:**
   - **Confirmação e acesso:** listar o que consta nas linhas "SITRAC controla" da tabela e enviar em formato legível (texto ou CSV).
   - **Correção:** corrigir no painel e confirmar.
   - **Eliminação, anonimização ou bloqueio:** remover do painel. Registrar que o histórico de auditoria e os logs expiram sozinhos nos prazos acima, e informar a pessoa. Se houver obrigação legal de guardar (Art. 16), explicar qual.
   - **Portabilidade:** enviar os dados do SITRAC em CSV/JSON.
   - **Com quem compartilhamos:** responder com a lista de [`operadores.md`](operadores.md).
   - **Revogação de consentimento / oposição:** o SITRAC não depende de consentimento hoje; explicar a base legal e atender o que couber.
4. **Responder dentro de 15 dias**, em português simples, dizendo o que foi feito (ou por que não foi possível) e que a pessoa pode reclamar à ANPD (gov.br/anpd).
5. **Dado que está no RCC:** dizer à pessoa que o dado de CTR fica no RCC, gerido por terceiros, e não no SITRAC, e orientá-la a procurar os responsáveis pelo RCC. Quem responde pelo tratamento desses dados (RCC, prefeitura ou transportadora) **não está definido**: confirmar com os responsáveis pelo RCC antes de afirmar qualquer coisa à pessoa.
6. **Fechar o registro** com a data da resposta e o que foi entregue. Guardar por **5 anos**, sem o conteúdo dos dados entregues.

## 3. Modelos de resposta

**Confirmação de recebimento**
> Olá. Recebemos seu pedido sobre dados pessoais no SITRAC em [data]. Protocolo: [AAAA-NNN]. Vamos responder em até 15 dias. Para sua segurança, vamos confirmar sua identidade antes de enviar informações. — Canal de privacidade do SITRAC

**Resposta final**
> Olá. Sobre o protocolo [AAAA-NNN]: [o que foi feito / dados em anexo]. Seus dados no SITRAC ficam em [onde] e são mantidos por [prazo]. Dados de CTR ficam no RCC, que é gerido por terceiros; para eles, procure os responsáveis pelo RCC. Se achar que seus direitos não foram atendidos, você pode reclamar à ANPD (gov.br/anpd). — Canal de privacidade do SITRAC

## 4. Registro de solicitações

Arquivo: [`registro-solicitacoes.csv`](registro-solicitacoes.csv) (só o cabeçalho). **Não versionar com dados reais**: copiar para um local privado e preencher lá. Campos: protocolo, data de entrada, solicitante, tipo, identidade confirmada (sim/não), data da resposta, resumo do que foi feito, prazo cumprido (sim/não).

## 5. Revisão

Contar quantos pedidos chegaram e quantos foram atendidos no prazo, uma vez por semestre.
