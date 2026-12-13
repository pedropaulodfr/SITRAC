/**
 * Avalia o link da ficha de impressão devolvido por `ConsultarCTR`.
 *
 * O link vem do RCC e vira um `<a href>` na tela: só é aceito se for http(s), sem usuário/senha embutidos,
 * de um domínio do próprio RCC. Domínios aceitos por padrão: coletasonline.com.br e coletas.online (e subdomínios);
 * outras prefeituras podem ser liberadas pela variável `RCC_FICHA_ALLOWED_HOSTS` (lista separada por vírgulas; ela SUBSTITUI
 * a lista padrão, não se soma a ela).
 *
 * Fato verificado (2026-12-12): na prefeitura de teste o link usa `http://` e aponta para
 * `treinamento.coletasonline.com.br`, domínio antigo que NÃO resolve na internet pública; o site atual é
 * `treinamento.coletas.online`, com o mesmo caminho e o mesmo `id`.
 *
 * CONTORNO (decisão do usuário): enquanto o RCC não corrigir, o sufixo `coletasonline.com.br` é trocado por
 * `coletas.online`. É uma suposição nossa, confirmada só na prefeitura de teste; o protocolo não é alterado.
 * Se o RCC passar a devolver o domínio certo, a troca simplesmente deixa de ter efeito.
 */
import type { FichaDTO } from '@shared/contracts';

export const DEFAULT_FICHA_HOSTS: readonly string[] = ['coletasonline.com.br', 'coletas.online'];

const MAX_LENGTH = 2048;
const DOMINIO_ANTIGO = 'coletasonline.com.br';
const DOMINIO_ATUAL = 'coletas.online';

const isIpLiteral = (host: string): boolean => /^\d{1,3}(\.\d{1,3}){3}$/.test(host) || host.includes(':');

export function avaliarLinkFicha(raw: string | null, allowedHosts: readonly string[] = DEFAULT_FICHA_HOSTS): FichaDTO {
  if (!raw) return { url: null, confiavel: true };
  if (raw.length > MAX_LENGTH) return { url: null, confiavel: false };

  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return { url: null, confiavel: false };
  }

  const host = url.hostname.toLowerCase();
  const permitido =
    (url.protocol === 'https:' || url.protocol === 'http:') &&
    url.username === '' &&
    url.password === '' &&
    !isIpLiteral(host) &&
    allowedHosts.some((suffix) => host === suffix || host.endsWith(`.${suffix}`));

  if (!permitido) return { url: null, confiavel: false };
  if (host === DOMINIO_ANTIGO || host.endsWith(`.${DOMINIO_ANTIGO}`)) {
    url.hostname = host.slice(0, host.length - DOMINIO_ANTIGO.length) + DOMINIO_ATUAL;
  }
  return { url: url.toString(), confiavel: true };
}
