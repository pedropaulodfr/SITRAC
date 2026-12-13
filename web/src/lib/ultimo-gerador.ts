/**
 * Dados do gerador da última CTR emitida, guardados SÓ neste navegador (localStorage) para o botão
 * "Usar os dados do último gerador". Nada disso vai para o servidor do SITRAC.
 *
 * Cuidados (são dados pessoais: CPF/CNPJ, nome, e-mail, endereço):
 * - vale só para a mesma prefeitura e o mesmo usuário (outra pessoa no mesmo computador não vê os dados);
 * - é apagado ao sair do SITRAC e quando a sessão termina;
 * - some sozinho depois de 30 dias;
 * - só é gravado depois que o RCC confirmou a emissão da CTR.
 */
const CHAVE = 'sitrac.ultimoGerador.v1';
const VALIDADE_MS = 30 * 24 * 3_600_000;

export interface EnderecoSalvo {
  cep: string;
  rua: string;
  numero: string;
  complemento: string;
  bairro: string;
  cidade: string;
}
export interface GeradorSalvo {
  documento: string;
  nome: string;
  email: string;
  endereco: EnderecoSalvo;
}

const texto = (v: unknown): string => (typeof v === 'string' ? v.slice(0, 200) : '');

function limpar(g: unknown): GeradorSalvo | null {
  if (typeof g !== 'object' || g === null) return null;
  const o = g as Record<string, unknown>;
  const e = (typeof o['endereco'] === 'object' && o['endereco'] !== null ? o['endereco'] : {}) as Record<string, unknown>;
  const gerador: GeradorSalvo = {
    documento: texto(o['documento']),
    nome: texto(o['nome']),
    email: texto(o['email']),
    endereco: { cep: texto(e['cep']), rua: texto(e['rua']), numero: texto(e['numero']), complemento: texto(e['complemento']), bairro: texto(e['bairro']), cidade: texto(e['cidade']) },
  };
  return gerador.documento ? gerador : null;
}

export const escopoDaSessao = (prefeitura: string | undefined, usuario: string | undefined): string | null => (prefeitura && usuario ? `${prefeitura}|${usuario.toLowerCase()}` : null);

export function lerUltimoGerador(escopo: string | null, agora = Date.now()): GeradorSalvo | null {
  if (!escopo) return null;
  try {
    const bruto = window.localStorage.getItem(CHAVE);
    if (!bruto) return null;
    const dado = JSON.parse(bruto) as { escopo?: unknown; salvoEm?: unknown; gerador?: unknown };
    if (dado.escopo !== escopo || typeof dado.salvoEm !== 'number' || agora - dado.salvoEm > VALIDADE_MS) return null;
    return limpar(dado.gerador);
  } catch {
    return null;
  }
}

export function guardarUltimoGerador(escopo: string | null, gerador: GeradorSalvo, agora = Date.now()): void {
  const limpo = limpar(gerador);
  if (!escopo || !limpo) return;
  try {
    window.localStorage.setItem(CHAVE, JSON.stringify({ escopo, salvoEm: agora, gerador: limpo }));
  } catch {
    /* armazenamento cheio ou bloqueado: o botão simplesmente não aparece */
  }
}

export function esquecerUltimoGerador(): void {
  try {
    window.localStorage.removeItem(CHAVE);
  } catch {
    /* ignora */
  }
}
