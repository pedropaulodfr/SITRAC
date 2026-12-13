import { enviarBasculanteSchema, enviarCacambaSchema, LOCAIS_ESTACIONAMENTO, retirarCacambaSchema } from '@shared/contracts';
import { brDateToIso, isoDateToBr, normalizePlate, onlyDigits, todayBr } from '@shared/validators';
import { CircleAlert } from 'lucide-react';
import { useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { useSearchParams } from 'react-router';
import type { ZodType } from 'zod';
import { useReferencias } from '../api/hooks';
import { Combobox } from '../components/combobox';
import { BackLink, Button, ErrorNotice, Field, LinkButton, Notice, PageHead, SkeletonRows } from '../components/ui';
import { OperationResult, ReviewScreen, type ReviewGroup } from '../components/write';
import { formatCtrInput, formatPlateInput } from '../lib/format';
import { useFocusHeadingOnChange } from '../lib/focus';
import { zodFormResolver } from '../lib/forms';
import { useTitle } from '../lib/title';
import { useWriteFlow } from '../lib/write-flow';

type Kind = 'enviar' | 'enviar-local' | 'retirar' | 'basculante';

/** O formulário guarda texto (o que foi digitado). Os nomes dos campos são os mesmos do contrato com o servidor. */
interface OpForm {
  numeroCtr: string;
  dataEnvio: string;
  dataRetirada: string;
  placa: string;
  identificacaoCacamba: string;
  localEstacionamento: string;
  destino: string;
}

// Com o local informado o envio usa outro método do RCC, e ali o local é obrigatório.
const enviarComLocalSchema = enviarCacambaSchema.refine((v) => Boolean(v.localEstacionamento), {
  path: ['localEstacionamento'],
  message: 'Escolha onde a caçamba vai ficar',
});
const retirarFormSchema = retirarCacambaSchema.omit({ confirmado: true });

interface KindConfig {
  title: string;
  sub: string;
  path: string;
  dateField: 'dataEnvio' | 'dataRetirada';
  dateLabel: string;
  reviewGroup: string;
  showCacamba: boolean;
  showLocal: boolean;
  showDestino: boolean;
  needsConfirm: boolean;
  confirmLabel: string;
  resultTitle: string;
  another: string;
  schema: ZodType;
}

const CONFIG: Record<Kind, KindConfig> = {
  enviar: {
    title: 'Enviar caçamba para a obra',
    sub: 'Informe a CTR, a placa do caminhão e o número da caçamba.',
    path: '/api/ctrs/enviar-cacamba',
    dateField: 'dataEnvio',
    dateLabel: 'Data do envio',
    reviewGroup: 'Envio',
    showCacamba: true,
    showLocal: false,
    showDestino: false,
    needsConfirm: false,
    confirmLabel: 'Enviar ao RCC',
    resultTitle: 'Caçamba enviada',
    another: 'Enviar outra caçamba',
    schema: enviarCacambaSchema,
  },
  'enviar-local': {
    title: 'Enviar caçamba informando o local',
    sub: 'O mesmo envio, dizendo se a caçamba fica na via pública ou no canteiro de obra.',
    path: '/api/ctrs/enviar-cacamba',
    dateField: 'dataEnvio',
    dateLabel: 'Data do envio',
    reviewGroup: 'Envio',
    showCacamba: true,
    showLocal: true,
    showDestino: false,
    needsConfirm: false,
    confirmLabel: 'Enviar ao RCC',
    resultTitle: 'Caçamba enviada',
    another: 'Enviar outra caçamba',
    schema: enviarComLocalSchema,
  },
  basculante: {
    title: 'Enviar caminhão basculante',
    sub: 'Para entregas que vão direto ao destino, sem caçamba.',
    path: '/api/ctrs/enviar-basculante',
    dateField: 'dataEnvio',
    dateLabel: 'Data do envio',
    reviewGroup: 'Envio',
    showCacamba: false,
    showLocal: false,
    showDestino: true,
    needsConfirm: false,
    confirmLabel: 'Enviar ao RCC',
    resultTitle: 'Basculante enviado',
    another: 'Enviar outro basculante',
    schema: enviarBasculanteSchema,
  },
  retirar: {
    title: 'Retirar caçamba da obra',
    sub: 'Registre a retirada da caçamba e o destino final do resíduo.',
    path: '/api/ctrs/retirar-cacamba',
    dateField: 'dataRetirada',
    dateLabel: 'Data da retirada',
    reviewGroup: 'Retirada',
    showCacamba: false,
    showLocal: false,
    showDestino: true,
    needsConfirm: true,
    confirmLabel: 'Retirar a caçamba no RCC',
    resultTitle: 'Retirada registrada',
    another: 'Registrar outra retirada',
    schema: retirarFormSchema,
  },
};

function toPayload(kind: Kind, form: OpForm, confirmado = false): unknown {
  const base = { numeroCtr: form.numeroCtr.trim(), placa: normalizePlate(form.placa) };
  switch (kind) {
    case 'enviar':
    case 'enviar-local':
      return {
        ...base,
        dataEnvio: isoDateToBr(form.dataEnvio),
        identificacaoCacamba: form.identificacaoCacamba.trim(),
        ...(form.localEstacionamento ? { localEstacionamento: form.localEstacionamento } : {}),
      };
    case 'basculante':
      return { ...base, dataEnvio: isoDateToBr(form.dataEnvio), destino: Number(form.destino) };
    case 'retirar':
      return { ...base, dataRetirada: isoDateToBr(form.dataRetirada), destino: Number(form.destino), ...(confirmado ? { confirmado: true } : {}) };
  }
}

function CacambaOperation({ kind }: { kind: Kind }) {
  const cfg = CONFIG[kind];
  useTitle(cfg.title);
  const [params] = useSearchParams();
  const refs = useReferencias();
  const [confirmado, setConfirmado] = useState(false);

  const defaults: OpForm = {
    numeroCtr: formatCtrInput(params.get('ctr') ?? ''),
    dataEnvio: brDateToIso(todayBr()),
    dataRetirada: brDateToIso(todayBr()),
    placa: '',
    identificacaoCacamba: '',
    localEstacionamento: '',
    destino: '',
  };
  const form = useForm<OpForm>({ defaultValues: defaults, resolver: zodFormResolver<OpForm>(cfg.schema, (f) => toPayload(kind, f)) });
  const { register, control, formState } = form;
  const errors = formState.errors;
  const flow = useWriteFlow<OpForm>(cfg.path, form.setError);
  useFocusHeadingOnChange(flow.step);

  const precisaDestino = cfg.showDestino;
  const destinoPronto = !precisaDestino || (refs.data !== undefined && refs.data.destinacoes.length > 0);

  if (flow.step === 'done' && flow.result) {
    const numero = flow.result.numeroCtr ?? form.getValues('numeroCtr');
    return (
      <OperationResult
        title={cfg.resultTitle}
        result={flow.result}
        actions={
          <>
            <LinkButton to={`/ctrs/${encodeURIComponent(numero)}`}>Ver a CTR</LinkButton>
            <Button
              variant="secondary"
              onClick={() => {
                flow.restart();
                form.reset({ ...defaults, numeroCtr: '' });
                setConfirmado(false);
              }}
            >
              {cfg.another}
            </Button>
          </>
        }
      />
    );
  }

  if (flow.step === 'review') {
    const values = form.getValues();
    const destino = refs.data?.destinacoes.find((d) => d.codigo === values.destino)?.descricao;
    const groups: ReviewGroup[] = [
      { title: 'CTR', items: [{ label: 'Número da CTR', value: values.numeroCtr, mono: true }] },
      {
        title: cfg.reviewGroup,
        items: [
          { label: cfg.dateLabel, value: isoDateToBr(values[cfg.dateField]) },
          { label: 'Placa do veículo', value: normalizePlate(values.placa), mono: true },
          ...(cfg.showCacamba ? [{ label: 'Número da caçamba', value: values.identificacaoCacamba, mono: true }] : []),
          ...(cfg.showLocal ? [{ label: 'Onde a caçamba fica', value: values.localEstacionamento }] : []),
          ...(cfg.showDestino ? [{ label: 'Destino final', value: destino ?? values.destino }] : []),
        ],
      },
    ];
    return (
      <ReviewScreen
        groups={groups}
        confirmLabel={cfg.confirmLabel}
        confirmDisabled={cfg.needsConfirm && !confirmado}
        pending={flow.pending}
        error={flow.error}
        uncertain={flow.uncertain}
        onBack={() => flow.setStep('form')}
        onConfirm={() => flow.send(toPayload(kind, values, confirmado))}
        onSendAnyway={() => flow.sendAnyway(toPayload(kind, values, confirmado))}
        extra={
          cfg.needsConfirm ? (
            <div className="stack">
              <Notice kind="warn" title="A retirada é registrada no RCC na hora">
                Confira o número da CTR, a placa e o destino antes de continuar.
              </Notice>
              <label className="choice">
                <input type="checkbox" checked={confirmado} onChange={(e) => setConfirmado(e.target.checked)} />
                <span className="choice__text">
                  <span className="choice__title">Conferi os dados e quero retirar esta caçamba</span>
                </span>
              </label>
            </div>
          ) : null
        }
      />
    );
  }

  const erro = (campo: keyof OpForm): string | undefined => errors[campo]?.message;

  return (
    <form className="page page--form stack stack--lg" onSubmit={form.handleSubmit(() => flow.setStep('review'))} noValidate>
      <BackLink to="/cacambas">Caçambas</BackLink>
      <PageHead title={cfg.title} sub={cfg.sub} />

      {flow.error ? <ErrorNotice error={flow.error} /> : null}

      <div className="surface stack stack--lg">
        <Field label="Número da CTR" hint="Duas letras, hífen e números. Exemplo: AB-12345678" error={erro('numeroCtr')}>
          {(c) => (
            <input
              {...c}
              className="input input--data"
              autoCapitalize="characters"
              autoComplete="off"
              spellCheck={false}
              {...register('numeroCtr', {
                onChange: (e) => {
                  e.target.value = formatCtrInput(e.target.value);
                },
              })}
            />
          )}
        </Field>

        <div className="grid-2">
          <Field label={cfg.dateLabel} hint="Escolha no calendário ou digite dd/mm/aaaa." error={erro(cfg.dateField)}>
            {(c) => <input {...c} className="input" type="date" {...register(cfg.dateField)} />}
          </Field>
          <Field label="Placa do veículo" hint="Exemplo: ABC-1234 ou ABC-1D23" error={erro('placa')}>
            {(c) => (
              <input
                {...c}
                className="input input--plate"
                autoCapitalize="characters"
                autoComplete="off"
                spellCheck={false}
                maxLength={8}
                {...register('placa', {
                  onChange: (e) => {
                    e.target.value = formatPlateInput(e.target.value);
                  },
                })}
              />
            )}
          </Field>
        </div>

        {cfg.showCacamba ? (
          <Field
            label="Número da caçamba"
            hint={kind === 'enviar-local' ? 'Só números, até 5 dígitos.' : 'Só números.'}
            error={erro('identificacaoCacamba')}
          >
            {(c) => (
              <input
                {...c}
                className="input input--data"
                inputMode="numeric"
                autoComplete="off"
                maxLength={kind === 'enviar-local' ? 5 : 9}
                {...register('identificacaoCacamba', {
                  onChange: (e) => {
                    e.target.value = onlyDigits(e.target.value).slice(0, kind === 'enviar-local' ? 5 : 9);
                  },
                })}
              />
            )}
          </Field>
        ) : null}

        {cfg.showLocal ? (
          <fieldset className="fieldset">
            <legend className="fieldset__title">Onde a caçamba vai ficar?</legend>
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

        {precisaDestino ? (
          refs.isPending ? (
            <SkeletonRows rows={1} />
          ) : refs.isError ? (
            <ErrorNotice error={refs.error} onRetry={() => void refs.refetch()} retrying={refs.isFetching} />
          ) : (
            <Field label="Destino final do resíduo" hint="Digite parte do nome ou do CNPJ para procurar." error={erro('destino')}>
              {(c) => (
                <Controller
                  name="destino"
                  control={control}
                  render={({ field }) => <Combobox control={c} options={refs.data.destinacoes} value={field.value} onChange={field.onChange} placeholder="Escolha o destino" />}
                />
              )}
            </Field>
          )
        ) : null}
      </div>

      <div className="form-actions">
        <Button type="submit" size="lg" disabled={!destinoPronto}>
          Conferir os dados
        </Button>
        <LinkButton to="/cacambas" variant="quiet" size="lg">
          Cancelar
        </LinkButton>
      </div>
    </form>
  );
}

export const EnviarCacambaPage = ({ comLocal }: { comLocal: boolean }) => <CacambaOperation key={comLocal ? 'local' : 'simples'} kind={comLocal ? 'enviar-local' : 'enviar'} />;
export const RetirarCacambaPage = () => <CacambaOperation key="retirar" kind="retirar" />;
export const EnviarBasculantePage = () => <CacambaOperation key="basculante" kind="basculante" />;
