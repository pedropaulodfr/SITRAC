import { Brand } from '../components/shell';
import { TemaToggle } from '../components/tema';
import { BackLink } from '../components/ui';
import { useTitle } from '../lib/title';

/**
 * Política de Privacidade (LGPD). Página pública: não exige login.
 *
 * ATENÇÃO — RASCUNHO. Os trechos entre [colchetes] precisam ser preenchidos pelo responsável pelo SITRAC e o texto
 * deve ser revisado por advogado antes da publicação. Mantenha esta página igual ao que o sistema realmente faz:
 * se mudar prazo, operador ou dado coletado, atualize aqui e a data abaixo.
 */
const ATUALIZADO_EM = '14/12/2026';
const CANAL = 'sitracgestao@gmail.com';

export function PrivacidadePage() {
  useTitle('Política de Privacidade');
  return (
    <div className="entry">
      <div>
        <div className="entry__top">
          <Brand />
          <TemaToggle />
        </div>
      </div>
      <main className="entry__main" id="conteudo" tabIndex={-1}>
        <BackLink to="/">Voltar</BackLink>
        <article className="stack stack--lg" style={{ maxWidth: '46rem' }}>
          <header className="stack">
            <h1 className="entry__title" tabIndex={-1}>
              Política de Privacidade
            </h1>
            <p className="page-sub">Última atualização: {ATUALIZADO_EM}</p>
            <p>
              Esta política explica, em linguagem simples, como o SITRAC trata dados pessoais, conforme a Lei Geral de Proteção de Dados (Lei 13.709/2018, a LGPD).
            </p>
          </header>

          <section className="stack" aria-labelledby="p-quem">
            <h2 id="p-quem">1. Quem somos</h2>
            <p>
              O SITRAC é uma ferramenta para emitir e acompanhar CTRs e caçambas no RCC / Coletas Online, usando o mesmo usuário e senha do RCC. O SITRAC não é o RCC e não
              tem cadastro próprio de usuários.
            </p>
            <ul>
              <li>
                <strong>Responsável pelo SITRAC (controlador dos dados do próprio serviço):</strong> equipe do SITRAC, com contato em <a href={`mailto:${CANAL}`}>{CANAL}</a>.
              </li>
              <li>
                <strong>Encarregado pelo tratamento de dados (DPO):</strong> canal de privacidade do SITRAC — <a href={`mailto:${CANAL}`}>{CANAL}</a>.
              </li>
            </ul>
            <p>
              Os dados das CTRs (geradores, obras, caçambas) ficam no RCC / Coletas Online, um sistema que não é do SITRAC e é gerido por terceiros. O SITRAC apenas envia e
              consulta esses dados quando o usuário pede, sem guardá-los, e não controla como o RCC os trata.
            </p>
          </section>

          <section className="stack" aria-labelledby="p-dados">
            <h2 id="p-dados">2. Que dados tratamos e para quê</h2>
            <div className="table-wrap" style={{ overflowX: 'auto' }}>
              <table className="table">
                <thead>
                  <tr>
                    <th scope="col">Dado</th>
                    <th scope="col">Para quê</th>
                    <th scope="col">Base legal (Art. 7º)</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td>Prefeitura, usuário e senha do RCC, digitados no login</td>
                    <td>Conferir o acesso no RCC e manter sua sessão aberta</td>
                    <td>Execução de contrato (V)</td>
                  </tr>
                  <tr>
                    <td>Dados do gerador e da obra que você informa ao emitir uma CTR (CPF ou CNPJ, nome, e-mail opcional, endereço) e dados da caçamba e do veículo (placa)</td>
                    <td>Enviar ao RCC o pedido que você fez e mostrar o resultado</td>
                    <td>Execução de contrato (V)</td>
                  </tr>
                  <tr>
                    <td>Endereço das obras das CTRs da sua empresa (rua, número, bairro e cidade), para mostrar a localização no mapa da CTR, da obra ou de todas as caçambas</td>
                    <td>Exibir o mapa da obra e a tela "Caçambas no mapa"</td>
                    <td>Execução de contrato (V)</td>
                  </tr>
                  <tr>
                    <td>Nome da empresa, usuários do RCC vinculados, situação da assinatura e e-mail de contato do cliente</td>
                    <td>Liberar o acesso, avisar sobre pendências e falar com o cliente</td>
                    <td>Execução de contrato (V)</td>
                  </tr>
                  <tr>
                    <td>Registros técnicos do servidor (data, rota acessada, resultado e código do pedido)</td>
                    <td>Segurança, correção de falhas e prevenção a fraudes</td>
                    <td>Legítimo interesse (IX)</td>
                  </tr>
                  <tr>
                    <td>Identificação embaralhada das CTRs já vistas no sino de avisos (só no seu navegador, sem o número da CTR)</td>
                    <td>Avisar quando uma CTR for baixada no destino, sem repetir o aviso</td>
                    <td>Execução de contrato (V)</td>
                  </tr>
                  <tr>
                    <td>Endereço de rede (IP), apenas de forma embaralhada e na memória</td>
                    <td>Limitar tentativas de senha e abusos</td>
                    <td>Legítimo interesse (IX)</td>
                  </tr>
                  <tr>
                    <td>Acessos e alterações feitas por administradores do SITRAC (usuário e IP)</td>
                    <td>Trilha de auditoria e segurança do painel</td>
                    <td>Legítimo interesse (IX)</td>
                  </tr>
                </tbody>
              </table>
            </div>
            <p>
              Não tratamos dados pessoais sensíveis (como saúde, biometria ou opinião política) nem dados de crianças e adolescentes. O SITRAC é destinado a profissionais e empresas
              do setor de resíduos.
            </p>
          </section>

          <section className="stack" aria-labelledby="p-guarda">
            <h2 id="p-guarda">3. Onde os dados ficam e por quanto tempo</h2>
            <ul>
              <li>
                <strong>As CTRs e os dados do gerador não são guardados no SITRAC.</strong> Eles ficam no RCC. O SITRAC mostra o que o RCC devolve e mantém uma cópia temporária de até
                30 segundos para a tela não precisar consultar de novo, e de até 10 minutos para evitar que um envio seja feito em duplicidade.
              </li>
              <li>
                <strong>Sua senha do RCC</strong> fica só na memória do servidor, cifrada, enquanto a sessão estiver aberta. Ela nunca vai para o navegador, para registros ou
                para disco. A sessão termina após 30 minutos sem uso, 8 horas no total ou quando você sai. Se o servidor reiniciar, todas as sessões terminam.
              </li>
              <li>
                <strong>No seu navegador</strong> guardamos o necessário para o funcionamento: um cookie de sessão (essencial, que não é lido por scripts), a sua escolha de tema
                claro/escuro e a última prefeitura usada. Se você usar "Usar os dados do último gerador", os dados do último gerador (documento, nome, e-mail e endereço) ficam
                guardados <strong>somente neste navegador</strong>, por até 30 dias, e são apagados quando você sai do SITRAC. Em computador compartilhado, sempre use "Sair".
              </li>
              <li>
                <strong>Sino de avisos:</strong> para avisar quando uma CTR é baixada no destino, o navegador guarda, <strong>somente neste navegador</strong>, uma identificação
                embaralhada (não é o número da CTR) de cada CTR já vista, para não repetir o aviso. O número que aparece no sino vem do RCC naquele momento e não é gravado. Nada disso vai para o
                servidor do SITRAC. Fica guardado por até 90 dias sem uso. Em computador compartilhado, limpe os dados do navegador. Quem tiver acesso ao navegador com muito esforço poderia
                refazer essas identificações testando números, por isso dizemos "sem número legível", e não "anônimo".
              </li>
              <li>
                <strong>Localização no mapa:</strong> para cada endereço de obra, guardamos no banco do SITRAC apenas as coordenadas e uma chave embaralhada do endereço, sem o texto do endereço, o número da CTR, nome ou documento. Esse cache serve para não consultar o mesmo endereço mais de uma vez e não tem prazo de validade. Na tela "Caçambas no mapa", as coordenadas já descobertas também ficam, só por um tempo, na memória do servidor (sem o texto do endereço) e somem quando ele reinicia.
              </li>
              <li>
                <strong>Dados de clientes</strong> (empresa, usuários vinculados, situação da assinatura e e-mail de contato): enquanto durar o contrato e depois dele
                apenas pelo tempo necessário para cumprir obrigações legais e defender direitos.
              </li>
              <li>
                <strong>Registros técnicos e trilha de auditoria:</strong> os registros técnicos do servidor ficam por até 30 dias e o histórico de ações do painel de administração por até 180 dias; depois, são apagados. Nesse histórico o endereço de rede (IP) é guardado de forma parcial, sem os últimos números.
              </li>
            </ul>
          </section>

          <section className="stack" aria-labelledby="p-cookies">
            <h2 id="p-cookies">4. Cookies e rastreamento</h2>
            <p>
              O SITRAC usa apenas o cookie de sessão, que é <strong>estritamente necessário</strong> para você permanecer conectado. Não usamos cookies nem ferramentas de
              publicidade, análise de audiência, gravação de tela ou rastreamento, e a página não carrega scripts nem fontes de sites de terceiros. Por isso não pedimos
              consentimento de cookies. Se isso mudar, pediremos sua autorização antes.
            </p>
          </section>

          <section className="stack" aria-labelledby="p-compart">
            <h2 id="p-compart">5. Com quem compartilhamos</h2>
            <ul>
              <li>
                <strong>RCC / Coletas Online:</strong> recebe seu usuário, sua senha e os dados das operações que você faz, porque o SITRAC existe para falar com ele. O
                tratamento ali segue as regras e a política do próprio RCC.
              </li>
              <li>
                <strong>Cloudflare:</strong> serviço de conexão segura e proteção do acesso ao SITRAC. Todo o tráfego passa por ele de forma cifrada entre você e a Cloudflare. Veja o item 6.
              </li>
              <li>
                <strong>Neon (banco de CEPs) e ViaCEP:</strong> consultamos e guardamos apenas endereços públicos por CEP. Nenhum dado seu é enviado a eles. O banco de CEPs fica no Brasil (São Paulo).
              </li>
              <li>
                <strong>OpenStreetMap (mapas):</strong> o servidor do SITRAC envia o endereço da obra (sem o número da CTR e sem qualquer dado seu) ao Nominatim, o buscador do OpenStreetMap, para descobrir o ponto no mapa. Ao abrir a tela "Caçambas no mapa", isso vale para as obras mostradas (até 300 por vez), enviadas uma a uma, em segundo plano e no ritmo máximo de um endereço por segundo, e cada endereço é enviado só uma vez, porque depois o resultado fica guardado. Já as imagens do mapa são baixadas pelo seu navegador diretamente do servidor de mapas do OpenStreetMap, que por isso recebe o seu endereço de rede (IP) e a região que você está vendo. O OpenStreetMap é mantido por uma fundação do Reino Unido e tem a própria política de privacidade. Veja o item 6.
              </li>
            </ul>
            <p>Não vendemos nem cedemos dados pessoais para publicidade. Também podemos compartilhar dados quando houver obrigação legal ou ordem de autoridade competente.</p>
          </section>

          <section className="stack" aria-labelledby="p-inter">
            <h2 id="p-inter">6. Transferência internacional</h2>
            <p>
              O acesso ao SITRAC passa pela Cloudflare, empresa dos Estados Unidos com rede em vários países. Isso significa que os dados enviados ao SITRAC (como o
              login e os dados das CTRs) trafegam por essa rede e podem ser tratados fora do Brasil. A Cloudflare publica um contrato de proteção de dados para seus clientes, mas
              ele não cita a LGPD, e ainda estamos definindo o mecanismo de transferência internacional previsto no Art. 33 da LGPD. Para saber mais ou se opor,
              escreva para o canal de privacidade indicado no item 1.
            </p>
            <p>
              Ao abrir qualquer mapa (de uma CTR, de uma obra ou das caçambas), o seu navegador também se conecta aos servidores de mapas do OpenStreetMap, que ficam fora do Brasil. Nessa conexão eles recebem o
              seu endereço de rede (IP) e a região do mapa exibida, mas não recebem o número da CTR nem dados de gerador ou de obra.
            </p>
          </section>

          <section className="stack" aria-labelledby="p-seg">
            <h2 id="p-seg">7. Como protegemos os dados</h2>
            <ul>
              <li>Conexão cifrada (HTTPS) e cookies protegidos (somente por HTTPS, sem acesso por scripts e sem envio entre sites).</li>
              <li>Senhas do RCC cifradas na memória e nunca registradas; registros técnicos sem senhas, cookies, corpo de pedidos nem endereço completo da página.</li>
              <li>Cada empresa só enxerga os seus próprios dados; pedidos que alteram dados exigem conferência extra contra falsificação.</li>
              <li>Painel de administração com senha, segundo fator, limite de tentativas e registro das ações.</li>
            </ul>
            <p>
              Se ocorrer um incidente de segurança que possa causar risco ou dano relevante, avisaremos a Autoridade Nacional de Proteção de Dados (ANPD) e as pessoas afetadas, nos
              prazos da regulamentação vigente.
            </p>
          </section>

          <section className="stack" aria-labelledby="p-direitos">
            <h2 id="p-direitos">8. Seus direitos</h2>
            <p>Você pode pedir, a qualquer momento e sem custo:</p>
            <ul>
              <li>confirmação de que tratamos seus dados e acesso a eles;</li>
              <li>correção de dados incompletos, inexatos ou desatualizados;</li>
              <li>anonimização, bloqueio ou eliminação de dados desnecessários, excessivos ou tratados em desacordo com a LGPD;</li>
              <li>portabilidade, nos termos da regulamentação da ANPD;</li>
              <li>informação sobre com quem compartilhamos seus dados;</li>
              <li>informação sobre a possibilidade de não consentir e suas consequências, e revogação do consentimento, quando essa for a base legal;</li>
              <li>revisão por uma pessoa de decisões tomadas apenas de forma automatizada (o SITRAC não toma decisões desse tipo sobre pessoas).</li>
            </ul>
            <p>
              Para exercer seus direitos, escreva para <a href={`mailto:${CANAL}`}>{CANAL}</a>. Confirmamos o recebimento e damos a resposta completa em até <strong>15 dias</strong>.
              Para sua segurança, podemos pedir informações para confirmar quem você é.
            </p>
            <p>
              Os dados de CTR ficam no RCC, que é gerido por terceiros, e não no SITRAC. Nós não os guardamos nem controlamos o que o RCC faz com eles; para esses dados, será
              preciso procurar os responsáveis pelo RCC, e podemos orientar como fazer isso. Se você acha que seus
              direitos não foram atendidos, pode reclamar à ANPD (<a href="https://www.gov.br/anpd" target="_blank" rel="noreferrer noopener">gov.br/anpd</a>).
            </p>
          </section>

          <section className="stack" aria-labelledby="p-mud">
            <h2 id="p-mud">9. Mudanças nesta política</h2>
            <p>Quando houver mudança relevante, atualizaremos a data no topo e avisaremos no SITRAC.</p>
          </section>
        </article>
      </main>
      <footer className="entry__foot">SITRAC — Sua operação sob controle.</footer>
    </div>
  );
}
