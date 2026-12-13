import { emitirCtrSchema, LOCAIS_ESTACIONAMENTO, MAX_RESIDUOS_POR_CTR, type EmissaoModo, type OpcaoDTO } from '@shared/contracts';
import { documentForRcc, formatCep, formatDocument, onlyDigits } from '@shared/validators';
import { CircleAlert, Plus, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { get, useFieldArray, useForm, type UseFormReturn } from 'react-hook-form';
import { Link } from 'react-router';
import { useReferencias } from '../api/hooks';
import { KvList } from '../components/data';
import { BackLink, Button, ErrorNotice, Field, LinkButton, Notice, PageHead, SkeletonRows } from '../components/ui';
import { OperationResult, ReviewScreen, type ReviewGroup } from '../components/write';
import { oneLineAddress, prettyUnit } from '../lib/format';
import { useFocusHeadingOnChange } from '../lib/focus';
import { toNumber, zodFormResolver } from '../lib/forms';
import { useTitle } from '../lib/title';
import { useWriteFlow } from '../lib/write-flow';

/* ------------------------------------------------------------------ formulário */

interface AddressForm {
  cep: string;
  rua: string;
  numero: string;
  complemento: string;
  bairro: string;
  cidade: string;
}

interface EmitirForm {
  tipoVeiculo: string;
  classificacao: string;
  residuos: Array<{ classe: string; volume: string }>;
  /** '1' = o gerador pediu e o transportador registrou · '0' = o gerador é quem pede. */
  ggTipo: '0' | '1';
  gerador: { documento: string; nome: string; email: string; endereco: AddressForm };
  obra: AddressForm;
  localEstacionamento: string;
  numeroPgrcc: string;
}

const EMPTY_ADDRESS: AddressForm = { cep: '', rua: '', numero: '', complemento: '', bairro: '', cidade: '' };

const MODOS: Record<EmissaoModo, { title: string; sub: string }> = {
  simples: { title: 'Emitir CTR convencional', sub: 'Um tipo de resíduo, com o volume em m³ inteiros.' },
  multiplos: { title: 'Emitir CTR com vários resíduos', sub: 'Mais de um tipo de resíduo na mesma CTR.' },
  pgrcc: { title: 'Emitir CTR com PGRCC', sub: 'Para obras que têm o Plano de Gerenciamento de Resíduos (PGRCC).' },
  local: { title: 'Pedir CTR informando o local', sub: 'A CTR já diz se a caçamba fica na via pública ou no canteiro de obra.' },
};

function toPayload(modo: EmissaoModo, form: EmitirForm): unknown {
  const address = (a: AddressForm) => ({ cep: a.cep, rua: a.rua, numero: a.numero, complemento: a.complemento, bairro: a.bairro, cidade: a.cidade });
  return {
    modo,
    tipoVeiculo: Number(form.tipoVeiculo),
    classificacao: Number(form.classificacao),
    residuos: form.residuos.map((r) => ({ classe: Number(r.classe), volume: toNumber(r.volume) })),
    ggTipo: Number(form.ggTipo),
    gerador: { documento: form.gerador.documento, nome: form.gerador.nome, email: form.gerador.email, endereco: address(form.gerador.endereco) },
    obra: address(form.obra),
    ...(modo === 'local' ? { localEstacionamento: form.localEstacionamento || undefined } : {}),
    ...(modo === 'pgrcc' ? { numeroPgrcc: form.numeroPgrcc ? Number(onlyDigits(form.numeroPgrcc)) : undefined } : {}),
  };
}

const Options = ({ list, empty }: { list: OpcaoDTO[]; empty: string }) => (
  <>
    <option value="">{empty}</option>
    {list.map((o) => (
      <option key={o.codigo} value={o.codigo}>
        {o.descricao}
      </option>
    ))}
  </>
);

type AddressPrefix = 'obra' | 'gerador.endereco';

function AddressFields({ form, prefix }: { form: UseFormReturn<EmitirForm>; prefix: AddressPrefix }) {
  const { register, formState } = form;
  const erro = (campo: keyof AddressForm): string | undefined => (get(formState.errors, `${prefix}.${campo}`) as { message?: string } | undefined)?.message;
  const nome = (campo: keyof AddressForm) => `${prefix}.${campo}` as const;
  return (
    <div className="stack">
      <div className="grid-2">
        <Field label="CEP" error={erro('cep')}>
          {(c) => (
            <input
              {...c}
              className="input input--data"
              inputMode="numeric"
              autoComplete="off"
              maxLength={9}
              {...register(nome('cep'), {
                onChange: (e) => {
                  e.target.value = formatCep(e.target.value);
                },
              })}
            />
          )}
        </Field>
      </div>
      <div className="grid-2">
        <div className="span-2">
          <Field label="Rua" error={erro('rua')}>
            {(c) => <input {...c} className="input" autoComplete="off" {...register(nome('rua'))} />}
          </Field>
        </div>
        <Field label="Número" hint="Se não tiver, escreva S/N." error={erro('numero')}>
          {(c) => <input {...c} className="input" autoComplete="off" {...register(nome('numero'))} />}
        </Field>
        <Field label="Complemento" optional error={erro('complemento')}>
          {(c) => <input {...c} className="input" autoComplete="off" {...register(nome('complemento'))} />}
        </Field>
        <Field label="Bairro" error={erro('bairro')}>
          {(c) => <input {...c} className="input" autoComplete="off" {...register(nome('bairro'))} />}
        </Field>
        <Field label="Cidade" error={erro('cidade')}>
          {(c) => <input {...c} className="input" autoComplete="off" {...register(nome('cidade'))} />}
        </Field>
      </div>
    </div>
  );
}

function EmitirFormulario({ modo }: { modo: EmissaoModo }) {
  const meta = MODOS[modo];
  useTitle(meta.title);
  const refs = useReferencias();
  const [mesmoEndereco, setMesmoEndereco] = useState(false);

  const defaults: EmitirForm = {
    tipoVeiculo: '',
    classificacao: '',
    residuos: [{ classe: '', volume: '' }],
    ggTipo: '1',
    gerador: { documento: '', nome: '', email: '', endereco: { ...EMPTY_ADDRESS } },
    obra: { ...EMPTY_ADDRESS },
    localEstacionamento: '',
    numeroPgrcc: '',
  };
  const form = useForm<EmitirForm>({ defaultValues: defaults, resolver: zodFormResolver<EmitirForm>(emitirCtrSchema, (f) => toPayload(modo, f)) });
  const { register, control, formState, watch, setValue } = form;
  const { fields, append, remove } = useFieldArray({ control, name: 'residuos' });
  const flow = useWriteFlow<EmitirForm>('/api/ctrs', form.setError);
  useFocusHeadingOnChange(flow.step);

  const multi = modo !== 'simples';
  const lista = refs.data;
  const erro = (path: string): string | undefined => (get(formState.errors, path) as { message?: string } | undefined)?.message;

  // Só uma classificação cadastrada: já vem escolhida (a pessoa vê e pode conferir).
  useEffect(() => {
    if (lista && lista.classificacoes.length === 1 && !form.getValues('classificacao')) {
      setValue('classificacao', lista.classificacoes[0]?.codigo ?? '');
    }
  }, [lista, form, setValue]);

  // "A obra fica no mesmo endereço do gerador": a obra acompanha o endereço do gerador enquanto a caixa estiver marcada.
  const [gCep, gRua, gNumero, gComplemento, gBairro, gCidade] = watch([
    'gerador.endereco.cep',
    'gerador.endereco.rua',
    'gerador.endereco.numero',
    'gerador.endereco.complemento',
    'gerador.endereco.bairro',
    'gerador.endereco.cidade',
  ]);
  useEffect(() => {
    if (mesmoEndereco) setValue('obra', { cep: gCep, rua: gRua, numero: gNumero, complemento: gComplemento, bairro: gBairro, cidade: gCidade });
  }, [mesmoEndereco, gCep, gRua, gNumero, gComplemento, gBairro, gCidade, setValue]);

  const escolhidas = watch('residuos').map((r) => r.classe);

  if (flow.step === 'done' && flow.result) {
    const numero = flow.result.numeroCtr;
    return (
      <OperationResult
        title="CTR emitida"
        result={flow.result}
        actions={
          <>
            {numero ? <LinkButton to={`/ctrs/${encodeURIComponent(numero)}`}>Ver a CTR</LinkButton> : <LinkButton to="/ctrs">Ver a lista de CTRs</LinkButton>}
            {numero ? (
              <LinkButton to={`/cacambas/enviar?ctr=${encodeURIComponent(numero)}`} variant="secondary">
                Enviar a caçamba
              </LinkButton>
            ) : null}
            <Button
              variant="secondary"
              onClick={() => {
                flow.restart();
                form.reset(defaults);
                setMesmoEndereco(false);
              }}
            >
              Emitir outra CTR
            </Button>
          </>
        }
      />
    );
  }

  if (flow.step === 'review' && lista) {
    const v = form.getValues();
    const nomeDe = (list: OpcaoDTO[], codigo: string) => list.find((o) => o.codigo === codigo)?.descricao ?? codigo;
    const groups: ReviewGroup[] = [
      {
        title: 'Veículo e resíduo',
        items: [
          { label: 'Tipo de veículo', value: nomeDe(lista.tiposVeiculo, v.tipoVeiculo) },
          { label: 'Classificação', value: nomeDe(lista.classificacoes, v.classificacao) },
          {
            label: v.residuos.length > 1 ? 'Resíduos' : 'Resíduo',
            value: (
              <ul style={{ margin: 0, paddingLeft: '1.1em' }}>
                {v.residuos.map((r) => {
                  const classe = lista.classes.find((c) => c.codigo === r.classe);
                  return (
                    <li key={r.classe}>
                      {classe?.descricao ?? r.classe} — {r.volume} {prettyUnit(classe?.unidade) || 'm³'}
                    </li>
                  );
                })}
              </ul>
            ),
          },
          ...(modo === 'pgrcc' ? [{ label: 'Número do PGRCC', value: onlyDigits(v.numeroPgrcc), mono: true }] : []),
          ...(modo === 'local' ? [{ label: 'Onde a caçamba fica', value: v.localEstacionamento }] : []),
        ],
      },
      {
        title: 'Gerador',
        items: [
          { label: 'Quem pediu a CTR', value: v.ggTipo === '1' ? 'O gerador me pediu e eu estou registrando a CTR' : 'O gerador é quem está pedindo a CTR' },
          { label: 'CPF ou CNPJ', value: formatDocument(documentForRcc(v.gerador.documento)), mono: true },
          { label: 'Nome', value: v.gerador.nome || '—' },
          { label: 'E-mail', value: v.gerador.email || '—' },
          { label: 'Endereço', value: oneLineAddress(v.gerador.endereco) },
        ],
      },
      { title: 'Obra', items: [{ label: 'Endereço da obra', value: oneLineAddress(v.obra) }] },
    ];
    return (
      <ReviewScreen
        groups={groups}
        confirmLabel="Emitir a CTR no RCC"
        pending={flow.pending}
        error={flow.error}
        uncertain={flow.uncertain}
        onBack={() => flow.setStep('form')}
        onConfirm={() => flow.send(toPayload(modo, v))}
        onSendAnyway={() => flow.sendAnyway(toPayload(modo, v))}
      />
    );
  }

  const classesDisponiveis = (indice: number): OpcaoDTO[] =>
    (lista?.classes ?? []).filter((c) => c.codigo === escolhidas[indice] || !escolhidas.includes(c.codigo));

  return (
    <form className="page page--form stack stack--lg" onSubmit={form.handleSubmit(() => flow.setStep('review'))} noValidate>
      <BackLink to="/emitir">Emitir CTR</BackLink>
      <PageHead title={meta.title} sub={meta.sub} />

      {flow.error ? <ErrorNotice error={flow.error} /> : null}

      {refs.isPending ? (
        <SkeletonRows rows={4} />
      ) : refs.isError ? (
        <ErrorNotice error={refs.error} onRetry={() => void refs.refetch()} retrying={refs.isFetching} />
      ) : lista ? (
        <>
          {lista.desatualizada ? (
            <Notice kind="warn" title="Listas do RCC desatualizadas">
              O RCC não respondeu agora; as opções abaixo vêm da última leitura (de {new Date(lista.obtidoEm).toLocaleString('pt-BR')}). O RCC confere tudo de novo no envio.
            </Notice>
          ) : null}

          <fieldset className="surface fieldset">
            <legend className="fieldset__title">Veículo e resíduo</legend>
            <div className="grid-2">
              <Field label="Tipo de veículo" error={erro('tipoVeiculo')}>
                {(c) => (
                  <select {...c} className="select" {...register('tipoVeiculo')}>
                    <Options list={lista.tiposVeiculo} empty="Escolha o tipo de veículo" />
                  </select>
                )}
              </Field>
              <Field label="Classificação" error={erro('classificacao')}>
                {(c) => (
                  <select {...c} className="select" {...register('classificacao')}>
                    <Options list={lista.classificacoes} empty="Escolha a classificação" />
                  </select>
                )}
              </Field>
            </div>

            <div className="stack">
              {fields.map((field, index) => {
                const classe = lista.classes.find((c) => c.codigo === escolhidas[index]);
                return (
                  <div className="repeat-row" key={field.id}>
                    <Field label={multi ? `Tipo de resíduo ${index + 1}` : 'Tipo de resíduo'} error={erro(`residuos.${index}.classe`)}>
                      {(c) => (
                        <select {...c} className="select" {...register(`residuos.${index}.classe` as const)}>
                          <Options list={classesDisponiveis(index)} empty="Escolha o tipo de resíduo" />
                        </select>
                      )}
                    </Field>
                    <Field label="Volume" error={erro(`residuos.${index}.volume`)}>
                      {(c) => (
                        <div className="input-group">
                          <input {...c} className="input" inputMode={multi ? 'decimal' : 'numeric'} autoComplete="off" {...register(`residuos.${index}.volume` as const)} />
                          <span className="input-group__suffix">{prettyUnit(classe?.unidade) || 'm³'}</span>
                        </div>
                      )}
                    </Field>
                    {multi && fields.length > 1 ? (
                      <Button variant="quiet" aria-label={`Tirar o resíduo ${index + 1}`} onClick={() => remove(index)}>
                        <Trash2 size={18} aria-hidden="true" /> Tirar
                      </Button>
                    ) : (
                      <span />
                    )}
                  </div>
                );
              })}
              {erro('residuos') ? (
                <div className="field__error" role="alert">
                  <CircleAlert size={16} aria-hidden="true" />
                  <span>{erro('residuos')}</span>
                </div>
              ) : null}
              {multi && fields.length < MAX_RESIDUOS_POR_CTR ? (
                <div>
                  <Button variant="secondary" onClick={() => append({ classe: '', volume: '' })}>
                    <Plus size={18} aria-hidden="true" /> Adicionar outro resíduo
                  </Button>
                </div>
              ) : null}
            </div>

            {modo === 'pgrcc' ? (
              <Field label="Número do PGRCC" hint="Só números." error={erro('numeroPgrcc')}>
                {(c) => (
                  <input
                    {...c}
                    className="input input--data"
                    inputMode="numeric"
                    autoComplete="off"
                    {...register('numeroPgrcc', {
                      onChange: (e) => {
                        e.target.value = onlyDigits(e.target.value);
                      },
                    })}
                  />
                )}
              </Field>
            ) : null}

            {modo === 'local' ? (
              <fieldset className="fieldset">
                <legend className="fieldset__title" style={{ fontSize: 'var(--fs-md)' }}>
                  Onde a caçamba vai ficar?
                </legend>
                {LOCAIS_ESTACIONAMENTO.map((local) => (
                  <label className="choice" key={local}>
                    <input type="radio" value={local} {...register('localEstacionamento')} />
                    <span className="choice__text">
                      <span className="choice__title">{local}</span>
                    </span>
                  </label>
                ))}
                {erro('localEstacionamento') ? (
                  <div className="field__error" role="alert">
                    <CircleAlert size={16} aria-hidden="true" />
                    <span>{erro('localEstacionamento')}</span>
                  </div>
                ) : null}
              </fieldset>
            ) : null}
          </fieldset>

          <fieldset className="surface fieldset">
            <legend className="fieldset__title">Quem pediu a CTR?</legend>
            <label className="choice">
              <input type="radio" value="1" {...register('ggTipo')} />
              <span className="choice__text">
                <span className="choice__title">O gerador me pediu e eu estou registrando a CTR</span>
                <span className="choice__sub">É o caso de quem recebe o pedido do cliente e lança no RCC.</span>
              </span>
            </label>
            <label className="choice">
              <input type="radio" value="0" {...register('ggTipo')} />
              <span className="choice__text">
                <span className="choice__title">O gerador é quem está pedindo a CTR</span>
              </span>
            </label>
          </fieldset>

          <fieldset className="surface fieldset">
            <legend className="fieldset__title">Gerador do resíduo</legend>
            <div className="grid-2">
              <Field label="CPF ou CNPJ" error={erro('gerador.documento')}>
                {(c) => (
                  <input
                    {...c}
                    className="input input--data"
                    inputMode="text"
                    autoComplete="off"
                    {...register('gerador.documento', {
                      onChange: (e) => {
                        e.target.value = formatDocument(e.target.value);
                      },
                    })}
                  />
                )}
              </Field>
              <Field label="Nome ou razão social" optional error={erro('gerador.nome')}>
                {(c) => <input {...c} className="input" autoComplete="off" {...register('gerador.nome')} />}
              </Field>
              <Field label="E-mail" optional error={erro('gerador.email')}>
                {(c) => <input {...c} className="input" type="email" autoComplete="off" {...register('gerador.email')} />}
              </Field>
            </div>
            <AddressFields form={form} prefix="gerador.endereco" />
          </fieldset>

          <fieldset className="surface fieldset">
            <legend className="fieldset__title">Obra</legend>
            <label className="choice">
              <input type="checkbox" checked={mesmoEndereco} onChange={(e) => setMesmoEndereco(e.target.checked)} />
              <span className="choice__text">
                <span className="choice__title">A obra fica no mesmo endereço do gerador</span>
              </span>
            </label>
            {mesmoEndereco ? (
              <KvList items={[{ label: 'Endereço da obra', value: oneLineAddress({ cep: gCep, rua: gRua, numero: gNumero, complemento: gComplemento, bairro: gBairro, cidade: gCidade }) }]} />
            ) : (
              <AddressFields form={form} prefix="obra" />
            )}
            {mesmoEndereco && formState.errors.obra ? (
              <div className="field__error" role="alert">
                <CircleAlert size={16} aria-hidden="true" />
                <span>Confira o endereço do gerador acima: ele também é o endereço da obra.</span>
              </div>
            ) : null}
          </fieldset>

          <div className="form-actions">
            <Button type="submit" size="lg">
              Conferir os dados
            </Button>
            <Link to="/emitir" className="btn btn--quiet btn--lg">
              Cancelar
            </Link>
          </div>
        </>
      ) : null}
    </form>
  );
}

export const EmitirPage = ({ modo }: { modo: EmissaoModo }) => <EmitirFormulario key={modo} modo={modo} />;
