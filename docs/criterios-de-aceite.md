# Critérios de aceite (briefing, seção 13)

Para cada critério: o que foi entregue, **como foi verificado** e o que **não** foi. A diferença entre "real" e "simulado" importa:

- **Real** = conferido no serviço oficial do RCC (2026-12-12), só com leituras e com escritas sobre uma CTR inexistente.
- **Simulado** = conferido contra o RCC simulado do projeto (`tools/mock-rcc`), que fala o mesmo SOAP, mas cujo **sucesso de escrita é uma suposição nossa**.

| # | Critério | Situação | Como foi verificado | O que falta |
|---|---|---|---|---|
| 1 | Selecionar a prefeitura pela lista oficial | **Atendido** | `ListaPrefeituras` real (21 prefeituras); nenhuma lista no código; E2E `01` | — |
| 2 | Autenticar com as credenciais originais do RCC | **Atendido** | login real com a conta de teste; sem cadastro próprio; E2E `02`, `03` | textos reais de senha errada (`02`/`03`) nunca observados |
| 3 | Consultar dados reais do RCC | **Atendido** | leituras reais pelo mesmo cliente (`npm run rcc:smoke`); a interface foi testada contra o simulado | rodar a interface contra o RCC oficial com um navegador |
| 4 | Painel com dados oficiais | **Atendido** | 7 consultas por situação, cada número falha sozinho; E2E `01`, `04` | — |
| 5 | Listar e filtrar CTRs por situação | **Atendido** | E2E `01`, API; busca, ordem e página feitas sobre a lista do RCC (ele não tem) | filtro por **período** não existe no RCC |
| 6 | Consultar uma CTR | **Atendido** | por número; E2E `01`, `05` | — |
| 7 | Mostrar a ficha de impressão quando o RCC devolve | **Atendido** | link real avaliado (domínios permitidos); E2E `01` | ficha em outras prefeituras |
| 8 | Emitir CTR convencional | **Atendido (simulado)** | E2E `01` de ponta a ponta; API; o RCC só confirma se devolver `00` e a CTR for reconsultada | **sucesso real não verificado** |
| 9 | Emitir CTR de múltiplos resíduos | **Atendido (simulado)** | API contra o simulado (listas de classe e volume), montagem conferida com o WSDL | **sem teste de navegador** que preencha e envie; sucesso real não verificado |
| 10 | Emitir CTR com PGRCC | **Atendido (simulado)** | idem | idem |
| 11 | Enviar caçamba | **Atendido (simulado)** | E2E `01`, `04`; recusas reais do RCC verificadas (CTR inexistente, placa, caçamba) | sucesso real não verificado |
| 12 | Enviar caçamba com local de estacionamento | **Atendido (simulado)** | API; regra real de 5 dígitos com local verificada | sem teste de navegador; sucesso real não verificado |
| 13 | Enviar basculante | **Atendido (simulado)** | API; o defeito real (CTR inexistente → *SOAP Fault*) é evitado conferindo a CTR antes | sem teste de navegador; sucesso real não verificado |
| 14 | Retirar caçamba | **Atendido (simulado)** | E2E `01` (com confirmação explícita e destino escolhido na lista) | sucesso real não verificado |
| 15 | Solicitar CTR por localização | **Atendido (simulado)** | API (um e vários resíduos) | sem teste de navegador; sucesso real não verificado |
| 16 | Tratar erros e indisponibilidade | **Atendido** | código por método; RCC fora do ar, lento, ilegível, *Fault*; resultado **incerto** nunca repetido sozinho; E2E `02`, `04` | — |
| 17 | Proteger credenciais e sessões | **Atendido** | senha cifrada em memória, cookie `HttpOnly`/`SameSite`, CSRF, limite de tentativas, cabeçalhos, nada sensível em logs; revisão de segurança e 7 mutações pegas (`docs/seguranca.md`) | `.env.example` com valores (**pendência**); teste de invasão externo |
| 18 | Isolamento entre transportadores | **Atendido** | API e E2E `03` (a conta de outra empresa não enxerga as CTRs) | — |
| 19 | Interface responsiva e intuitiva | **Atendido em emulação** | 3 dispositivos, axe-core, alvos de 44 px, sem rolagem lateral, 15 telas em 360 px | **celular de verdade** e teste com usuários reais |
| 20 | Testes automatizados dos fluxos principais | **Atendido** | 371 de unidade/integração e 153 de navegador (151 passaram, 2 ignorados por desenho) | — |
| 21 | Documentação técnica suficiente | **Atendido** | `README`, `docs/` (arquitetura, configuração, segurança, cache, testes, implantação, RCC, diagramas, ADRs) | — |

## Exclusão de CTR (seção 5.12)

`ExcluiCTR` **existe no WSDL e responde, mas não está documentado**: sem códigos de retorno, sem regras. Ele está implementado só contra o simulado e **desligado por padrão**
(`RCC_FEATURE_EXCLUI_CTR=false`): sem tela, rota recusada com 403, nenhuma chamada de rede. **Nada foi simulado na interface, nenhum registro é removido localmente e nenhum outro método
substitui a exclusão.** Detalhes e como ligar: ADR 0005.

## Limitações do Web Service que o SITRAC não esconde

- Não há filtro por período em `ConsultaCTRs` (só por situação e por número). Não há método de criar usuário, trocar senha ou listar por período.
- O serviço não tem sessão: usuário e senha vão em toda chamada (por isso o servidor intermediário, ADR 0001).
- A documentação oficial diverge do serviço em **25 pontos** (por exemplo, `ConsultaCTR` não existe: o método real é `ConsultarCTR`). Vale o WSDL; a lista está em `docs/rcc/integracao.md`, seção 2.
- A latência é baixa nas consultas normais (0,1 a 0,8 s observados), mas uma prefeitura com o banco inacessível levou mais de 30 s para responder com erro; ver seção 8 do mesmo documento.

## Decisão que depende do responsável

A homologação das **escritas reais** (emitir uma CTR de teste, enviar, retirar e conferir) e a eventual liberação da exclusão exigem uma autorização específica e uma prefeitura de teste.
O roteiro sugerido está em `docs/rcc/integracao.md`, seção 10. Enquanto isso não for feito, os itens 8 a 15 devem ser lidos como **"prontos e testados contra o simulado"**, não como "confirmados no RCC".
