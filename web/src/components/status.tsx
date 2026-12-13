import { CTR_STATUS, type CtrStatusCode, type CtrStatusTone } from '@shared/status';
import { Clock, CircleCheck, CircleX, HardHat, PackageX, TriangleAlert, Truck, type LucideIcon } from 'lucide-react';
import { sentenceCase } from '../lib/format';

/** Cada situação tem um ÍCONE e um TEXTO além da cor (acessível para daltonismo e sol forte). */
export const TONE_ICON: Record<CtrStatusTone, LucideIcon> = {
  pending: Clock,
  site: HardHat,
  transit: Truck,
  done: CircleCheck,
  warn: TriangleAlert,
  unfit: PackageX,
  refused: CircleX,
};

export function StatusIcon({ code, size = 16 }: { code: CtrStatusCode; size?: number }) {
  const Icon = TONE_ICON[CTR_STATUS[code].tone];
  return <Icon size={size} aria-hidden="true" />;
}

/**
 * Situação da CTR. `rccText` é o texto exato do RCC (mais detalhado que as 7 situações).
 * Sem grupo conhecido (busca por número com texto ambíguo), mostra só o texto do RCC.
 */
export function StatusChip({ code, rccText, compact }: { code: CtrStatusCode | null; rccText?: string | null; compact?: boolean }) {
  if (!code) {
    return <span className="chip chip--plain">{rccText?.trim() ? sentenceCase(rccText) : 'Situação não informada'}</span>;
  }
  const info = CTR_STATUS[code];
  const Icon = TONE_ICON[info.tone];
  const detalhe = rccText && rccText.trim() && rccText.trim().toLowerCase() !== info.label.toLowerCase() ? rccText.trim() : null;
  return (
    <span className={`chip chip--${info.tone}`} title={detalhe ? `${info.label} — texto do RCC: ${detalhe}` : info.label}>
      <Icon size={14} aria-hidden="true" />
      {compact ? info.short : detalhe ? sentenceCase(detalhe) : info.short}
    </span>
  );
}
