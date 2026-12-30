import { Check } from 'lucide-react';
import { useI18n } from '../lib/i18n.tsx';
import { STATUS_TEXT } from '../lib/medical.ts';
import type { RequestStatus } from '../lib/types.ts';

const STEPS: RequestStatus[] = ['pending', 'assigned', 'en_route', 'arrived'];

export function StatusSteps({ status }: { status: RequestStatus }) {
  const { t } = useI18n();
  const at = STEPS.indexOf(status);
  return (
    <ol className="space-y-2" aria-label={t('Progress')}>
      {STEPS.map((step, i) => (
        <li key={step} aria-current={i === at ? 'step' : undefined} className={`flex items-center gap-3 ${i > at ? 'text-stone-500' : 'font-semibold'}`}>
          <span
            className={`grid size-7 place-items-center rounded-full border-2 text-xs ${
              i <= at ? 'border-saffron-700 bg-saffron-700 text-white' : 'border-stone-300'
            }`}
          >
            {i <= at ? <Check className="size-4" aria-hidden /> : i + 1}
          </span>
          {t(STATUS_TEXT[step])}
        </li>
      ))}
    </ol>
  );
}
