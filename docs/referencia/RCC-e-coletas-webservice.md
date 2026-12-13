# RCC e o coletas-webservice

## O que é o RCC

O RCC 2.0 é o sistema que as prefeituras usam para controlar os resíduos da construção civil, como entulho e caçambas. A peça central é o **CTR (Controle de Transporte de Resíduos)**, um documento que acompanha o resíduo desde quem gera até o destino final. O ciclo funciona assim:

- Um gerador (grande ou pequeno) pede a coleta.
- O transportador emite o CTR e leva o resíduo.
- O destinador recebe o resíduo no destino.

O sistema também cuida de cadastros (geradores, transportadores, tipos de caçamba), de pendências financeiras e de boletos.

## Para que serve este webservice

Ele é a porta de entrada por onde duas coisas conversam com o RCC:

- o **app mobile** de transportadores e destinadores (`WSColetas.asmx`), que emite, baixa e recebe CTRs em campo;
- o **sistema de impressão** dos tablets nos destinos finais (`WSColetasImpressao.asmx`), que lista CTRs pendentes e registra o recebimento.

## Como ele funciona

1. Cada chamada traz `iCodCidade`, login e senha. Não há token nem sessão.
2. O `iCodCidade` é procurado em `PrefeiturasCredenciadas.xml`. Esse arquivo diz qual banco SQL Server pertence àquele município (multi-tenant: um banco por prefeitura).
3. O método valida o login nesse banco. Só depois ele consulta ou grava, usando `WebUtils.execute()` para leitura e `WebUtils.SqlUpdate()` para escrita (ADO.NET puro, sem ORM).
4. A resposta é sempre um XML com `<codigo>` e `<mensagem>`.

| Código | Significado |
|--------|-------------|
| `00` | Sucesso |
| `01` | Cidade não localizada |
| `03` | Senha inválida |
| `04` | Retorno vazio ou erro na operação |
| `99` | Sistema indisponível |

Quando precisa de boleto, o serviço chama o `coletas-rcc-webapi` por meio do `RCCWebApi.cs`. Uma falha nessa chamada não impede o fluxo principal.

## Ponto de atenção

O `PrefeiturasCredenciadas.xml` mostrado no README traz usuário e senha de banco em texto puro. Vale conferir se o arquivo real está sendo versionado com esses dados.
