# Product

<!-- impeccable:product-schema 1 -->

> Nota de origem: nenhuma entrevista foi feita. Os fatos abaixo vêm do briefing escrito do responsável
> pelo projeto (prompt de desenvolvimento do SITRAC), da documentação oficial do Web Service e do WSDL
> consultados em 2026-12-12. Tudo que é inferência está marcado como **[inferido]**.

## Platform

web

## Stack

delegated: o responsável pediu que a arquitetura fosse proposta. Escolha: SPA React 19 + TypeScript (Vite) servida
por um backend Node/Fastify que concentra toda a comunicação SOAP com o RCC (BFF). Motivo: o Web Service
exige login/senha em cada chamada e retorna XML; as credenciais nunca podem chegar ao navegador, então um
backend é obrigatório. Node 24 já está instalado na máquina do projeto; Python/.NET não são necessários.

## Users

- **Responsável operacional / escritório da transportadora**: emite CTRs, acompanha situação, confere
  divergências e recusas, consulta e imprime fichas. Usa computador ou tablet.
- **Motorista / auxiliar de campo**: registra o envio de caçamba à obra, a retirada e o envio de basculante,
  com a placa do veículo e o destino. **[inferido]** usa o celular, ao ar livre, às vezes com luz forte e
  conexão instável, em tarefas curtas e repetidas.
- Ambos têm, segundo o briefing, **pouca familiaridade com tecnologia**. Entram com o **mesmo login e senha
  que já têm no RCC**; não existe cadastro próprio do SITRAC.

## Product Purpose

Plataforma web independente que dá ao transportador de resíduos da construção civil uma forma simples de
consultar, emitir e gerenciar CTRs (Controle de Transporte de Resíduos) e de executar as operações de caçamba
(enviar à obra, retirar, enviar basculante) sem navegar pelo portal tradicional do RCC.

O **RCC (Coletas Online) continua sendo a fonte oficial** dos dados e quem processa as operações. O SITRAC é
uma camada de experiência e gestão sobre o Web Service oficial. Sucesso = o transportador faz o trabalho do
dia sem precisar do portal, e nunca vê como "feito" algo que o RCC não confirmou.

## Positioning

Uma camada de uso simples sobre o sistema oficial: usa as credenciais originais do transportador, mostra
somente dados e retornos oficiais e não mantém base paralela nem regras de negócio próprias. Isso é o que um
sistema com cadastro e dados próprios não poderia afirmar com verdade.

## Operating Context

- **RCC 2.0**: sistema das prefeituras para controle de resíduos da construção civil (entulho, caçambas).
  Ciclo: o gerador pede a coleta, o transportador emite a CTR e leva o resíduo, o destinador recebe.
- **Multi-prefeitura**: cada prefeitura (cidade) tem um banco próprio no RCC. O usuário escolhe a prefeitura
  antes de entrar. A lista oficial vem de `ListaPrefeituras` (21 itens em 2026-12-12; duas prefeituras de teste e
  nomes repetidos, então o código precisa aparecer na tela).
- **Web Service SOAP/XML** (`https://ws.coletas.online/WSColetas.asmx`): sem token nem sessão; **cada chamada
  carrega código da cidade, login e senha**. Resposta sempre com `<codigo>` e `<mensagem>`.
- **Latência observada** em 2026-12-12: ~0,3 s para erro de cidade; para uma cidade válida com banco
  inacessível, 15,7 s até o código 99 e, em outra tentativa, mais de 30 s. A interface precisa tolerar
  espera e indisponibilidade.
- **Situações de uma CTR** (documentadas): 00 Pendente de envio, 01 Em obra, 02 Em trânsito,
  03 Baixada sem divergência, 04 Baixada com divergência, 05 Baixada com inservível, 06 Recusada.

## Capabilities and Constraints

Verificado contra o `.docx`, o `.md` e o WSDL real (2026-12-12). Onde divergem, vale o **WSDL**.

- Consultar CTRs por situação (`ConsultaCTRs`; aceita também filtro por número) e abrir a ficha de impressão
  (`ConsultarCTR`, com "r"; o nome `ConsultaCTR` do `.docx` **não existe** no serviço).
- Emitir CTR: convencional, múltiplos resíduos, vinculada a PGRCC, por localização (um ou vários resíduos).
- Enviar caçamba à obra (com ou sem local de estacionamento), retirar caçamba, enviar basculante.
- **Não existe filtro por período** em `ConsultaCTRs`. Não inventar um.
- Em múltiplos resíduos, `Classe` é lista de inteiros e `Volume` é lista de **decimais** (o `.docx` diz inteiros).
- **Exclusão de CTR**: `ExcluiCTR` existe no WSDL e responde, mas **não está documentado** (sem códigos de
  retorno, sem regras). Fica **desativada por padrão**; decisão pendente do responsável (ver docs).
- Credenciais de teste do RCC: ficam **só** no `.env` (`RCC_TEST_*`, nunca no repositório). Com elas, em 2026-12-12, foram
  verificadas as consultas autenticadas e o formato real das respostas, e as escritas apenas sobre uma CTR que não existe
  (`docs/rcc/integracao.md`, seção 10). **Nenhuma escrita real foi feita**: o sucesso de emitir, enviar, retirar caçamba e basculante
  continua **não verificado** no serviço oficial e depende de autorização específica.
- Não há método para criar usuário, trocar senha ou listar CTRs por período.

## Brand Commitments

- Nome: **SITRAC — Sistema Integrado de Transporte e Controle de Caçambas**.
- Slogan: **"Sua operação sob controle."**
- Personalidade pedida: confiança, organização, controle operacional, agilidade, profissionalismo, simplicidade.
- Não pode parecer sistema administrativo antigo ou burocrático. Moderno, limpo, objetivo, intuitivo.
- Idioma: português do Brasil, em linguagem simples, sem jargão técnico desnecessário.
- Não há logotipo, paleta ou fotografias fornecidos pelo responsável.

## Evidence on Hand

- `D:\Downloads\RCC-e-coletas-webservice.md` e `D:\Downloads\Especificação Técnica - Web Service Coletas Online.docx`
  (documentação oficial; cópia de trabalho em `docs/referencia/`).
- WSDL real e respostas reais de `ListaPrefeituras`, de erro de cidade inválida e de SOAP Fault.
- **Ausências (não fabricar)**: dados reais de CTR, classes, classificações, destinos e veículos (exigem login);
  fotos; depoimentos; métricas de uso; logotipo.

## Product Principles

1. **O RCC é a verdade.** Nada aparece como concluído antes do retorno oficial; erros e indisponibilidade
   são mostrados como são, nunca mascarados com dados de exemplo.
2. **Uma tarefa por vez, em palavras do dia a dia.** Telas curtas, ação principal evidente, texto sem jargão.
3. **A situação da CTR se entende sem cor.** Todo status tem rótulo e ícone, nunca só cor.
4. **Todo erro diz o que fazer em seguida**, e quando o resultado de uma gravação é incerto, a tela manda
   conferir antes de repetir (para não duplicar CTR).
5. **Credenciais ficam só no servidor.** O navegador nunca recebe nem guarda a senha do RCC.

## Accessibility & Inclusion

- Meta: WCAG 2.2 AA em toda a interface; contraste reforçado (7:1) nos textos principais quando possível.
- Alvos de toque de no mínimo 44×44 px; texto de no mínimo 16 px; foco de teclado sempre visível.
- Funcionar bem em celular, tablet e computador; **[inferido]** legível ao sol e com uma mão só.
- Respeitar `prefers-reduced-motion`. Mensagens de erro anunciadas a leitores de tela e próximas ao campo.
- Público com pouca familiaridade com tecnologia: evitar formulários longos e vocabulário técnico.
