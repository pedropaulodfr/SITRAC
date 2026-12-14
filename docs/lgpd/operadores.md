# Inventário de operadores e transferências (LGPD)

Levantado em **2026-12-13**, em modo leitura (painéis da Cloudflare e do Neon, páginas públicas de contrato). Nada foi aceito, assinado nem alterado nas contas.
Revisar a cada trimestre ou quando entrar um fornecedor novo. Escopo: só o SITRAC (o RCC não está aqui).

## Resumo

| Operador | Papel | Dados pessoais que recebe | País do tratamento | Contrato | Situação |
|---|---|---|---|---|---|
| **Cloudflare, Inc.** (túnel `j4core`, proxy do domínio `spaceapps.online`, Zero Trust/Access) | Operador | **Todo o tráfego do SITRAC**: IPs, cookies de sessão, usuário e senha do RCC no login, CPF/CNPJ, nome, e-mail e endereço de geradores | Rede global; empresa nos EUA | Self-Serve Subscription Agreement + **DPA v6.4** (efetivo em 03/04/2026, publicado em cloudflare.com/cloudflare-customer-dpa) | ⚠️ ver pendências |
| **Neon** (Databricks, Inc.), projeto `sitrac` | Operador | Só **endereços públicos por CEP** (tabela `cep`: cep, logradouro, bairro, cidade, UF). Sem dado de pessoa | **Brasil**: AWS `sa-east-1` (São Paulo) | Databricks Master Cloud Services Agreement + Product Specific Schedule (Neon), atualizado em 14/10/2026, que cita o DPA | ✅ baixo risco |
| **ViaCEP** | Fonte pública consultada pelo servidor | Apenas o CEP digitado, enviado pelo servidor do SITRAC (sem dado do usuário) | Brasil | Serviço público, sem contrato | ✅ sem dado pessoal |

## Cloudflare

**O que o painel mostra** (conta `Default account`):
- Plano **Free** no domínio `spaceapps.online`, **Workers Free** e **Zero Trust Teams Free Base**. O domínio `sitrac.spaceapps.online` é servido por túnel nomeado (`j4core`).
- A conta é de **pessoa física**. Não há contrato Enterprise nem cláusulas negociadas.

**O que o DPA (v6.4) diz** (lido por inteiro em 2026-12-13, incluindo os Anexos 1 e 2):
- A Cloudflare age como **operador**; o cliente é o controlador (cláusula 2.3). Trata dados só para prestar o serviço e não usa para publicidade (3.1).
- Avisa **sem demora indevida** sobre incidente de segurança e ajuda na comunicação a autoridades e titulares (3.1 e, f, j).
- Avisa o cliente se receber pedido de titular e ajuda a atendê-lo (3.1 g, h).
- Apaga ou devolve os dados ao fim do contrato (3.1 i).
- Subprocessadores autorizados em lista pública (`cloudflare.com/gdpr/subprocessors`), com aviso prévio de 30 dias de mudanças (4.4).
- Declara certificação **Global CBPR / Global PRP** (3.2). Pela cláusula 7, se o país de origem dos dados reconhece o PRP como mecanismo de transferência, a transferência segue por ele. Se **não** reconhece, a Cloudflare só participa de transferência que cumpra por inteiro as leis do país de origem (7.3).
- Repassa pedidos de autoridades: avisa o cliente, contesta quando há conflito de leis e entrega o mínimo necessário (cláusula 8). Publica relatório de transparência semestral.
- O DPA prevalece sobre o contrato principal em matéria de dados pessoais (9.1). A responsabilidade da Cloudflare perante o cliente segue os limites do contrato principal (9.2).
- Segurança (Anexo 2): ISO 27001 e ISO 27701, SOC 2 Tipo II e PCI DSS nível 1; cifra em trânsito e em repouso; logs de acesso à infraestrutura guardados por 12 meses.
- Dados tratados (Anexo 1): logs de usuários finais (como IPs) e o conteúdo que passa pela rede, conforme o cliente decidir; logs de administradores (IP e e-mail).

**Pendências** (precisam de você ou do advogado):
1. Confirmar na conta que o DPA vale para ela. O texto diz que ele integra o contrato principal, mas **não vi um aceite registrado**; confira em *Manage account* e nos termos aceitos no cadastro.
2. **Conferido no texto inteiro: o DPA não menciona a LGPD, o Brasil nem a ANPD, e não traz as cláusulas-padrão brasileiras.** Os mecanismos de transferência detalhados (cláusulas 6.2 a 6.4) são para dados da **UE, Suíça e Reino Unido**. Para o Brasil só restam a definição genérica de "leis aplicáveis" (1.1 c, que inclui "todas as leis aplicáveis ao tratamento") e a cláusula 7 (Global PRP). Falta confirmar com o advogado se o Brasil reconhece o Global PRP como mecanismo do Art. 33 da LGPD e se isso basta. Hoje essa transferência **não tem um mecanismo claramente documentado**. Opções a avaliar: cláusulas-padrão da ANPD (precisam ser aceitas pela Cloudflare, o que o DPA padrão não prevê), consentimento específico, ou trocar o provedor de túnel/proxy por um que opere no Brasil.
3. A conta é pessoal e o plano é gratuito: decidir se o SITRAC vai continuar assim ou migrar para uma conta da empresa, com contrato que permita negociar.

**Risco prático:** como o TLS termina na Cloudflare, ela tecnicamente vê os dados em texto. O contrato proíbe uso fora do serviço, mas não elimina o fato. Está declarado na política de privacidade.

## Neon

- Projeto `sitrac`, banco `neondb`, **uma única tabela** (`public.cep`), região **AWS São Paulo**. Não há tabela com dados de pessoas.
- Contratante: **Databricks, Inc.** (controladora da Neon). O Schedule cita DPA, lista de subprocessadores (`databricks.com/legal/databricks-subprocessors`) e relatório SOC 2 sob pedido.
- Como os dados ficam no Brasil e não são pessoais, **não há transferência internacional relevante** para este uso. O Schedule cita a Grafana Labs (EUA) como subprocessador de infraestrutura (monitoramento); confira se algum dado do projeto chega a ela.
- O mesmo projeto não deve receber dado pessoal no futuro sem reavaliar este inventário.
- A conta Neon tem também os projetos `space-iptv` (São Paulo) e `hospedarn` (EUA), **de outros sistemas**, fora do escopo.

## ViaCEP

Consultado só pelo servidor, com o CEP. Não envia IP, nome nem sessão do usuário. Sem contrato. Risco apenas de disponibilidade.

## Como manter este documento

- Novo fornecedor que receba dado pessoal: incluir aqui **antes** de usar, com país, contrato e base legal.
- Atualizar a política de privacidade (`web/src/pages/privacidade.tsx`, itens 5 e 6) quando algo mudar.

## Pesquisa sobre o mecanismo de transferência (2026-12-13)

Busca na web (fontes abaixo). **Resumo do que apareceu e do que não apareceu**, sem valor de parecer jurídico:

- **Global CBPR / Global PRP:** nenhuma fonte encontrada diz que a ANPD os reconhece como mecanismo do Art. 33 da LGPD. Análise do Mayer Brown (2024) observa que o Regulamento (Resolução CD/ANPD 19/2024) **não trata** de selos, certificados e códigos de conduta (Art. 33, II, "d"). Portanto, a certificação da Cloudflare **não deve ser tratada como mecanismo válido** sem confirmação da ANPD ou do advogado.
- **Cláusulas-padrão da ANPD:** são o caminho mais usado. O prazo para incorporá-las aos contratos terminou em **agosto de 2025**. As cláusulas-padrão equivalentes (como as da UE) dependem de reconhecimento da ANPD e, segundo fonte de agosto de 2025, **não havia reconhecimento**. Não achei sinal de que a Cloudflare ofereça as cláusulas da ANPD no DPA padrão.
- **Decisão de adequação:** não encontrei decisão de adequação da ANPD para os EUA. (A skill de auditoria cita uma adequação com a UE em 2026; **não verifiquei**.)
- **Cloudflare especificamente:** nenhum resultado sobre a Cloudflare e a ANPD.
- **Fiscalização:** matéria do Migalhas indica que envio de dados ao exterior entrou no radar fiscalizatório da ANPD.

**Consequência prática:** enquanto não houver parecer, a posição mais prudente é tratar a transferência para a Cloudflare como **sem mecanismo comprovado** e escolher uma das saídas: (1) pedir à Cloudflare um aditivo com as cláusulas-padrão da ANPD (hoje só possível, em geral, em contrato Enterprise), (2) informar e obter consentimento específico e destacado, (3) usar um provedor de túnel/proxy que opere no Brasil ou na UE (se a adequação for confirmada).

Fontes: [Mayer Brown, nova regulamentação (2024)](https://www.mayerbrown.com/pt/insights/publications/2024/08/new-anpd-regulation-international-data-transfers) · [Mayer Brown, fim do prazo (2025)](https://www.mayerbrown.com/pt/insights/publications/2025/08/end-of-grace-period-implementation-of-brazils-standard-contractual-clauses-in-international-transfers-of-personal-data) · [ANPD, transferência internacional](https://www.gov.br/anpd/pt-br/assuntos/assuntos-internacionais/transferencia-internacional-de-dados/international-affairs) · [Migalhas, radar da ANPD](https://www.migalhas.com.br/quentes/449475/envio-de-dados-ao-exterior-entra-no-radar-fiscalizatorio-da-anpd)
