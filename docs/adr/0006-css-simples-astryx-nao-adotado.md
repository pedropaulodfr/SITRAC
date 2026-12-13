# ADR 0006 — CSS simples com tokens; Astryx avaliado e não adotado

- **Status:** aceita
- **Data:** 2026-12-12

## Contexto

O briefing pede uma identidade visual própria, simples, para pessoas com pouca familiaridade com tecnologia, e a avaliação do **Astryx**
(biblioteca de design system) como possível base. O público usa celular, tablet e computador, muitas vezes ao ar livre.

## Decisão

Interface em **CSS simples**, organizado em **tokens** (`web/src/styles/tokens.css`: cor, tipografia, espaço, raio, movimento, foco), com um conjunto
pequeno de componentes próprios (`Button`, `Field`, `Combobox`, `Notice`, `StatusChip`, `ReviewScreen`, `OperationResult`...). Fontes **locais**
(`@fontsource`), para que a CSP seja `'self'` e nada seja baixado de terceiros.

**O Astryx foi avaliado e não foi adotado.** O que foi feito: o pacote `@astryxdesign/core` (0.7.23, licença MIT) foi instalado numa **pasta temporária fora do
projeto** e seu inventário foi lido (178 componentes, 58 modelos de página, cerca de 35 MB, exige React ≥ 19 e `@stylexjs/stylex ^0.19`). **Não foi construído nenhum
protótipo do SITRAC com ele**: a decisão vem da leitura do pacote, não de um teste de construção.

Motivos da recusa:

1. **Duas linguagens de estilo.** Ele usa StyleX; o SITRAC já tem tokens em CSS simples, com contraste, foco e alvos de toque ajustados ao público. Misturar exigiria reconciliar os dois.
2. **Versão 0.x.** Interfaces ainda podem mudar; o projeto precisa de estabilidade para manutenção por quem não é do time.
3. **Os fluxos do SITRAC são específicos** (conferência antes de enviar, resultado incerto, carimbo "consultado no RCC às…"), e componentes genéricos de painel não os cobrem.
4. **Peso e superfície de dependência** maiores do que o necessário para 14 telas.

## Consequências

- (+) Controle total de acessibilidade e de desempenho; menos dependências.
- (−) Mais componentes a manter. Reavaliar quando o Astryx chegar à versão 1.0, se o projeto crescer.
