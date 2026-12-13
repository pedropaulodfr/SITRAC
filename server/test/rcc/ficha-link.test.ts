import { describe, expect, it } from 'vitest';
import { avaliarLinkFicha } from '../../src/rcc/ficha-link';

describe('avaliarLinkFicha', () => {
  it('troca o domínio antigo pelo atual, mantendo protocolo, caminho e id', () => {
    const r = avaliarLinkFicha('http://treinamento.coletasonline.com.br/Transportador/CTR/ImprimeCTR.aspx?id=wvO3Y0ILiCP8x8pPbAa1sA==');
    expect(r.url).toBe('http://treinamento.coletas.online/Transportador/CTR/ImprimeCTR.aspx?id=wvO3Y0ILiCP8x8pPbAa1sA==');
  });

  it('não mexe em links que já usam o domínio atual', () => {
    const ok = 'https://treinamento.coletas.online/Transportador/CTR/ImprimeCTR.aspx?id=abc';
    expect(avaliarLinkFicha(ok).url).toBe(ok);
  });

  it('aceita o link real da prefeitura de teste e NÃO o reescreve (http do RCC fica http)', () => {
    const real = 'http://treinamento.coletasonline.com.br/Transportador/CTR/ImprimeCTR.aspx?id=U0lOVEVUSUNPU0lOVEVUSQ==';
    const corrigido = real.replace('coletasonline.com.br', 'coletas.online');
    expect(avaliarLinkFicha(real)).toEqual({ url: corrigido, confiavel: true });
  });

  it('aceita https e subdomínios dos domínios do RCC', () => {
    expect(avaliarLinkFicha('https://app.coletas.online/ficha?id=1').confiavel).toBe(true);
    expect(avaliarLinkFicha('https://coletas.online/x').url).not.toBeNull();
  });

  it('sem link: não há o que mostrar, mas também não é suspeito', () => {
    expect(avaliarLinkFicha(null)).toEqual({ url: null, confiavel: true });
    expect(avaliarLinkFicha('')).toEqual({ url: null, confiavel: true });
  });

  it.each([
    ['javascript:alert(1)', 'esquema perigoso'],
    ['data:text/html,<script>1</script>', 'esquema data'],
    ['ftp://coletasonline.com.br/x', 'esquema ftp'],
    ['//coletasonline.com.br/x', 'sem esquema'],
    ['http://user:pass@coletasonline.com.br/x', 'credenciais embutidas'],
    ['http://evilcoletasonline.com.br/x', 'domínio parecido'],
    ['http://coletasonline.com.br.evil.com/x', 'domínio dentro de outro'],
    ['http://127.0.0.1/x', 'IP local'],
    ['http://[::1]/x', 'IPv6'],
    ['http://exemplo.com/x', 'domínio de terceiros'],
    ['Número da CTR inválido', 'mensagem de erro, não URL'],
  ])('recusa %s (%s)', (raw) => {
    expect(avaliarLinkFicha(raw)).toEqual({ url: null, confiavel: false });
  });

  it('recusa endereço enorme', () => {
    expect(avaliarLinkFicha(`https://coletas.online/${'a'.repeat(3000)}`).confiavel).toBe(false);
  });

  it('prefeituras com domínio próprio podem ser liberadas por configuração', () => {
    expect(avaliarLinkFicha('https://ctr.cidade.gov.br/f?1', ['cidade.gov.br']).url).not.toBeNull();
    expect(avaliarLinkFicha('https://ctr.cidade.gov.br/f?1').url).toBeNull();
  });
});
