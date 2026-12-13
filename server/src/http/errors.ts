/**
 * Tradução de qualquer erro para a resposta padrão da API (`ErroApi`), em português simples.
 *
 * Princípios:
 *  - o texto OFICIAL do RCC (código + mensagem) sempre acompanha o erro de negócio, para conferência;
 *  - nunca sai XML, stack trace, URL interna, usuário ou senha;
 *  - quando não dá para saber se uma escrita foi registrada, o erro vem marcado `incerto`.
 */
import type { ErroApi, ErroTipo } from '@shared/contracts';
import { ZodError } from 'zod';
import { resolveCode } from '../rcc/codes';
import { isRccError, type RccError } from '../rcc/errors';
import { RccArgumentError } from '../rcc/soap/envelope';

export interface ErroHttp {
  status: number;
  corpo: ErroApi;
  /** Para o log: a causa técnica (sem segredos). */
  causa?: string;
}

/** Erro previsto pela própria aplicação (sessão vencida, recurso desativado, duplicidade...). */
export class AppError extends Error {
  constructor(
    public readonly status: number,
    public readonly erro: ErroApi,
  ) {
    super(erro.titulo);
    this.name = 'AppError';
  }
}

export const appError = (status: number, tipo: ErroTipo, titulo: string, mensagem: string, extra: Partial<ErroApi> = {}): AppError =>
  new AppError(status, { tipo, titulo, mensagem, ...extra });

export const sessaoExpirada = (): AppError =>
  appError(401, 'sessao', 'Sua sessão terminou', 'Por segurança, você precisa entrar de novo.', {
    orientacao: 'Escolha a prefeitura e entre com o mesmo usuário e senha do RCC.',
  });

export const acessoSuspenso = (): AppError =>
  appError(403, 'assinatura', 'Acesso ao SITRAC suspenso', 'A assinatura da sua empresa está suspensa ou não foi encontrada.', {
    orientacao: 'Fale com o SITRAC pelo e-mail sitracgestao@gmail.com para regularizar. Seus dados no RCC não foram alterados.',
  });

const limitar = (texto: string, max = 400): string => (texto.length > max ? `${texto.slice(0, max - 1)}…` : texto);

/** Mensagem do RCC para exibir (já vem em português). Vazia vira `null`. */
const textoOficial = (error: RccError): string | null => {
  const text = error.officialMessage?.replace(/\s+/g, ' ').trim();
  return text ? limitar(text) : null;
};

const rccFonte = (error: RccError) =>
  error.code ? { metodo: error.method, codigo: error.code, mensagem: textoOficial(error) ?? 'sem mensagem' } : undefined;

export function traduzirRcc(error: RccError): ErroHttp {
  const oficial = textoOficial(error);
  const rcc = rccFonte(error);
  const causa = `${error.kind}${error.code ? ` ${error.code}` : ''} em ${error.method}${error.detail ? `: ${error.detail}` : ''}`;
  const incerto = error.uncertain;

  switch (error.kind) {
    case 'credenciais': {
      const info = resolveCode(error.method, error.code ?? '', error.officialMessage);
      const prefeitura = error.code === '01';
      return {
        status: 401,
        causa,
        corpo: {
          tipo: 'credenciais',
          titulo: info?.titulo ?? (prefeitura ? 'Prefeitura não reconhecida' : 'Usuário ou senha não conferem'),
          mensagem: prefeitura
            ? 'O RCC não reconheceu a prefeitura escolhida.'
            : 'O RCC não aceitou esse usuário e senha para a prefeitura escolhida.',
          orientacao: info?.orientacao ?? 'Confira o usuário e a senha. São os mesmos que você usa no RCC.',
          // Sem o código/texto oficial de propósito: "Usuário não localizado" x "Senha inválida" diria a quem
          // tenta entrar qual dos dois está certo (enumeração de usuários).
        },
      };
    }

    case 'negocio': {
      const info = resolveCode(error.method, error.code ?? '', error.officialMessage);
      // `campo` vem das tabelas do próprio SITRAC (codes.ts), com o caminho do campo no formulário (ex.: `obra.cep`)
      const campo = info?.campo;
      return {
        status: 422,
        causa,
        corpo: {
          tipo: 'negocio',
          titulo: info?.titulo ?? 'O RCC não aceitou a operação',
          mensagem: oficial ?? info?.oficial ?? 'O RCC recusou o pedido sem explicar o motivo.',
          ...(info?.orientacao ? { orientacao: info.orientacao } : { orientacao: 'Confira os dados e tente de novo. Se continuar, fale com o suporte do RCC.' }),
          ...(rcc ? { rcc } : {}),
          ...(campo && info ? { campos: { [campo]: info.orientacao } } : {}),
        },
      };
    }

    case 'timeout':
      return incerto
        ? {
            status: 504,
            causa,
            corpo: {
              tipo: 'incerto',
              titulo: 'O RCC demorou e não sabemos se registrou',
              mensagem: 'O pedido foi enviado, mas a resposta não chegou a tempo.',
              orientacao: 'Não envie de novo ainda. Confira na lista de CTRs se a operação aparece; só repita se não aparecer.',
              incerto: true,
            },
          }
        : {
            status: 504,
            causa,
            corpo: {
              tipo: 'timeout',
              titulo: 'O RCC demorou para responder',
              mensagem: 'O sistema da prefeitura está lento neste momento.',
              orientacao: 'Tente de novo em alguns instantes. Nada foi alterado.',
            },
          };

    case 'indisponivel':
      return incerto
        ? {
            status: 503,
            causa,
            corpo: {
              tipo: 'incerto',
              titulo: 'Não foi possível confirmar no RCC',
              mensagem: 'A conexão com o RCC caiu depois do envio. Pode ser que a operação tenha sido registrada.',
              orientacao: 'Não envie de novo ainda. Confira na lista de CTRs se a operação aparece; só repita se não aparecer.',
              incerto: true,
              ...(rcc ? { rcc } : {}),
            },
          }
        : {
            status: 503,
            causa,
            corpo: {
              tipo: 'indisponivel',
              titulo: 'O RCC não está respondendo',
              mensagem: 'O sistema da prefeitura está fora do ar ou muito lento. Nada foi alterado.',
              orientacao: 'Espere alguns minutos e tente de novo.',
              ...(rcc ? { rcc } : {}),
            },
          };

    case 'protocolo':
      return {
        status: 502,
        causa,
        corpo: {
          tipo: 'protocolo',
          titulo: 'Resposta inesperada do RCC',
          mensagem: 'O RCC respondeu de um jeito que o SITRAC não consegue interpretar com segurança.',
          orientacao: incerto
            ? 'Não envie de novo ainda. Confira na lista de CTRs se a operação aparece.'
            : 'Tente de novo. Se continuar, avise o suporte informando o horário.',
          ...(incerto ? { incerto: true } : {}),
        },
      };

    case 'limite':
      return {
        status: 503,
        causa,
        corpo: {
          tipo: 'limite',
          titulo: 'Muitas consultas ao mesmo tempo',
          mensagem: 'O SITRAC está atendendo muitos pedidos ao RCC neste momento.',
          orientacao: 'Espere alguns segundos e tente de novo.',
          tentarEmSegundos: 10,
        },
      };
  }
}

/** Erros de campo do zod: `campos` usa o caminho (`gerador.endereco.cep`). */
export function traduzirZod(error: ZodError): ErroHttp {
  const campos: Record<string, string> = {};
  for (const issue of error.issues) {
    const caminho = issue.path.join('.') || 'corpo';
    campos[caminho] ??= issue.message;
  }
  return {
    status: 422,
    corpo: {
      tipo: 'validacao',
      titulo: 'Confira os campos destacados',
      mensagem: 'Alguns dados não estão corretos. Corrija e envie de novo.',
      campos,
    },
  };
}

interface FastifyLikeError {
  statusCode?: number;
  code?: string;
  retryAfter?: number;
}

export function traduzirErro(error: unknown, referencia: string): ErroHttp {
  if (error instanceof AppError) return { status: error.status, corpo: error.erro, causa: `${error.erro.tipo}: ${error.erro.titulo}` };
  if (isRccError(error)) return traduzirRcc(error);
  if (error instanceof ZodError) return traduzirZod(error);

  if (error instanceof RccArgumentError) {
    return {
      status: 422,
      causa: `argumento inválido: ${error.message}`,
      corpo: { tipo: 'validacao', titulo: 'Dados inválidos', mensagem: 'Um dos dados informados não pode ser enviado ao RCC.', orientacao: 'Confira os campos e tente de novo.' },
    };
  }

  const fastify = (error ?? {}) as FastifyLikeError;
  if (fastify.statusCode === 429) {
    const segundos = Math.max(1, Math.ceil(fastify.retryAfter ?? 60));
    return {
      status: 429,
      causa: 'limite de requisições',
      corpo: {
        tipo: 'limite',
        titulo: 'Muitos pedidos em pouco tempo',
        mensagem: 'Por segurança, o SITRAC limita quantas vezes dá para tentar.',
        orientacao: `Espere ${segundos} segundos e tente de novo.`,
        tentarEmSegundos: segundos,
      },
    };
  }
  if (fastify.statusCode === 413) {
    return { status: 413, causa: 'corpo grande demais', corpo: { tipo: 'validacao', titulo: 'Dados grandes demais', mensagem: 'O pedido ultrapassa o tamanho aceito.' } };
  }
  if (fastify.statusCode === 415 || fastify.code === 'FST_ERR_CTP_INVALID_MEDIA_TYPE') {
    return { status: 415, causa: 'tipo de conteúdo', corpo: { tipo: 'validacao', titulo: 'Formato não aceito', mensagem: 'Envie os dados em JSON.' } };
  }
  if (fastify.statusCode === 400 || fastify.code === 'FST_ERR_CTP_INVALID_JSON_BODY' || fastify.code === 'FST_ERR_CTP_EMPTY_JSON_BODY') {
    return { status: 400, causa: 'corpo inválido', corpo: { tipo: 'validacao', titulo: 'Pedido inválido', mensagem: 'Não foi possível ler os dados enviados.' } };
  }

  return {
    status: 500,
    causa: error instanceof Error ? error.message : 'erro desconhecido',
    corpo: {
      tipo: 'interno',
      titulo: 'Algo deu errado no SITRAC',
      mensagem: 'Não foi possível concluir agora. Nenhum dado foi perdido.',
      orientacao: 'Tente de novo. Se continuar, avise o suporte e informe o código abaixo.',
      referencia,
    },
  };
}
