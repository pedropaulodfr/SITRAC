# Respostas reais do RCC (anonimizadas)

Cada arquivo desta pasta é uma resposta **real** do serviço oficial (`https://ws.coletas.online/WSColetas.asmx`),
capturada em 2026-12-12 com a conta da "Prefeitura Coletas Teste". Servem de fixtures dos testes unitários e do
mock do RCC (`tools/mock-rcc`).

O que foi preservado exatamente como o serviço devolve: envelopes e namespaces, nomes de tags, formatos
(CEP com e sem hífen, placas `AAA-9999` / `AAA-9A99` / minúscula, CPF 11 e CNPJ 14 dígitos), textos de situação,
códigos e mensagens de erro, textos das listas de referência (classes, tipos de veículo, classificação).

O que foi **substituído por valores sintéticos**: números e ids de CTR (`TS-…`), placas, CPF/CNPJ (válidos, mas
inventados), nomes, e-mails, endereços, coordenadas, datas de `ListaMTRs`, `ID_Hash`, o token do link da ficha e a
descrição de `ListaDestinacao` (reduzida a 8 itens). `ConsultaCTRs-*` e `ListaMTRs` foram reduzidos a poucos itens
que mostram a variedade real (vários textos de situação por grupo, placas vazias, etc.).

| Arquivo | O que é |
|---|---|
| `ListaPrefeituras.xml` | as 21 prefeituras, sem alteração (lista pública) |
| `ListaClassificacao.xml`, `ListaTipoVeiculos.xml`, `ListaClassesResiduos.xml` | listas de referência, sem alteração |
| `ListaDestinacao.xml` | 8 destinos sintéticos (o real tem 406) |
| `ConsultaCTRs-situacao-00…06.xml` | CTRs reais por situação, anonimizadas; `-05-vazia` é a resposta real de situação sem CTRs |
| `ConsultarCTR-sucesso.xml` | link da ficha (token sintético) |
| `ConsultarCTR-erro-04-numero-invalido.xml`, `ConsultarCTR-erro-cidade.xml` | erros reais (texto no `<link>`) |
| `ListaMTRs.xml` | 3 CTRs em obra e 2 fiscalizações, anonimizadas |
| `EnviaCacambaObra-erro-02/03/07-*.xml`, `EnviaCacambaObra_Local-erro-03/16-*.xml`, `RetirarCacambaObra-erro-04-*.xml` | recusas reais a chamadas feitas com CTR inexistente |
| `EnviaBasculante-fault-ctr-inexistente.xml` | SOAP Fault real (stack trace do servidor omitido) |
| `erro-cidade-nao-localizada.xml`, `erro-99-conexao.xml`, `soap-fault-metodo-inexistente.xml` | erros reais de cidade, de indisponibilidade e de método inexistente |

**Não** são respostas reais: nenhuma resposta de sucesso de escrita (emitir, enviar, retirar, excluir). Elas nunca foram
obtidas, porque exigiriam gravar dados oficiais (ver `docs/rcc/integracao.md`, seção 10). O mock as simula, e é
rotulado como mock.
