import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { AppContext } from '../context';
import { appError } from '../http/errors';

export interface CepResposta {
  cep: string;
  logradouro: string;
  bairro: string;
  localidade: string;
  uf: string;
}

const params = z.object({
  cep: z
    .string()
    .transform((v) => v.replace(/\D/g, ''))
    .pipe(z.string().regex(/^\d{8}$/)),
});

export function cepRoutes(app: FastifyInstance, context: AppContext): void {
  /** Endereço de um CEP, para preencher o formulário. Só com sessão aberta: o SITRAC não é um serviço público de CEP. */
  app.get('/api/cep/:cep', { config: { rateLimit: { max: 60, timeWindow: '1 minute' } } }, async (request): Promise<CepResposta> => {
    context.guard.requireSession(request);
    const parsed = params.safeParse(request.params);
    if (!parsed.success) throw appError(422, 'validacao', 'CEP inválido', 'O CEP tem 8 números.');
    const resultado = await context.cep.consultar(parsed.data.cep);
    if (resultado.tipo === 'naoEncontrado') throw appError(404, 'negocio', 'CEP não encontrado', 'Confira o CEP ou escreva o endereço à mão.');
    if (resultado.tipo === 'indisponivel') throw appError(503, 'indisponivel', 'Consulta de CEP indisponível', 'Não deu para buscar o endereço agora. Escreva à mão.');
    return resultado.endereco;
  });
}
