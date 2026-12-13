# Integração SITRAC ⇄ RCC / Coletas Online

Documento de referência da camada SOAP. **Quando a documentação e o serviço divergem, vale o WSDL e o
comportamento real observado**, e a divergência fica registrada aqui.

Legenda de confiança:

| Rótulo | Significado |
|---|---|
| **Verificado** | observado em chamada real ao serviço oficial, com as credenciais de teste, em 2026-12-12 |
| **WSDL** | consta no contrato `docs/referencia/WSColetas.wsdl` (baixado do endpoint oficial) |
| **Doc** | consta só na documentação (`.docx` / `.md`), ainda não observado no serviço |
| **Presumido** | formato assumido; **não** foi possível confirmar sem executar uma escrita real (ver seção 10) |

Fontes: `docs/referencia/Especificação Técnica - Web Service Coletas Online.docx` (última revisão 21/10/2025),
`docs/referencia/RCC-e-coletas-webservice.md`, `docs/referencia/WSColetas.wsdl`.
Respostas reais anonimizadas: `tools/mock-rcc/fixtures/real/` (ver o `LEIA-ME.md` da pasta).

---

## 1. Transporte

| Item | Valor | Confiança |
|---|---|---|
| Endpoint | `https://ws.coletas.online/WSColetas.asmx` | Verificado |
| Endereço dentro do WSDL | `http://ws.coletas.online/WSColetas.asmx` (sem TLS). **O SITRAC usa HTTPS**, que responde normalmente | Verificado |
| Protocolo | SOAP 1.1 (`Content-Type: text/xml; charset=utf-8`, cabeçalho `SOAPAction: "http://tempuri.org/<Metodo>"`). O WSDL também publica SOAP 1.2 (não usado) | Verificado |
| Namespace | `http://tempuri.org/` | WSDL |
| Autenticação | Sem token nem sessão. **Toda chamada** leva `iCodCidade`, `stLoginUser`, `stSenhaUser` (exceto `ListaPrefeituras`) | Verificado |
| Forma da resposta | Todo `…Result` é `xs:any`: o XML vem **embutido como nós**, não como texto escapado. Raiz: `<resultado xmlns="">` com `<codigo>` e `<mensagem>` | Verificado |
| Erro de negócio | HTTP **200** com `codigo` diferente de `00` | Verificado |
| Método inexistente / defeito interno | HTTP **500** com `soap:Fault`. O `faultstring` traz **stack trace do servidor** (nunca exibir ao usuário) | Verificado |
| Ordem dos parâmetros | O WSDL usa `xs:sequence`: o SITRAC envia os elementos **na ordem do WSDL**. Um teste automatizado compara o catálogo de métodos com o WSDL | WSDL |
| IDs de prefeitura | Strings com zero à esquerda (`"03"`); o parâmetro `iCodCidade` é `int` | Verificado |

Exemplo de resposta real (`ListaPrefeituras`, resumida):

```xml
<ListaPrefeiturasResult>
  <resultado xmlns="">
    <codigo>00</codigo><mensagem>Processamento ocorreu com sucesso</mensagem>
    <Item><id>03</id><desc>Prefeitura Coletas Teste</desc></Item>
    <Item><id>99</id><desc>Prefeitura de Teste WS CTR</desc></Item>
    …
  </resultado>
</ListaPrefeiturasResult>
```

`ListaPrefeituras` devolveu **21 prefeituras**; os códigos **01 e 03 têm a mesma descrição** ("Prefeitura Coletas
Teste"), "Prefeitura da Serra" (02) e "Prefeitura de Serra" (18) são parecidas e a capitalização é irregular. Por isso
a interface **sempre mostra o código** junto do nome e a ordenação é feita pelo SITRAC.

---

## 2. Divergências entre documentação e serviço

| # | Documentação diz | WSDL / serviço real | Decisão no SITRAC | Confiança |
|---|---|---|---|---|
| 1 | Consulta individual chama-se `ConsultaCTR`, parâmetro `Numero_CTR`, retorno `Link` | O método real é **`ConsultarCTR`** (com "r"), parâmetro `stNumeroCTR`. `ConsultaCTR` devolve SOAP Fault. Em erro, o texto vem em **`<link>`**, não em `<mensagem>` | Usa `ConsultarCTR`; só trata `<link>` como URL com código `00` | Verificado |
| 2 | Nenhum método de exclusão | **`ExcluiCTR`** existe e responde (`stNumeroCTR`, `stMotivoAlteracao`), sem documentação | Seção 7: implementado, **desativado por padrão** | WSDL + Verificado (só com cidade inválida) |
| 3 | `ConsultaCTRs` recebe só `Status` | WSDL tem também **`stNumeroCTR`** | Busca por número usa o filtro oficial | Verificado |
| 4 | Parâmetros com nomes conceituais (`Codigo_Cidade`, `LoginUser`…) | Notação húngara: `iCodCidade`, `stLoginUser`, `stSenhaUser`, `iTipoVeiculo`, `iClasse`, `ivolume`, `stNumeroCTR`… | Nomes do WSDL | WSDL |
| 5 | `Classe` e `Volume` são "Array de Int" | `iClasse` = `ArrayOfInt` (`<int>`), **`ivolume` = `ArrayOfFloat`** (`<float>`). Em `SolicitaCTR` o volume é `int`; em `SolicitaCTR_Local`, `float` | Volume decimal só onde o WSDL permite | WSDL |
| 6 | `SolicitaCTR_PGRCC` não lista local de estacionamento | WSDL inclui **`CTR_LocalEstacionamento`** e `NumeroPGRCC` (`int`) | Local opcional no formulário PGRCC | WSDL |
| 7 | `EnviaBasculante.Destino` vem de `LocaisDestinacao` | Esse método **não existe**. O WSDL tem `ListaDestinacao`; o parâmetro é `idDestino` (`int`) | Usa `ListaDestinacao` | WSDL + Verificado |
| 8 | `RetirarCacambaObra.DataRetirada` descrito como "data do envio da caçamba" (texto copiado) | É a data da retirada (`dd/mm/aaaa`) | Rótulo correto na interface | Doc |
| 9 | `RecebeCtrGG/ATT` | Autenticam como **Destino Final** | Fora de escopo | WSDL |
| 10 | Nomes `ListaClasseResiduos`, `ListaTipoVeículo`, `ListaClassificação` | Reais: `ListaClassesResiduos`, `ListaTipoVeiculos`, `ListaClassificacao` | Nomes do WSDL | Verificado |
| 11 | `.md`: `04` = "Retorno vazio ou erro"; `02` ausente | `.docx`: `02` = "Usuário não localizado"; `04` muda de significado em cada método | Códigos **por método**; nunca globais | Doc |
| 12 | `ListaCTRDestino` não citado | Existe no WSDL (`stStatus`), voltado ao Destino Final | Não usado | WSDL |
| 13 | Placa `AAA-9999`; Mercosul não documentada | A mensagem de erro real do RCC diz: *"utilize o formado (AAA-9X99). Sendo X letra ou número. Obs: Utilize hífen mesmo sendo placas MercoSul."* Os dados reais guardam `AAA-9A99` | SITRAC envia **sempre com hífen** (`ABC-1234`, `ABC-1D23`) | Verificado |
| 14 | `ConsultaCTRs` com `Status` "ausente" parece listar tudo | **`stStatus` vazio equivale a `00`** (devolveu as mesmas CTRs pendentes). Status inválido (`09`) responde **sucesso com lista vazia**, sem erro | Situação é validada antes de chamar. "Todas" = sete consultas | Verificado |
| 15 | Filtro por situação e por número combináveis | Com **número informado, a situação é ignorada**: a CTR vem mesmo com situação diferente. Número inexistente = sucesso com lista vazia | Detalhe da CTR = 1 chamada por número | Verificado |
| 16 | As 7 situações são os textos da CTR | O texto de cada item (`Status`) é **mais detalhado** que os 7 grupos (seção 4). `Apreendida` aparece nos grupos 01 e 02 | Tela mostra o grupo **e** o texto do RCC | Verificado |
| 17 | Retorno de `ConsultaCTRs` traz `Classe` e `Volume` | Cada item traz **`<Residuo><Id/><Qtde/></Residuo>`**; não há data de emissão nem volume por unidade | Mapper lê `Residuo`; nome e unidade da classe vêm de `ListaClassesResiduos` | Verificado |
| 18 | `ConsultaCTR` retorna "Link" | Com sucesso o link é `http://treinamento.coletasonline.com.br/Transportador/CTR/ImprimeCTR.aspx?id=<token>`: **http** e domínio que **não resolve** na internet pública. Com número inexistente: `04` e texto "Número da CTR inválido" (em `<link>`) | Não reescreve o link; só aceita domínios do RCC; mostra o aviso quando o endereço não abre | Verificado |
| 19 | `EnviaCacambaObra`: `02` = usuário, `03` = senha, `04` = CTR não localizada | O serviço devolve **`02 "CTR não localizada"`** e **`03 "O número da Caçamba deve conter apenas dígitos numéricos."`** / **`03 "Por favor, informe o número da Caçamba."`**. A validação do número da caçamba vem **antes** da busca da CTR, e a placa (`07`) também | **O texto manda**: `02`/`03` só são "login" se o texto falar de usuário/senha (`resolveCode`). Número da caçamba: só dígitos | Verificado |
| 20 | `EnviaCacambaObra_Local`: mesma tabela | Número da caçamba com **no máximo 5 dígitos** (`03`); CTR inexistente responde `04 "CTR não localizada"`; local inválido responde **`16 "Local de Estacionamento inválido. Utilize 'Via Pública' ou 'Canteiro de Obra'."`** (código fora da tabela). A não-Local aceitou 9 dígitos | Limite de 5 dígitos validado quando há local. Os dois textos de local ficam **confirmados** | Verificado |
| 21 | `EnviaBasculante`: `04` = CTR não localizada | Com CTR inexistente o serviço responde **SOAP Fault** (`ArgumentException … @idCTR`: defeito do servidor), não `04`. Placa inválida responde `07` normalmente | SITRAC confere se a CTR existe (`ConsultaCTRs` por número) **antes** de enviar; um Fault em escrita é tratado como resultado **incerto** | Verificado |
| 22 | `RetirarCacambaObra` | Respondeu como documentado: `04 "CTR não localizada"`. A busca da CTR vem **antes** da validação de data e destino | Idem ao anterior | Verificado |
| 23 | `ListaMTRs`: "CTRs em Obra e Fiscalizações Clandestinas" | `Processo` = `CTR` ou `CLANDESTINA`. Fiscalização vem sem gerador, sem identificação da caçamba e sem classe. `QtdeCacambas` é igual em todas as linhas (250): parece cadastro do transportador, não da CTR | Tela "Obras" separa CTRs de fiscalizações; `QtdeCacambas` não é exibido | Verificado |
| 24 | `ListaDestinacao` é uma lista simples | **406 destinos** na conta de teste, com o CNPJ no início da descrição (`<cnpj> - <nome>`) | Campo de busca (não um `<select>` gigante) | Verificado |
| 25 | `ListaClassificacao` com várias opções | A conta de teste devolve **1** classificação ativa, mas CTRs antigas têm outras (`2`, `3`, `6`) | A descrição de cada CTR vem do próprio item (`Classificacao_Descricao`) | Verificado |

---

## 3. Métodos usados pelo SITRAC (nomes e ordem do WSDL)

Parâmetros comuns de autenticação (omitidos abaixo): `iCodCidade:int`, `stLoginUser:string`, `stSenhaUser:string`.

| Funcionalidade | Método WSDL | Demais parâmetros (em ordem) |
|---|---|---|
| Prefeituras (antes do login) | `ListaPrefeituras` | — (sem autenticação) |
| Validar login e carregar listas | `ListaClassificacao`, `ListaTipoVeiculos`, `ListaClassesResiduos`, `ListaDestinacao` | — |
| CTRs em obra e fiscalizações | `ListaMTRs` | — |
| Listar CTRs | `ConsultaCTRs` | `stStatus:string`, `stNumeroCTR:string` |
| Ficha de impressão | `ConsultarCTR` | `stNumeroCTR:string` |
| Emitir (1 resíduo) | `SolicitaCTR` | `iTipoVeiculo:int, iClassificacao:int, iClasse:int, ivolume:int, iGGTipo:int,` `GG_CPF, GG_Nome, GG_Email, GG_Endereco_CEP, GG_Endereco_Rua, GG_Endereco_Num, GG_Endereco_Compl, GG_Endereco_Bairro, GG_Endereco_Cidade,` `CTR_CEP, CTR_Rua, CTR_Num, CTR_Compl, CTR_Bairro, CTR_Cidade` (strings) |
| Emitir (vários resíduos) | `SolicitaCTR_MultiplosResiduos` | igual, com `iClasse:ArrayOfInt` e `ivolume:ArrayOfFloat` |
| Emitir com PGRCC | `SolicitaCTR_PGRCC` | igual ao anterior + `CTR_LocalEstacionamento:string` + `NumeroPGRCC:int` |
| Emitir por localização (1 resíduo) | `SolicitaCTR_Local` | como `SolicitaCTR`, `ivolume:float`, + `CTR_LocalEstacionamento` |
| Emitir por localização (vários) | `SolicitaCTR_LocalMultiplosResiduos` | como `…MultiplosResiduos` + `CTR_LocalEstacionamento` |
| Enviar caçamba à obra | `EnviaCacambaObra` | `stNumeroCTR, stDataEnvio, stPlacaVeiculo, stIDentificacaoCacamba` (**só dígitos**) |
| Enviar caçamba (com local) | `EnviaCacambaObra_Local` | os mesmos + `stLocalEstacionamento` (`Via Pública` ou `Canteiro de Obra`; caçamba com **até 5 dígitos**) |
| Retirar caçamba | `RetirarCacambaObra` | `stNumeroCTR, stDataRetirada, stPlacaVeiculo, idDestino:int` |
| Enviar basculante | `EnviaBasculante` | `stNumeroCTR, stDataEnvio, stPlacaVeiculo, idDestino:int` |
| Excluir CTR (desativado) | `ExcluiCTR` | `stNumeroCTR, stMotivoAlteracao` |

Datas: `dd/mm/aaaa` (strings). Arrays: `<iClasse><int>1</int><int>2</int></iClasse>` e `<ivolume><float>1</float><float>2.5</float></ivolume>`.

Formatos de campo enviados (decididos a partir dos dados reais): CPF/CNPJ **só dígitos** (todo documento guardado no RCC
tem 11 ou 14 dígitos); CEP **`99999-999`** (os dados reais têm as duas formas, a maioria com hífen); placa **com hífen**.

### Escolha automática do método na emissão

| Opção na tela | Método |
|---|---|
| Um resíduo, sem local, sem PGRCC | `SolicitaCTR` (volume **inteiro**) |
| Vários resíduos, sem local, sem PGRCC | `SolicitaCTR_MultiplosResiduos` |
| Com número de PGRCC | `SolicitaCTR_PGRCC` (aceita um ou vários resíduos) |
| Com local de estacionamento, um resíduo | `SolicitaCTR_Local` |
| Com local de estacionamento, vários resíduos | `SolicitaCTR_LocalMultiplosResiduos` |

---

## 4. Situações da CTR

`stStatus` aceita `00`…`06`. **Não confundir** com os códigos de retorno das operações (seção 5).

| Grupo (`stStatus`) | Nome no SITRAC (briefing) | Textos reais de `Status` observados nesse grupo |
|---|---|---|
| `00` | Pendente de envio | `Pendente` |
| `01` | Em obra | `Pendente de Retirada da Obra`, `Apreendida`, `Em Obra` |
| `02` | Em trânsito | `Em trânsito ao Destino Final`, `Não entregue ao destino final`, `Apreendida` |
| `03` | Baixada sem divergência | `Recebida Sem Divergência` |
| `04` | Baixada com divergência | `Recebida Com Divergência` |
| `05` | Baixada com inservível | *(nenhuma CTR na conta de teste)* |
| `06` | Recusada | `Recusada no Destino Final` |

O item **não traz o código do grupo**, só o texto. Em listas por situação o grupo é o filtro usado. Em consulta por
número, o SITRAC deduz o grupo do texto **só quando é inequívoco** (`Apreendida` não é: fica sem grupo e mostra só o
texto do RCC). Outros textos podem existir em outras prefeituras; texto desconhecido nunca é "adivinhado".

---

## 5. Códigos de retorno por operação

Cada método tem a sua própria tabela. O SITRAC **mostra sempre o código e o texto oficial** e acrescenta uma
orientação em português simples (`server/src/rcc/codes.ts`).

- **Comuns às consultas** (`Lista*`, `ConsultaCTRs`): `00` sucesso · `01` cidade não localizada · `02` usuário não
  localizado · `03` senha inválida · `99` sistema indisponível. `ListaPrefeituras` só tem `00` e `99`.
- **`ConsultarCTR`**: comuns + `04`. Doc: "Esta CTR não pertence a este transportador". **Real** (número inexistente):
  "Número da CTR inválido", em `<link>`.
- **`SolicitaCTR*`**: `04` endereço do gerador incompleto · `05` endereço da obra incompleto · `06` CEP da obra não
  corresponde à cidade · `07` CEP do gerador não corresponde à cidade · `08` tipo de veículo inválido · `09` tipo GG
  inválido · `10` transportador inativo · `11` classe inativa ou inválida · `12` volume acima da capacidade ·
  `13` CPF/CNPJ do gerador inválido · `14` classificação inativa ou inválida · `15` rever "Classe" e "Volume" ·
  `16` só é permitido emitir CTR para a cidade da prefeitura informada. Sucesso traz `numero_CTR` e `ID_CTR` (**Doc**).
- **`EnviaCacambaObra` / `_Local`**: tabela do .docx em `codes.ts`, **mas o serviço real a contradiz** (seção 2, linhas
  19 e 20): `02 "CTR não localizada"`, `03` para número de caçamba inválido, `07` placa, `16` local inválido.
- **`RetirarCacambaObra`**: `04` CTR não localizada (**Verificado**); demais **Doc**.
- **`EnviaBasculante`**: `07` placa (**Verificado**); CTR inexistente = SOAP Fault, não `04`; demais **Doc**.
- **`ExcluiCTR`**: sem documentação. Observado: `01 "Cidade Não Localizada"`.

Regra de classificação (`resolveCode`): **nas operações, o texto oficial manda**. `01`, `02` e `03` só são tratados como falha
de login quando a mensagem fala de cidade, usuário ou senha. Do contrário seriam um erro de digitação (número da caçamba,
por exemplo) tratado como "usuário ou senha inválidos", e a pessoa seria deslogada sem motivo.

**Exceção: a própria checagem de login** (`RccClient.verificarLogin`, que chama `ListaClassificacao`). Ali `01`, `02` e `03`
valem como credenciais **pelo código**, sem olhar o texto: `ListaClassificacao` não usa esses códigos para outra coisa, e
se o RCC mudar a redação de "Senha informada é inválida", quem erra a senha continua sendo contado pelo limite de
tentativas e recebendo a resposta genérica (sem código nem texto do RCC, para não revelar se foi o usuário ou a senha).

Textos reais observados: `01` "Cidade Não Localizada" · `99` "Erro na conexao ou sistema indisponivel" · `04` (ConsultarCTR)
"Número da CTR inválido" · `02` (EnviaCacambaObra) "CTR não localizada" · `03` (EnviaCacambaObra) "O número da Caçamba deve conter
apenas dígitos numéricos." · `03` (_Local) "Por favor, informe o número da Caçamba com o máximo de 5 dígitos." · `16` (_Local)
"Local de Estacionamento inválido. Utilize 'Via Pública' ou 'Canteiro de Obra'." · `07` "Placa de veículo inválida, utilize o formado
(AAA-9X99). Sendo X letra ou número. Obs: Utilize hífen mesmo sendo placas MercoSul."

---

## 6. Estruturas reais das respostas (Verificado)

**Listas de referência** (`ListaClassificacao`, `ListaTipoVeiculos`, `ListaClassesResiduos`, `ListaDestinacao`):
`<Item><id/><desc/></Item>`; `ListaClassesResiduos` acrescenta `<unidade>M3</unidade>` (exibido como m³).

**`ConsultaCTRs`**, um `<Item>` por CTR:

```
ID_CTR, Numero_CTR, Status (texto), TipoVeiculo, TipoVeiculo_Descricao, PlacaVeiculo (vazia até o envio),
Classificacao, Classificacao_Descricao, Residuo{Id, Qtde}, GGTipo (texto, ex.: "Transportador"),
GG_CPF, GG_Nome, GG_Email, GG_Endereco_{CEP,Rua,Num,Compl,Bairro,Cidade},
CTR_{CEP,Rua,Num,Compl,Bairro,Cidade}, ID_Hash
```

`ID_Hash` é um identificador interno do RCC: não é exibido nem repassado ao navegador. Não há data de emissão.
Formatos heterogêneos: CEP com e sem hífen; placa `AAA-9999`, `AAA-9A99` e até minúscula; CPF/CNPJ só com dígitos.

**`ListaMTRs`**, um `<Item>` por CTR em obra (`Processo=CTR`) ou fiscalização (`Processo=CLANDESTINA`):

```
Processo, Registro (dd/mm/aaaa hh:mm:ss), NumeroMTR, IdentificacaoCacamba, DataEntrega (dd/mm/aaaa hh:mm:ss),
Endereco, Numero, Complemento, Bairro, Cidade, UF, cep, Latitude, Longitude, Gerador, NomeGerador,
Transportador, NomeTransportador, Licenca, QtdeCacambas, Classe, Qtde (m³)
```

`Transportador`/`NomeTransportador` são sempre o próprio usuário e não são repassados. Na conta de teste havia caçambas
em obra desde 2023: a `DataEntrega` permite mostrar **"há quanto tempo está em obra"** sem inventar dado.

---

## 7. Exclusão de CTR (seção 5.12 do briefing)

**Conclusão da investigação:** o serviço **possui** o método `ExcluiCTR(iCodCidade, stLoginUser, stSenhaUser,
stNumeroCTR, stMotivoAlteracao)`; ele aparece no WSDL e responde de verdade. Nenhum dos dois documentos o descreve,
então **não se sabe**: quais situações de CTR podem ser excluídas, se a exclusão é definitiva ou apenas cancelamento,
quais códigos de retorno existem, nem se há efeito sobre a caçamba.

Decisão:

1. O método está implementado e testado **apenas com mock** na camada SOAP.
2. A rota e o botão ficam **desligados** (`RCC_FEATURE_EXCLUI_CTR=false`). Nada é simulado na interface e nenhum
   registro é removido localmente. Com a trava desligada o cliente **nem faz a chamada de rede**.
3. Ligado, o fluxo exige motivo digitado, confirmação explícita, e **só considera a CTR excluída depois de reconsultar
   o RCC** e confirmar que ela saiu (o código `00` sozinho não basta: o significado dos códigos não está documentado).
4. **Não foi executada nenhuma exclusão real**, nem sequer uma chamada de `ExcluiCTR` autenticada. Antes de ligar,
   confirmar com o RCC as regras e códigos do método e validar em ambiente de homologação.

---

## 8. Latência e indisponibilidade

| Situação | Tempo observado |
|---|---|
| `ListaPrefeituras` | 0,3 a 0,6 s |
| Listas e consultas na prefeitura de teste (62 itens em `ListaMTRs`, 58 CTRs em obra) | 0,1 a 0,8 s por chamada; as sete situações em paralelo: ~0,8 s |
| Erro de cidade inexistente (não toca em banco) | ~0,3 s |
| Cidade válida (99) com banco inacessível | 1ª tentativa: **> 30 s** (timeout do cliente); 2ª: **15,7 s** → `99 "Erro na conexao ou sistema indisponivel"` |

Consequências: timeouts de leitura 40 s e de escrita 60 s (configuráveis), **sem retry em escrita**, **uma** nova
tentativa em leitura (só queda de conexão ou HTTP 502/503/504), limite de chamadas simultâneas e indicação de progresso.
Quando uma **escrita** estoura o tempo, cai depois do envio, recebe `99` ou um SOAP Fault, o resultado é **incerto**: a
interface manda conferir a lista antes de repetir (evita CTR duplicada). Falha *antes* do envio (DNS, conexão recusada,
certificado) não deixa dúvida: nada foi registrado.

---

## 9. Limitações conhecidas

- `ConsultaCTRs` filtra apenas por **situação** e por **número**. **Não há filtro por período**, paginação nem data de
  emissão no item. O SITRAC não inventa filtro de data; busca textual e paginação são feitas sobre o que o RCC devolveu.
- "Todas as CTRs" exige **sete consultas** (uma por situação); situação vazia equivale a `00`.
- Não há método para criar usuário, trocar senha ou listar transportadores.
- Indicadores do painel são **contagens por situação** dos dados retornados, mais o tempo em obra vindo de `ListaMTRs`;
  não há série histórica.
- Sem método de "cancelar" além do `ExcluiCTR` não documentado.
- Defeito do serviço: `EnviaBasculante` com CTR inexistente devolve SOAP Fault.
- O link da ficha da prefeitura de teste aponta para um domínio que não resolve na internet pública e usa `http`.
  **Contorno aplicado no SITRAC (2026-12-12, a pedido do usuário):** o sufixo `coletasonline.com.br` é trocado por `coletas.online` antes de mostrar o link (o caminho e o `id` são os mesmos e o endereço novo abre a ficha). É uma suposição confirmada só na prefeitura de teste; o correto é o RCC devolver o domínio certo. Ver `server/src/rcc/ficha-link.ts`.

---

## 10. O que foi verificado e o que continua pendente

**Verificado em 2026-12-12, com as credenciais de teste, só com leituras** (`npm run rcc:smoke`): login, as quatro listas
de referência, `ConsultaCTRs` das sete situações, consulta por número, `ConsultarCTR` (ficha), `ListaMTRs`.

**Verificado por escrita "segura"** (`npm run rcc:smoke -- --escritas-seguras`): `EnviaCacambaObra`,
`EnviaCacambaObra_Local`, `RetirarCacambaObra` e `EnviaBasculante` foram chamados **somente com a CTR inexistente
`ZZ-00000000`** (e, em sondagens avulsas, com campos inválidos). O RCC recusou todas; nada foi gravado. Isso validou o
formato dos envelopes de escrita e revelou as divergências 13 e 19 a 22.

**Pendente — exige uma escrita real e uma autorização específica** (nada disso foi executado):

1. `SolicitaCTR*` (as cinco): formato aceito de CPF/CNPJ, CEP e placa no payload; formato do retorno (`numero_CTR`,
   `ID_CTR`); como o RCC devolve CTR de **vários resíduos** (um item com vários `<Residuo>` ou um item por resíduo);
   o texto de situação que a CTR recém-criada recebe.
2. Sucesso (`00`) de `EnviaCacambaObra`, `RetirarCacambaObra`, `EnviaBasculante` e a mudança de situação resultante.
3. `ExcluiCTR`: regras e códigos (seção 7).
4. Mensagem real de senha inválida (`03`) e de usuário inexistente (`02`) com cidade válida: **não** foram provocadas
   para não arriscar bloqueio da conta de teste. Por isso, no login o SITRAC trata `01`/`02`/`03` pelo código (seção 5), e
   nas operações pelo texto.
5. Ficha de impressão em outra prefeitura (domínio e protocolo reais do link).

Roteiro de homologação sugerido: emitir **uma** CTR de teste na prefeitura de teste (ela não poderá ser removida sem
`ExcluiCTR`), enviar a caçamba, retirar, conferir as situações e registrar o resultado aqui.

## 11. Nota sobre o serviço

O `.md` fornecido alerta que o arquivo `PrefeiturasCredenciadas.xml` do **repositório do serviço** guarda usuário e
senha de banco em texto puro. Isso não faz parte do SITRAC, mas vale conferir com a equipe do RCC se esse arquivo está
versionado com esses dados.
