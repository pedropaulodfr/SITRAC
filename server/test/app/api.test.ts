import type { CtrListaResposta, ErroResposta, OperacaoResposta, ReferenciasDTO, ResumoSituacaoResposta, SessaoDTO } from '@shared/contracts';
import { afterEach, describe, expect, it } from 'vitest';
import { CONTA_A, CONTA_B, makeHarness, ORIGIN, type Harness } from '../helpers/app-harness';

let h: Harness;
afterEach(async () => {
  await h?.close();
});

const json = <T>(res: { json(): unknown }): T => res.json() as T;

/** Um RCC que "mudou de redação": troca um texto nas respostas, sem mudar os códigos. */
const reescrevendo =
  (de: string, para: string) =>
  (base: typeof fetch): typeof fetch =>
    (async (input, init) => {
      const res = await base(input, init);
      return new Response((await res.text()).split(de).join(para), { status: res.status, headers: res.headers });
    }) as typeof fetch;

const emissao = {
  modo: 'simples',
  tipoVeiculo: 66,
  classificacao: 1,
  residuos: [{ classe: 1, volume: 4 }],
  ggTipo: 1,
  gerador: {
    documento: '529.982.247-25',
    nome: 'Gerador de Teste',
    email: 'gerador@example.com',
    endereco: { cep: '01001-000', rua: 'Rua A', numero: '10', complemento: '', bairro: 'Centro', cidade: 'Cidade Modelo' },
  },
  obra: { cep: '01002-000', rua: 'Rua B', numero: '20', complemento: '', bairro: 'Centro', cidade: 'Cidade Modelo' },
};

describe('ambiente e prefeituras (sem login)', () => {
  it('diz que o RCC é simulado quando o endereço não é o oficial', async () => {
    h = await makeHarness();
    const res = await h.app.inject({ method: 'GET', url: '/api/saude' });
    expect(res.statusCode).toBe(200);
    expect(json<{ ambiente: { tipo: string } }>(res).ambiente.tipo).toBe('simulado');
  });

  it('lista as prefeituras vindas do RCC, ordenadas por nome, com o código', async () => {
    h = await makeHarness();
    const res = await h.app.inject({ method: 'GET', url: '/api/prefeituras' });
    const corpo = json<{ itens: Array<{ codigo: string; nome: string }>; desatualizada: boolean }>(res);
    expect(corpo.itens.map((i) => i.codigo)).toEqual(['97', '01', '02'].sort((a, b) => corpo.itens.findIndex((i) => i.codigo === a) - corpo.itens.findIndex((i) => i.codigo === b)));
    expect(corpo.itens.map((i) => i.nome)).toEqual([...corpo.itens.map((i) => i.nome)].sort((a, b) => a.localeCompare(b, 'pt-BR')));
    expect(corpo.desatualizada).toBe(false);
  });

  it('se o RCC cair depois de ter respondido, entrega a cópia anterior marcada como desatualizada', async () => {
    h = await makeHarness();
    await h.app.inject({ method: 'GET', url: '/api/prefeituras' });
    h.clock.now += 16 * 60_000; // passou o TTL de 15 min
    h.mock.inject({ method: 'ListaPrefeituras', mode: 'indisponivel', times: 3 });
    const res = await h.app.inject({ method: 'GET', url: '/api/prefeituras' });
    expect(res.statusCode).toBe(200);
    expect(json<{ desatualizada: boolean }>(res).desatualizada).toBe(true);
  });

  it('sem nenhuma cópia e com o RCC fora, mostra erro claro (não inventa lista)', async () => {
    h = await makeHarness();
    h.mock.inject({ method: 'ListaPrefeituras', mode: 'indisponivel', times: 3 });
    const res = await h.app.inject({ method: 'GET', url: '/api/prefeituras' });
    expect(res.statusCode).toBe(503);
    expect(json<ErroResposta>(res).erro.tipo).toBe('indisponivel');
  });
});

describe('login e sessão', () => {
  it('entra, define cookie HttpOnly + SameSite=Strict e devolve o token CSRF — sem a senha em lugar nenhum', async () => {
    h = await makeHarness();
    const res = await h.app.inject({ method: 'POST', url: '/api/sessao/entrar', headers: { origin: ORIGIN, 'content-type': 'application/json' }, payload: JSON.stringify(CONTA_A) });
    expect(res.statusCode).toBe(200);
    const cookie = res.cookies.find((c) => c.name === 'sitrac.sid');
    expect(cookie).toMatchObject({ httpOnly: true, sameSite: 'Strict', path: '/' });
    const corpo = json<SessaoDTO>(res);
    expect(corpo).toMatchObject({ autenticado: true, usuario: 'transportadora', prefeitura: { codigo: '01' }, recursos: { excluiCtr: false } });
    expect(corpo.csrfToken).toBeTruthy();
    expect(res.body).not.toContain(CONTA_A.password);
    expect(JSON.stringify(res.headers)).not.toContain(CONTA_A.password);
  });

  it('senha errada: 401 genérico, sem dizer se foi o usuário ou a senha, sem código/texto do RCC', async () => {
    h = await makeHarness();
    const errada = await h.app.inject({ method: 'POST', url: '/api/sessao/entrar', headers: { origin: ORIGIN, 'content-type': 'application/json' }, payload: JSON.stringify({ ...CONTA_A, password: 'errada' }) });
    const inexistente = await h.app.inject({ method: 'POST', url: '/api/sessao/entrar', headers: { origin: ORIGIN, 'content-type': 'application/json' }, payload: JSON.stringify({ ...CONTA_A, username: 'ninguem' }) });
    for (const res of [errada, inexistente]) {
      expect(res.statusCode).toBe(401);
      const erro = json<ErroResposta>(res).erro;
      expect(erro).toMatchObject({ tipo: 'credenciais', titulo: 'Usuário ou senha não conferem' });
      expect(erro.rcc).toBeUndefined();
    }
    expect(errada.json()).toEqual(inexistente.json());
    expect(errada.cookies).toHaveLength(0);
  });

  it('depois de 5 falhas seguidas pausa a conta e NÃO chama mais o RCC', async () => {
    h = await makeHarness();
    const tentar = () => h.app.inject({ method: 'POST', url: '/api/sessao/entrar', headers: { origin: ORIGIN, 'content-type': 'application/json' }, payload: JSON.stringify({ ...CONTA_A, password: 'errada' }) });
    for (let i = 0; i < 5; i++) expect((await tentar()).statusCode).toBe(401);
    const chamadasAntes = h.mock.calls.length;
    const bloqueada = await tentar();
    expect(bloqueada.statusCode).toBe(429);
    expect(json<ErroResposta>(bloqueada).erro).toMatchObject({ tipo: 'limite' });
    expect(Number(bloqueada.headers['retry-after'])).toBeGreaterThan(0);
    expect(h.mock.calls.length).toBe(chamadasAntes);
    // mesmo com a senha certa, enquanto estiver pausada
    const certa = await h.app.inject({ method: 'POST', url: '/api/sessao/entrar', headers: { origin: ORIGIN, 'content-type': 'application/json' }, payload: JSON.stringify(CONTA_A) });
    expect(certa.statusCode).toBe(429);
    // passado o tempo, volta
    h.clock.now += 16 * 60_000;
    const depois = await h.app.inject({ method: 'POST', url: '/api/sessao/entrar', headers: { origin: ORIGIN, 'content-type': 'application/json' }, payload: JSON.stringify(CONTA_A) });
    expect(depois.statusCode).toBe(200);
  });

  it('se o RCC mudar o texto do erro de senha, o código 03 ainda vale como credencial: 401 genérico, sem vazar o código, e conta para o limite', async () => {
    h = await makeHarness({}, reescrevendo('Senha informada é inválida', 'Credencial recusada (redação nova do RCC)'));
    const tentar = () => h.app.inject({ method: 'POST', url: '/api/sessao/entrar', headers: { origin: ORIGIN, 'content-type': 'application/json' }, payload: JSON.stringify({ ...CONTA_A, password: 'errada' }) });
    const primeira = await tentar();
    expect(primeira.statusCode).toBe(401);
    const erro = json<ErroResposta>(primeira).erro;
    expect(erro).toMatchObject({ tipo: 'credenciais', titulo: 'Usuário ou senha não conferem' });
    expect(erro.rcc).toBeUndefined();
    expect(primeira.body).not.toContain('Credencial recusada');
    for (let i = 0; i < 4; i++) expect((await tentar()).statusCode).toBe(401);
    expect((await tentar()).statusCode).toBe(429); // 5 falhas contadas: o texto mudou, mas o limite continua valendo
  });

  it('RCC fora do ar no login: erro de indisponibilidade, e isso não conta como senha errada', async () => {
    h = await makeHarness();
    h.mock.inject({ method: 'ListaClassificacao', mode: 'indisponivel', times: 6 });
    for (let i = 0; i < 6; i++) {
      const res = await h.app.inject({ method: 'POST', url: '/api/sessao/entrar', headers: { origin: ORIGIN, 'content-type': 'application/json' }, payload: JSON.stringify(CONTA_A) });
      expect(res.statusCode).toBe(503);
    }
    const ok = await h.login();
    expect(ok.cookie).toBeTruthy();
  });

  it('prefeitura 97 (banco fora): 503, não é "senha errada"', async () => {
    h = await makeHarness();
    const res = await h.app.inject({ method: 'POST', url: '/api/sessao/entrar', headers: { origin: ORIGIN, 'content-type': 'application/json' }, payload: JSON.stringify({ cityCode: '97', username: 'x', password: 'y' }) });
    expect(res.statusCode).toBe(503);
    expect(json<ErroResposta>(res).erro.tipo).toBe('indisponivel');
  });

  it('valida o corpo: campos vazios viram erros por campo, sem chamar o RCC', async () => {
    h = await makeHarness();
    const res = await h.app.inject({ method: 'POST', url: '/api/sessao/entrar', headers: { origin: ORIGIN, 'content-type': 'application/json' }, payload: JSON.stringify({ cityCode: '', username: '', password: '' }) });
    expect(res.statusCode).toBe(422);
    expect(json<ErroResposta>(res).erro.campos).toMatchObject({ cityCode: expect.any(String), username: expect.any(String), password: expect.any(String) });
    expect(h.mock.calls).toHaveLength(0);
  });

  it('recusa login sem Origin, de origem estranha, cross-site ou sem ser JSON', async () => {
    h = await makeHarness();
    const base = { method: 'POST' as const, url: '/api/sessao/entrar', payload: JSON.stringify(CONTA_A) };
    expect((await h.app.inject({ ...base, headers: { 'content-type': 'application/json' } })).statusCode).toBe(403);
    expect((await h.app.inject({ ...base, headers: { origin: 'https://site-malicioso.example', 'content-type': 'application/json' } })).statusCode).toBe(403);
    expect((await h.app.inject({ ...base, headers: { origin: ORIGIN, 'sec-fetch-site': 'cross-site', 'content-type': 'application/json' } })).statusCode).toBe(403);
    expect((await h.app.inject({ ...base, headers: { origin: ORIGIN, 'content-type': 'text/plain' } })).statusCode).toBe(415);
    expect(h.mock.calls).toHaveLength(0);
  });

  it('GET /api/sessao: anônimo → autenticado:false; com cookie → dados da sessão', async () => {
    h = await makeHarness();
    expect(json<SessaoDTO>(await h.app.inject({ method: 'GET', url: '/api/sessao' }))).toEqual({ autenticado: false });
    const s = await h.login();
    const corpo = json<SessaoDTO>(await s.get('/api/sessao'));
    expect(corpo).toMatchObject({ autenticado: true, usuario: 'transportadora', inatividadeMinutos: 30 });
  });

  it('rotas protegidas exigem sessão; cookie inventado não vale', async () => {
    h = await makeHarness();
    const anon = await h.app.inject({ method: 'GET', url: '/api/ctrs?situacao=00' });
    expect(anon.statusCode).toBe(401);
    expect(json<ErroResposta>(anon).erro.tipo).toBe('sessao');
    const falso = await h.app.inject({ method: 'GET', url: '/api/ctrs?situacao=00', cookies: { 'sitrac.sid': 'x'.repeat(43) } });
    expect(falso.statusCode).toBe(401);
  });

  it('a sessão expira por inatividade e por tempo total', async () => {
    h = await makeHarness();
    const s = await h.login();
    h.clock.now += 29 * 60_000;
    expect((await s.get('/api/sessao')).json()).toMatchObject({ autenticado: true }); // renova a inatividade
    h.clock.now += 31 * 60_000;
    expect((await s.get('/api/sessao')).json()).toEqual({ autenticado: false });

    const longa = await h.login();
    for (let i = 0; i < 17; i++) {
      h.clock.now += 29 * 60_000; // ativa o tempo todo
      await longa.get('/api/sessao');
    }
    // ~8 h e 13 min depois do login, mesmo com atividade, a sessão tem de ter terminado
    expect((await longa.get('/api/sessao')).json()).toEqual({ autenticado: false });
  });

  it('logout exige CSRF, encerra a sessão no servidor e limpa o cookie', async () => {
    h = await makeHarness();
    const s = await h.login();
    expect((await s.post('/api/sessao/sair', {}, { csrf: null })).statusCode).toBe(403);
    expect((await s.get('/api/sessao')).json()).toMatchObject({ autenticado: true });
    const saida = await s.post('/api/sessao/sair', {});
    expect(saida.statusCode).toBe(200);
    expect(saida.cookies.find((c) => c.name === 'sitrac.sid')?.value).toBe('');
    expect((await s.get('/api/sessao')).json()).toEqual({ autenticado: false });
  });

  it('novo login troca o id da sessão (sem fixação) e encerra a anterior', async () => {
    h = await makeHarness();
    const primeira = await h.login();
    const res = await h.app.inject({ method: 'POST', url: '/api/sessao/entrar', cookies: { 'sitrac.sid': primeira.cookie }, headers: { origin: ORIGIN, 'content-type': 'application/json' }, payload: JSON.stringify(CONTA_A) });
    const nova = res.cookies.find((c) => c.name === 'sitrac.sid')?.value;
    expect(nova).toBeTruthy();
    expect(nova).not.toBe(primeira.cookie);
    expect((await primeira.get('/api/sessao')).json()).toEqual({ autenticado: false });
  });

  it('a senha fica cifrada na memória (nunca em texto) e só abre com a sessão certa', async () => {
    h = await makeHarness();
    const s = await h.login();
    const registro = h.context.sessions.touch(s.cookie);
    expect(registro?.sealedPassword).toBeTruthy();
    expect(registro?.sealedPassword).not.toContain(CONTA_A.password);
    expect(JSON.stringify(registro)).not.toContain(CONTA_A.password);
    // copiar o texto cifrado para outra sessão não funciona (AAD = id da sessão)
    const outra = await h.login(CONTA_B);
    const registroB = h.context.sessions.touch(outra.cookie);
    expect(() => h.context.sessions.password({ ...registroB!, sealedPassword: registro!.sealedPassword })).toThrow();
  });
});

describe('proteção CSRF nas operações que alteram dados', () => {
  it('recusa POST sem token, com token errado, sem Origin e de outra origem', async () => {
    h = await makeHarness();
    const s = await h.login();
    const corpo = { numeroCtr: 'TS-00001001', dataEnvio: '01/12/2026', placa: 'ABC-1234', identificacaoCacamba: '123' };
    expect((await s.post('/api/ctrs/enviar-cacamba', corpo, { csrf: null })).statusCode).toBe(403);
    expect((await s.post('/api/ctrs/enviar-cacamba', corpo, { csrf: 'token-errado' })).statusCode).toBe(403);
    const semOrigem = await h.app.inject({ method: 'POST', url: '/api/ctrs/enviar-cacamba', cookies: { 'sitrac.sid': s.cookie }, headers: { 'x-csrf-token': s.csrf, 'content-type': 'application/json' }, payload: JSON.stringify(corpo) });
    expect(semOrigem.statusCode).toBe(403);
    const estranha = await h.app.inject({ method: 'POST', url: '/api/ctrs/enviar-cacamba', cookies: { 'sitrac.sid': s.cookie }, headers: { origin: 'https://x.example', 'x-csrf-token': s.csrf, 'content-type': 'application/json' }, payload: JSON.stringify(corpo) });
    expect(estranha.statusCode).toBe(403);
    expect(h.mock.calls.filter((c) => c.method.startsWith('Envia'))).toHaveLength(0);
  });

  it('o token de uma sessão não vale em outra', async () => {
    h = await makeHarness();
    const a = await h.login(CONTA_A);
    const b = await h.login(CONTA_B);
    const res = await a.post('/api/ctrs/enviar-cacamba', { numeroCtr: 'TS-00001001', dataEnvio: '01/12/2026', placa: 'ABC-1234', identificacaoCacamba: '1' }, { csrf: b.csrf });
    expect(res.statusCode).toBe(403);
  });
});

describe('consultas', () => {
  it('referências: as quatro listas do RCC', async () => {
    h = await makeHarness();
    const s = await h.login();
    const refs = json<ReferenciasDTO>(await s.get('/api/referencias'));
    expect(refs.classes.length).toBeGreaterThan(5);
    expect(refs.classes[0]).toMatchObject({ codigo: '1', unidade: 'm³' });
    expect(refs.tiposVeiculo.length).toBeGreaterThan(5);
    expect(refs.classificacoes).toHaveLength(1);
    expect(refs.destinacoes.length).toBeGreaterThan(3);
    expect(refs.desatualizada).toBe(false);
  });

  it('lista por situação: paginada, ordenada, com o nome da classe e a hora da consulta', async () => {
    h = await makeHarness();
    const s = await h.login();
    const lista = json<CtrListaResposta>(await s.get('/api/ctrs?situacao=01&porPagina=5'));
    expect(lista.filtro).toEqual({ situacao: '01', busca: null });
    expect(lista.total).toBe(5);
    expect(lista.itens).toHaveLength(5);
    expect(lista.itens[0]?.status).toBe('01');
    expect(lista.itens[0]?.residuos[0]).toMatchObject({ classeDescricao: expect.stringContaining('Classe A') });
    expect(new Date(lista.obtidoEm).getTime()).toBe(h.clock.now);
    const numeros = lista.itens.map((i) => i.numero);
    expect(numeros).toEqual([...numeros].sort().reverse());
    // não vaza o hash interno do RCC
    expect(JSON.stringify(lista)).not.toContain('ID_Hash');
  });

  it('todas as situações juntas, com busca por texto e por número', async () => {
    h = await makeHarness();
    const s = await h.login();
    const todas = json<CtrListaResposta>(await s.get('/api/ctrs?porPagina=100'));
    expect(todas.filtro.situacao).toBeNull();
    expect(todas.total).toBe(4 + 5 + 5 + 2 + 1 + 1);
    const um = todas.itens[0]!;
    const achada = json<CtrListaResposta>(await s.get(`/api/ctrs?busca=${encodeURIComponent(um.numero.toLowerCase())}`));
    expect(achada.itens.map((i) => i.numero)).toContain(um.numero);
    const vazia = json<CtrListaResposta>(await s.get('/api/ctrs?busca=zzzzzz'));
    expect(vazia).toMatchObject({ total: 0, itens: [], paginas: 1 });
  });

  it('valida a situação e a paginação', async () => {
    h = await makeHarness();
    const s = await h.login();
    expect((await s.get('/api/ctrs?situacao=09')).statusCode).toBe(422);
    expect((await s.get('/api/ctrs?pagina=0')).statusCode).toBe(422);
    expect((await s.get('/api/ctrs/resumo/09')).statusCode).toBe(422);
  });

  it('resumo de uma situação: contagem real e quebra pelo texto do RCC', async () => {
    h = await makeHarness();
    const s = await h.login();
    const resumo = json<ResumoSituacaoResposta>(await s.get('/api/ctrs/resumo/01'));
    expect(resumo.situacao).toBe('01');
    expect(resumo.quantidade).toBe(5);
    expect(resumo.porTextoRcc.reduce((n, t) => n + t.quantidade, 0)).toBe(5);
    expect(resumo.porClasse[0]).toMatchObject({ descricao: expect.any(String), unidade: 'm³' });
    expect((json<ResumoSituacaoResposta>(await s.get('/api/ctrs/resumo/05'))).quantidade).toBe(0);
  });

  it('detalhe por número: CTR + ficha; a ficha só vira link quando o domínio é permitido', async () => {
    h = await makeHarness();
    const s = await h.login();
    const lista = json<CtrListaResposta>(await s.get('/api/ctrs?situacao=02'));
    const numero = lista.itens[0]!.numero;
    const corpo = json<{ ctr: { numero: string; status: string | null }; ficha: { url: string | null; confiavel: boolean } }>(await s.get(`/api/ctrs/${numero}`));
    expect(corpo.ctr.numero).toBe(numero);
    // o mock devolve um link em localhost: fora da lista de domínios do RCC, então NÃO é exposto como link
    expect(corpo.ficha).toEqual({ url: null, confiavel: false });
    await h.close();

    h = await makeHarness({ RCC_FICHA_ALLOWED_HOSTS: 'localhost' });
    const s2 = await h.login();
    const ok = json<{ ficha: { url: string | null; confiavel: boolean } }>(await s2.get(`/api/ctrs/${numero}`));
    expect(ok.ficha.confiavel).toBe(true);
    expect(ok.ficha.url).toContain('/ficha?id=');
  });

  it('detalhe de CTR inexistente: 404 com mensagem clara', async () => {
    h = await makeHarness();
    const s = await h.login();
    const res = await s.get('/api/ctrs/ZZ-00000000');
    expect(res.statusCode).toBe(404);
    expect(json<ErroResposta>(res).erro).toMatchObject({ tipo: 'negocio', titulo: 'CTR não encontrada' });
    expect((await s.get('/api/ctrs/n%C3%BAmero%20inv%C3%A1lido!')).statusCode).toBe(422);
  });

  it('obras: CTRs em obra e fiscalizações, da entrega mais antiga para a mais nova', async () => {
    h = await makeHarness();
    const s = await h.login();
    const obras = json<{ itens: Array<{ tipo: string; entregueEm: string | null }> }>(await s.get('/api/obras'));
    expect(obras.itens.filter((i) => i.tipo === 'ctr')).toHaveLength(5);
    expect(obras.itens.filter((i) => i.tipo === 'fiscalizacao')).toHaveLength(2);
    const datas = obras.itens.map((i) => i.entregueEm ?? '');
    expect(datas).toEqual([...datas].sort());
  });
});

describe('isolamento entre transportadores e cache', () => {
  it('cada transportador vê só as suas CTRs, mesmo alternando as consultas (o cache não mistura)', async () => {
    h = await makeHarness();
    const a = await h.login(CONTA_A);
    const b = await h.login(CONTA_B);
    const antes = json<CtrListaResposta>(await a.get('/api/ctrs?porPagina=100'));
    const deB = json<CtrListaResposta>(await b.get('/api/ctrs?porPagina=100'));
    const depois = json<CtrListaResposta>(await a.get('/api/ctrs?porPagina=100'));
    expect(deB.total).toBeLessThan(antes.total);
    expect(deB.itens.every((i) => i.numero.startsWith('OT-'))).toBe(true);
    expect(antes.itens.every((i) => i.numero.startsWith('TS-'))).toBe(true);
    expect(depois.total).toBe(antes.total);
    // B não consegue abrir uma CTR de A pelo número
    const alheia = antes.itens[0]!.numero;
    expect((await b.get(`/api/ctrs/${alheia}`)).statusCode).toBe(404);
  });

  it('o cache operacional dura 30 s e uma escrita o descarta', async () => {
    h = await makeHarness();
    const s = await h.login();
    await s.get('/api/ctrs?situacao=00');
    await s.get('/api/ctrs?situacao=00');
    expect(h.mock.calls.filter((c) => c.method === 'ConsultaCTRs')).toHaveLength(1);
    h.clock.now += 31_000;
    await s.get('/api/ctrs?situacao=00');
    expect(h.mock.calls.filter((c) => c.method === 'ConsultaCTRs')).toHaveLength(2);
  });

  it('uma escrita descarta o cache operacional: as CTRs e as obras do transportador são lidas de novo no RCC', async () => {
    h = await makeHarness();
    const s = await h.login();
    const contar = (metodo: string) => h.mock.calls.filter((c) => c.method === metodo).length;

    await s.get('/api/obras');
    await s.get('/api/obras');
    await s.get('/api/ctrs?situacao=00');
    await s.get('/api/ctrs?situacao=00');
    expect(contar('ListaMTRs')).toBe(1); // a segunda leitura veio do cache
    const consultasAntes = contar('ConsultaCTRs');

    expect((await s.post('/api/ctrs', emissao)).statusCode).toBe(200);
    const consultasDaEscrita = contar('ConsultaCTRs');
    expect(consultasDaEscrita).toBeGreaterThan(consultasAntes); // a própria escrita reconsulta a CTR emitida

    await s.get('/api/obras');
    expect(contar('ListaMTRs')).toBe(2); // as obras NÃO ficam velhas depois da escrita
    await s.get('/api/ctrs?situacao=00');
    expect(contar('ConsultaCTRs')).toBe(consultasDaEscrita + 1);
  });

  it('dado operacional NUNCA é entregue velho: com o RCC fora, o erro aparece', async () => {
    h = await makeHarness();
    const s = await h.login();
    expect((await s.get('/api/ctrs?situacao=00')).statusCode).toBe(200);
    h.clock.now += 31_000;
    h.mock.inject({ method: 'ConsultaCTRs', mode: 'indisponivel', times: 5 });
    const res = await s.get('/api/ctrs?situacao=00');
    expect(res.statusCode).toBe(503);
    expect(json<ErroResposta>(res).erro.tipo).toBe('indisponivel');
  });

  it('"todas" falha inteira se UMA situação falhar (nunca entrega lista incompleta como completa)', async () => {
    h = await makeHarness();
    const s = await h.login();
    h.mock.inject({ method: 'ConsultaCTRs', mode: 'indisponivel', times: 1 });
    const res = await s.get('/api/ctrs');
    expect(res.statusCode).toBe(503);
  });

  it('as listas de referência podem vir desatualizadas quando o RCC cai, e vêm marcadas', async () => {
    h = await makeHarness();
    const s = await h.login();
    await s.get('/api/referencias');
    h.clock.now += 16 * 60_000;
    h.mock.inject({ method: 'ListaTipoVeiculos', mode: 'indisponivel', times: 5 });
    const res = json<ReferenciasDTO>(await s.get('/api/referencias'));
    expect(res.desatualizada).toBe(true);
    expect(res.tiposVeiculo.length).toBeGreaterThan(0);
  });
});

describe('operações de escrita', () => {
  it('emite uma CTR: valida, escreve, reconsulta o RCC e a lista passa a mostrar a CTR nova', async () => {
    h = await makeHarness();
    const s = await h.login();
    const antes = json<CtrListaResposta>(await s.get('/api/ctrs?situacao=00')).total;
    const res = await s.post('/api/ctrs', emissao, { key: 'chave-emissao-0001' });
    expect(res.statusCode).toBe(200);
    const corpo = json<OperacaoResposta>(res);
    expect(corpo).toMatchObject({ ok: true, codigo: '00', numeroCtr: expect.stringMatching(/^TS-\d{8}$/), verificacao: { confirmada: true } });
    expect(corpo.verificacao?.detalhe).toContain('Pendente');
    expect(json<CtrListaResposta>(await s.get('/api/ctrs?situacao=00')).total).toBe(antes + 1);
  });

  // Os cinco modelos de emissão passam pela cadeia inteira (validação → montagem SOAP, com listas para vários resíduos → RCC simulado
  // → reconsulta). O que se prova aqui é que cada modelo chama o MÉTODO CERTO do RCC e que o RCC simulado aceita a forma como as listas
  // foram escritas; o sucesso destas emissões no serviço OFICIAL nunca foi verificado (docs/rcc/integracao.md, seção 10).
  it.each([
    { modo: 'multiplos', metodo: 'SolicitaCTR_MultiplosResiduos', extra: { residuos: [{ classe: 1, volume: 1.5 }, { classe: 2, volume: 2 }] } },
    { modo: 'pgrcc', metodo: 'SolicitaCTR_PGRCC', extra: { numeroPgrcc: 4821, residuos: [{ classe: 1, volume: 1.5 }, { classe: 2, volume: 2 }] } },
    { modo: 'local', metodo: 'SolicitaCTR_Local', extra: { localEstacionamento: 'Via Pública' } },
    {
      modo: 'local',
      metodo: 'SolicitaCTR_LocalMultiplosResiduos',
      extra: { localEstacionamento: 'Canteiro de Obra', residuos: [{ classe: 1, volume: 1 }, { classe: 2, volume: 2.5 }] },
    },
  ])('emissão "$modo" chama $metodo (e só ele) e o RCC confirma, com a CTR conferida depois', async ({ modo, metodo, extra }) => {
    h = await makeHarness();
    const s = await h.login();
    const res = await s.post('/api/ctrs', { ...emissao, modo, ...extra }, { key: `chave-${metodo.toLowerCase()}-01` });
    expect(res.statusCode).toBe(200);
    expect(json<OperacaoResposta>(res)).toMatchObject({ ok: true, codigo: '00', numeroCtr: expect.stringMatching(/^TS-\d{8}$/), verificacao: { confirmada: true } });
    expect(h.mock.calls.filter((c) => c.method.startsWith('SolicitaCTR')).map((c) => c.method)).toEqual([metodo]);
  });

  it('envia a caçamba informando o local: usa EnviaCacambaObra_Local (e só ele) e a CTR passa para "Em obra"', async () => {
    h = await makeHarness();
    const s = await h.login();
    const pendente = json<CtrListaResposta>(await s.get('/api/ctrs?situacao=00')).itens[0]!;
    const res = await s.post(
      '/api/ctrs/enviar-cacamba',
      { numeroCtr: pendente.numero, dataEnvio: '01/12/2026', placa: 'ABC-1234', identificacaoCacamba: '12345', localEstacionamento: 'Canteiro de Obra' },
      { key: 'chave-envio-local-01' },
    );
    expect(res.statusCode).toBe(200);
    expect(json<OperacaoResposta>(res)).toMatchObject({ ok: true, numeroCtr: pendente.numero, verificacao: { confirmada: true, detalhe: expect.stringContaining('Em Obra') } });
    expect(h.mock.calls.filter((c) => c.method.startsWith('EnviaCacamba')).map((c) => c.method)).toEqual(['EnviaCacambaObra_Local']);
  });

  it('sem Idempotency-Key (ou com ela fora do formato) a escrita é recusada com 422 e NADA chega ao RCC', async () => {
    h = await makeHarness();
    const s = await h.login();
    const chamadasAntes = h.mock.calls.length;

    const sem = await s.post('/api/ctrs', emissao, { key: null });
    expect(sem.statusCode).toBe(422);
    expect(json<ErroResposta>(sem).erro).toMatchObject({ tipo: 'validacao', titulo: 'Pedido incompleto' });
    expect((await s.post('/api/ctrs', emissao, { key: 'curta' })).statusCode).toBe(422);
    expect((await s.post('/api/ctrs/retirar-cacamba', { numeroCtr: 'TS-1', dataRetirada: '02/12/2026', placa: 'ABC-1234', destino: 1, confirmado: true }, { key: null })).statusCode).toBe(422);

    expect(h.mock.calls.length).toBe(chamadasAntes);
  });

  it('dados inválidos nem chegam ao RCC: erros por campo', async () => {
    h = await makeHarness();
    const s = await h.login();
    const res = await s.post('/api/ctrs', { ...emissao, gerador: { ...emissao.gerador, documento: '111.111.111-11' }, residuos: [] });
    expect(res.statusCode).toBe(422);
    expect(json<ErroResposta>(res).erro.campos).toMatchObject({ 'gerador.documento': expect.any(String), residuos: expect.any(String) });
    expect(h.mock.calls.filter((c) => c.method.startsWith('Solicita'))).toHaveLength(0);
  });

  it('recusa do RCC (CEP não confere): 422 com o código e o texto OFICIAIS, e nada é criado', async () => {
    h = await makeHarness();
    const s = await h.login();
    const antes = json<CtrListaResposta>(await s.get('/api/ctrs?situacao=00')).total;
    const res = await s.post('/api/ctrs', { ...emissao, obra: { ...emissao.obra, cep: '99999-999' } });
    expect(res.statusCode).toBe(422);
    expect(json<ErroResposta>(res).erro).toMatchObject({
      tipo: 'negocio',
      rcc: { metodo: 'SolicitaCTR', codigo: '06', mensagem: 'CEP não corresponde a cidade informada CTR' },
      campos: { 'obra.cep': expect.any(String) },
    });
    h.clock.now += 31_000;
    expect(json<CtrListaResposta>(await s.get('/api/ctrs?situacao=00')).total).toBe(antes);
  });

  it('envio duplicado (mesma chave): o RCC só recebe UMA escrita e o resultado é repetido', async () => {
    h = await makeHarness();
    const s = await h.login();
    const a = await s.post('/api/ctrs', emissao, { key: 'chave-duplicada-01' });
    const b = await s.post('/api/ctrs', emissao, { key: 'chave-duplicada-01' });
    expect(a.statusCode).toBe(200);
    expect(b.statusCode).toBe(200);
    expect(b.headers['idempotent-replay']).toBe('true');
    expect(json<OperacaoResposta>(b).numeroCtr).toBe(json<OperacaoResposta>(a).numeroCtr);
    expect(h.mock.calls.filter((c) => c.method === 'SolicitaCTR')).toHaveLength(1);
    // outra chave = outro envio deliberado
    await s.post('/api/ctrs', emissao, { key: 'chave-duplicada-02' });
    expect(h.mock.calls.filter((c) => c.method === 'SolicitaCTR')).toHaveLength(2);
  });

  it('dois envios simultâneos com a mesma chave: o segundo é recusado com 409', async () => {
    h = await makeHarness();
    const s = await h.login();
    h.mock.inject({ method: 'SolicitaCTR', mode: 'lento', ms: 80 });
    const [a, b] = await Promise.all([s.post('/api/ctrs', emissao, { key: 'chave-simultanea-1' }), s.post('/api/ctrs', emissao, { key: 'chave-simultanea-1' })]);
    expect([a.statusCode, b.statusCode].sort()).toEqual([200, 409]);
    expect(h.mock.calls.filter((c) => c.method === 'SolicitaCTR')).toHaveLength(1);
  });

  it('resultado INCERTO (queda depois do envio): avisa que pode ter sido registrado e NÃO reenvia sozinho', async () => {
    h = await makeHarness();
    const s = await h.login();
    h.mock.inject({ method: 'SolicitaCTR', mode: 'fault' });
    const a = await s.post('/api/ctrs', emissao, { key: 'chave-incerta-0001' });
    expect(a.statusCode).toBe(503);
    expect(json<ErroResposta>(a).erro).toMatchObject({ tipo: 'incerto', incerto: true });
    expect(json<ErroResposta>(a).erro.orientacao).toContain('Confira na lista');
    // repetir com a mesma chave devolve o mesmo aviso, sem escrever de novo
    const b = await s.post('/api/ctrs', emissao, { key: 'chave-incerta-0001' });
    expect(b.statusCode).toBe(503);
    expect(h.mock.calls.filter((c) => c.method === 'SolicitaCTR')).toHaveLength(1);
    // com uma chave nova (decisão da pessoa, depois de conferir) o envio acontece
    const c = await s.post('/api/ctrs', emissao, { key: 'chave-incerta-0002' });
    expect(c.statusCode).toBe(200);
  });

  it('envia a caçamba: situação muda para "Em obra" e a resposta mostra o que o RCC informa', async () => {
    h = await makeHarness();
    const s = await h.login();
    const pendente = json<CtrListaResposta>(await s.get('/api/ctrs?situacao=00')).itens[0]!;
    const res = await s.post('/api/ctrs/enviar-cacamba', { numeroCtr: pendente.numero, dataEnvio: '01/12/2026', placa: 'abc1d23', identificacaoCacamba: '777' }, { key: 'chave-envio-000001' });
    expect(res.statusCode).toBe(200);
    expect(json<OperacaoResposta>(res)).toMatchObject({ ok: true, numeroCtr: pendente.numero, verificacao: { confirmada: true, detalhe: expect.stringContaining('Em Obra') } });
    const detalhe = json<{ ctr: { placa: string | null; statusRcc: string } }>(await s.get(`/api/ctrs/${pendente.numero}`));
    expect(detalhe.ctr).toMatchObject({ placa: 'ABC-1D23', statusRcc: 'Em Obra' });
  });

  it('caçamba com letras é barrada ANTES do RCC; com o local, o limite é de 5 dígitos', async () => {
    h = await makeHarness();
    const s = await h.login();
    const base = { numeroCtr: 'TS-00001001', dataEnvio: '01/12/2026', placa: 'ABC-1234' };
    const letras = await s.post('/api/ctrs/enviar-cacamba', { ...base, identificacaoCacamba: 'C-15' });
    expect(letras.statusCode).toBe(422);
    expect(json<ErroResposta>(letras).erro.campos).toHaveProperty('identificacaoCacamba');
    const longa = await s.post('/api/ctrs/enviar-cacamba', { ...base, identificacaoCacamba: '123456', localEstacionamento: 'Via Pública' });
    expect(longa.statusCode).toBe(422);
    expect(h.mock.calls.filter((c) => c.method.startsWith('EnviaCacamba'))).toHaveLength(0);
  });

  it('recusa do RCC para uma CTR que já está em obra traz o texto oficial e destaca o número da CTR', async () => {
    h = await makeHarness();
    const s = await h.login();
    const emObra = json<CtrListaResposta>(await s.get('/api/ctrs?situacao=01')).itens[0]!;
    const res = await s.post('/api/ctrs/enviar-cacamba', { numeroCtr: emObra.numero, dataEnvio: '01/12/2026', placa: 'ABC-1234', identificacaoCacamba: '55' });
    expect(res.statusCode).toBe(422);
    expect(json<ErroResposta>(res).erro).toMatchObject({ tipo: 'negocio', rcc: { codigo: '09', mensagem: 'CTR já consta como em obra' }, campos: { numeroCtr: expect.any(String) } });
  });

  it('retirar caçamba exige confirmação explícita e só aceita CTR em obra', async () => {
    h = await makeHarness();
    const s = await h.login();
    const destino = json<ReferenciasDTO>(await s.get('/api/referencias')).destinacoes[0]!.codigo;
    const emObra = json<CtrListaResposta>(await s.get('/api/ctrs?situacao=01')).itens[0]!;
    const corpo = { numeroCtr: emObra.numero, dataRetirada: '02/12/2026', placa: 'ABC-1234', destino: Number(destino) };
    expect((await s.post('/api/ctrs/retirar-cacamba', corpo)).statusCode).toBe(422); // sem confirmado
    expect(h.mock.calls.filter((c) => c.method === 'RetirarCacambaObra')).toHaveLength(0);
    const ok = await s.post('/api/ctrs/retirar-cacamba', { ...corpo, confirmado: true });
    expect(ok.statusCode).toBe(200);
    expect(json<OperacaoResposta>(ok).verificacao?.detalhe).toContain('trânsito');
    const pendente = json<CtrListaResposta>(await s.get('/api/ctrs?situacao=00')).itens[0]!;
    const recusa = await s.post('/api/ctrs/retirar-cacamba', { ...corpo, numeroCtr: pendente.numero, confirmado: true });
    expect(json<ErroResposta>(recusa).erro.rcc).toMatchObject({ codigo: '09' });
  });

  it('basculante com CTR inexistente: o servidor confere ANTES e não deixa o RCC devolver o SOAP Fault', async () => {
    h = await makeHarness();
    const s = await h.login();
    const destino = Number(json<ReferenciasDTO>(await s.get('/api/referencias')).destinacoes[0]!.codigo);
    const res = await s.post('/api/ctrs/enviar-basculante', { numeroCtr: 'ZZ-00000000', dataEnvio: '02/12/2026', placa: 'ABC-1234', destino });
    expect(res.statusCode).toBe(422);
    expect(json<ErroResposta>(res).erro).toMatchObject({ tipo: 'negocio', titulo: 'CTR não encontrada', campos: { numeroCtr: expect.any(String) } });
    expect(h.mock.calls.filter((c) => c.method === 'EnviaBasculante')).toHaveLength(0);
  });

  it('basculante com CTR pendente funciona', async () => {
    h = await makeHarness();
    const s = await h.login();
    const destino = Number(json<ReferenciasDTO>(await s.get('/api/referencias')).destinacoes[0]!.codigo);
    const pendente = json<CtrListaResposta>(await s.get('/api/ctrs?situacao=00')).itens[0]!;
    const res = await s.post('/api/ctrs/enviar-basculante', { numeroCtr: pendente.numero, dataEnvio: '02/12/2026', placa: 'ABC-1234', destino });
    expect(res.statusCode).toBe(200);
    expect(json<OperacaoResposta>(res).ok).toBe(true);
  });

  it('exclusão de CTR está DESLIGADA: 403 e o RCC nem é chamado', async () => {
    h = await makeHarness();
    const s = await h.login();
    const res = await s.post('/api/ctrs/TS-00001001/excluir', { motivo: 'teste', confirmado: true });
    expect(res.statusCode).toBe(403);
    expect(json<ErroResposta>(res).erro).toMatchObject({ tipo: 'desativado' });
    expect(h.mock.calls.filter((c) => c.method === 'ExcluiCTR')).toHaveLength(0);
  });

  it('exclusão ligada: só vale se o RCC deixar de mostrar a CTR (o mock não simula ExcluiCTR, então vira erro)', async () => {
    h = await makeHarness({ RCC_FEATURE_EXCLUI_CTR: 'true' });
    const s = await h.login();
    expect(json<SessaoDTO>(await s.get('/api/sessao')).recursos).toEqual({ excluiCtr: true });
    const pendente = json<CtrListaResposta>(await s.get('/api/ctrs?situacao=00')).itens[0]!;
    const res = await s.post(`/api/ctrs/${pendente.numero}/excluir`, { motivo: 'teste do mock', confirmado: true });
    expect(res.statusCode).toBeGreaterThanOrEqual(400); // o mock responde 99: nunca "sucesso"
    expect(json<ErroResposta>(res).ok).toBe(false);
  });

  it('se o RCC deixar de aceitar a senha no meio da sessão, a sessão é encerrada', async () => {
    h = await makeHarness();
    const s = await h.login();
    // simula troca de senha no RCC: a conta do mock passa a exigir outra senha
    (h.mock as unknown as { accounts: Array<{ username: string; password: string }> }).accounts.find((a) => a.username === 'transportadora')!.password = 'nova-senha';
    h.clock.now += 31_000;
    const res = await s.get('/api/ctrs?situacao=00');
    expect(res.statusCode).toBe(401);
    expect(json<ErroResposta>(res).erro.tipo).toBe('sessao');
    expect((await s.get('/api/sessao')).json()).toEqual({ autenticado: false });
  });
});

describe('segurança da resposta e dos logs', () => {
  it('cabeçalhos de segurança e sem cache nas respostas da API', async () => {
    h = await makeHarness();
    const res = await h.app.inject({ method: 'GET', url: '/api/saude' });
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['x-powered-by']).toBeUndefined();
    expect(res.headers['content-security-policy']).toContain("default-src 'self'");
    expect(res.headers['content-security-policy']).toContain("frame-ancestors 'none'");
    expect(res.headers['x-request-id']).toBeTruthy();
  });

  it('erros internos não vazam detalhes e trazem uma referência para o suporte', async () => {
    h = await makeHarness();
    const s = await h.login();
    h.context.rcc.consultaCtrs = async () => {
      throw new Error('segredo-interno: select * from tabela');
    };
    const res = await s.get('/api/ctrs?situacao=00');
    expect(res.statusCode).toBe(500);
    const erro = json<ErroResposta>(res).erro;
    expect(erro.tipo).toBe('interno');
    expect(erro.referencia).toBeTruthy();
    expect(res.body).not.toContain('segredo-interno');
  });

  it('os logs não contêm senha, cookie, token CSRF, usuário nem dados dos pedidos', async () => {
    h = await makeHarness();
    const s = await h.login();
    await s.get('/api/ctrs?situacao=01&busca=Gerador%20Exemplo');
    await s.post('/api/ctrs', emissao, { key: 'chave-log-00000001' });
    await h.app.inject({ method: 'POST', url: '/api/sessao/entrar', headers: { origin: ORIGIN, 'content-type': 'application/json' }, payload: JSON.stringify({ ...CONTA_A, password: 'SenhaErrada!987' }) });
    const todo = h.logs.join('\n');
    expect(todo.length).toBeGreaterThan(200); // houve log de verdade
    for (const segredo of [CONTA_A.password, 'SenhaErrada!987', s.cookie, s.csrf, 'transportadora', 'Gerador Exemplo', '529.982.247-25', '52998224725', 'Gerador de Teste']) {
      expect(todo, `o log contém "${segredo}"`).not.toContain(segredo);
    }
    // o que se registra do RCC é método, duração e resultado
    expect(todo).toContain('"metodo"');
  });
});

describe('endereço do cliente atrás de proxy (TRUST_PROXY)', () => {
  /** Chega pelo proxy 10.0.0.1; `xff` é o X-Forwarded-For que o cliente (e o proxy) mandaram. */
  const entrar = (conta: object, xff?: string) =>
    h.app.inject({
      method: 'POST',
      url: '/api/sessao/entrar',
      remoteAddress: '10.0.0.1',
      headers: { origin: ORIGIN, 'content-type': 'application/json', ...(xff ? { 'x-forwarded-for': xff } : {}) },
      payload: JSON.stringify(conta),
    });
  const errada = { ...CONTA_A, password: 'errada' };

  it('sem TRUST_PROXY o X-Forwarded-For é ignorado: escrever outro endereço não zera o limite', async () => {
    h = await makeHarness();
    for (let i = 1; i <= 5; i++) expect((await entrar(errada, `203.0.113.${i}`)).statusCode).toBe(401);
    expect((await entrar(errada, '198.51.100.99')).statusCode).toBe(429);
  });

  it('com TRUST_PROXY=1 vale o endereço que o PROXY anotou (o último), não o que o cliente escreveu à esquerda', async () => {
    h = await makeHarness({ TRUST_PROXY: '1' });
    // o atacante (203.0.113.7) tenta se disfarçar com outros endereços; o proxy acrescenta o verdadeiro no fim
    for (let i = 0; i < 5; i++) expect((await entrar(errada, `1.1.1.${i}, 203.0.113.7`)).statusCode).toBe(401);
    expect((await entrar(errada, '9.9.9.9, 203.0.113.7')).statusCode).toBe(429);
  });

  it('o atacante bloqueado NÃO tranca o dono da conta, que entra do endereço dele', async () => {
    h = await makeHarness({ TRUST_PROXY: '1' });
    for (let i = 0; i < 5; i++) await entrar(errada, '203.0.113.7');
    expect((await entrar(CONTA_A, '203.0.113.7')).statusCode).toBe(429); // o atacante, mesmo com a senha certa, espera
    expect((await entrar(CONTA_A, '203.0.113.8')).statusCode).toBe(200); // o dono entra
  });
});
