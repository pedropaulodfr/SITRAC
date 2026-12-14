import type { CtrDTO } from '@shared/contracts';
import { describe, expect, it } from 'vitest';
import { chaveGerador, chaveObra, detalharGrupo, listarGrupos } from '../../src/services/agrupamentos';

const base = (n: number, extra: Partial<CtrDTO> & { obraRua?: string; docGerador?: string | null; nomeGerador?: string | null } = {}): CtrDTO => ({
  id: String(n),
  numero: `TS-${String(n).padStart(8, '0')}`,
  status: '00',
  statusRcc: null,
  tipoVeiculo: { codigo: '1', descricao: 'Caçamba 5m³' },
  placa: null,
  classificacao: { codigo: '1', descricao: 'Descarte' },
  residuos: [{ classe: '1', classeDescricao: 'Concreto', quantidade: 2, unidade: 'm³' }],
  ggTipo: null,
  gerador: {
    documento: extra.docGerador === undefined ? '52998224725' : extra.docGerador,
    nome: extra.nomeGerador === undefined ? 'Gerador A' : extra.nomeGerador,
    email: null,
    endereco: { cep: '', rua: 'Rua do Gerador', numero: '1', complemento: '', bairro: 'Centro', cidade: 'Rio' },
  },
  obra: { cep: '20040020', rua: extra.obraRua ?? 'Rua Modelo', numero: '120', complemento: '', bairro: 'Centro', cidade: 'Rio de Janeiro' },
  extras: {},
  ...extra,
});

describe('agrupamento de CTRs em obras e geradores', () => {
  it('a mesma obra com acento, caixa, pontuação ou complemento diferentes é um grupo só', () => {
    const a = base(1);
    const b = base(2, { obraRua: 'RUA  MODELO.' });
    const c = base(3);
    c.obra = { ...c.obra, complemento: 'apto 2', cep: '99999999' };
    expect(chaveObra(a)).toBe(chaveObra(b));
    expect(chaveObra(a)).toBe(chaveObra(c));
    expect(chaveObra(a)).not.toBe(chaveObra(base(4, { obraRua: 'Rua Outra' })));
  });

  it('o gerador é o CPF/CNPJ; sem documento vale o nome; sem nome, "sem identificação"', () => {
    expect(chaveGerador(base(1, { docGerador: '529.982.247-25' }))).toBe(chaveGerador(base(2)));
    expect(chaveGerador(base(1, { docGerador: null, nomeGerador: 'João da Silva' }))).toBe(chaveGerador(base(2, { docGerador: null, nomeGerador: 'JOAO DA SILVA' })));
    expect(chaveGerador(base(1, { docGerador: null, nomeGerador: null }))).toBe('sem-identificacao');
  });

  it('totaliza por situação e por volume, e a soma geral bate com a lista', () => {
    const ctrs = [base(1, { status: '00' }), base(2, { status: '01' }), base(3, { status: '01' }), base(4, { status: '03', obraRua: 'Rua Outra' })];
    const lista = listarGrupos('obras', ctrs, null, '2026-12-13T00:00:00.000Z');
    expect(lista.itens).toHaveLength(2);
    const modelo = lista.itens[0]!;
    expect(modelo).toMatchObject({ titulo: 'Rua Modelo, 120', subtitulo: 'Centro · Rio de Janeiro', total: 3, porSituacao: { '00': 1, '01': 2 }, volumes: [{ unidade: 'm³', quantidade: 6 }] });
    expect(lista.totais).toMatchObject({ grupos: 2, ctrs: 4, porSituacao: { '00': 1, '01': 2, '03': 1 }, volumes: [{ unidade: 'm³', quantidade: 8 }] });
    expect(lista.itens.reduce((s, g) => s + g.total, 0)).toBe(lista.totais.ctrs);
  });

  it('ordena por quantidade de CTRs e busca por nome, rua ou número do documento', () => {
    const ctrs = [base(1, { docGerador: '11222385000158', nomeGerador: 'Construtora Alfa' }), base(2), base(3)];
    const lista = listarGrupos('geradores', ctrs, null, 'x');
    expect(lista.itens.map((g) => g.titulo)).toEqual(['Gerador A', 'Construtora Alfa']);
    expect(listarGrupos('geradores', ctrs, 'alfa', 'x').itens).toHaveLength(1);
    expect(listarGrupos('geradores', ctrs, '11222385', 'x').itens[0]?.titulo).toBe('Construtora Alfa');
    expect(listarGrupos('obras', ctrs, 'modelo 120', 'x').itens).toHaveLength(1);
    expect(listarGrupos('obras', ctrs, 'inexistente', 'x').itens).toHaveLength(0);
  });

  it('o detalhe traz endereço, resíduos somados, equipamentos, CTRs e os grupos relacionados', () => {
    const outro = base(3, { docGerador: '11222385000158', nomeGerador: 'Construtora Alfa' });
    const ctrs = [base(1), base(2, { tipoVeiculo: { codigo: '2', descricao: 'Caçamba 7m³' } }), outro];
    const chave = chaveObra(ctrs[0]!);
    const d = detalharGrupo('obras', chave, ctrs, 'x')!;
    expect(d.grupo.total).toBe(3);
    expect(d.endereco.rua).toBe('Rua Modelo');
    expect(d.gerador).toBeNull();
    expect(d.residuos).toEqual([{ classe: '1', classeDescricao: 'Concreto', unidade: 'm³', quantidade: 6 }]);
    expect(d.equipamentos.map((e) => `${e.descricao}:${e.total}`)).toEqual(['Caçamba 5m³:2', 'Caçamba 7m³:1']);
    expect(d.relacionados.map((r) => `${r.titulo}:${r.total}`)).toEqual(['Gerador A:2', 'Construtora Alfa:1']);
    expect(d.ctrs.map((c) => c.numero)).toEqual(['TS-00000003', 'TS-00000002', 'TS-00000001']);

    const g = detalharGrupo('geradores', chaveGerador(ctrs[0]!), ctrs, 'x')!;
    expect(g.gerador).toMatchObject({ nome: 'Gerador A', documento: '52998224725' });
    expect(g.endereco.rua).toBe('Rua do Gerador');
    expect(g.relacionados).toHaveLength(1);
  });

  it('grupo que não existe devolve nulo', () => {
    expect(detalharGrupo('obras', 'oinexistente', [base(1)], 'x')).toBeNull();
  });
});
