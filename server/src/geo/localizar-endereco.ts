import type { EnderecoDTO, LocalizacaoDTO } from '@shared/contracts';
import type { AppContext } from '../context';
import { appError } from '../http/errors';

/**
 * Endereço de uma CTR (obra ou gerador) → ponto no mapa. O endereço vem sempre da CTR no RCC, nunca do navegador, então
 * as rotas que usam isto não servem de buscador de endereços para quem não tem a CTR.
 */
export async function localizarEndereco(context: AppContext, endereco: EnderecoDTO): Promise<LocalizacaoDTO> {
  // O CEP completa o que o RCC não trouxe (a sigla do estado melhora muito a busca) e já está no banco próprio na maioria das vezes.
  let { rua, bairro, cidade } = endereco;
  let uf = '';
  const cep = endereco.cep.replace(/\D/g, '');
  if (cep.length === 8) {
    const porCep = await context.cep.consultar(cep);
    if (porCep.tipo === 'ok') {
      uf = porCep.endereco.uf;
      rua = rua.trim() || porCep.endereco.logradouro;
      bairro = bairro.trim() || porCep.endereco.bairro;
      cidade = cidade.trim() || porCep.endereco.localidade;
    }
  }
  if (!cidade.trim()) throw appError(404, 'negocio', 'Endereço incompleto', 'Sem a cidade não dá para mostrar no mapa.');

  const resultado = await context.geo.localizar({ rua, numero: endereco.numero, bairro, cidade, uf });
  if (resultado.tipo === 'naoEncontrado') throw appError(404, 'negocio', 'Endereço não encontrado no mapa', 'Não achamos esse endereço no mapa. Confira o endereço acima.');
  if (resultado.tipo === 'indisponivel') throw appError(503, 'indisponivel', 'Mapa indisponível', 'Não deu para localizar no mapa agora. Tente de novo em instantes.');
  return resultado.local;
}
