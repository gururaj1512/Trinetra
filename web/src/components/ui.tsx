import { AlertTriangle, CheckCircle2, Info, Loader2, OctagonAlert, type LucideIcon } from 'lucide-react';
import { useState, type ButtonHTMLAttributes, type ReactNode } from 'react';
import { messageOf } from '../lib/api.ts';
import { useI18n } from '../lib/i18n.tsx';

const LOOKS = {
  primary: 'bg-saffron-700 text-white hover:bg-saffron-800',
  plain: 'border border-stone-300 bg-white text-stone-800 hover:border-saffron-600 hover:text-saffron-800',
  danger: 'bg-red-700 text-white hover:bg-red-800',
  quiet: 'text-saffron-800 hover:bg-saffron-50',
};

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  look?: keyof typeof LOOKS;
  busy?: boolean;
}

export function buttonClass(look: keyof typeof LOOKS = 'primary') {
  return `inline-flex min-h-11 items-center justify-center gap-2 rounded-lg px-4 py-2 text-sm font-semibold transition-colors disabled:opacity-50 ${LOOKS[look]}`;
}

export function Button({ look = 'primary', busy, children, className = '', disabled, ...rest }: ButtonProps) {
  return (
    <button type="button" {...rest} disabled={disabled || busy} className={`${buttonClass(look)} ${className}`}>
      {busy && <Loader2 className="size-4 animate-spin" aria-hidden />}
      {children}
    </button>
  );
}

/** Runs an action once at a time and keeps its error for display. */
export function useAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const run = async (action: () => Promise<unknown>) => {
    setBusy(true);
    setError('');
    try {
      await action();
      return true;
    } catch (problem) {
      setError(messageOf(problem));
      return false;
    } finally {
      setBusy(false);
    }
  };
  return { busy, error, setError, run };
}

const TONES = {
  good: { look: 'border-green-200 bg-green-50 text-green-900', icon: CheckCircle2 },
  info: { look: 'border-sky-200 bg-sky-50 text-sky-950', icon: Info },
  warning: { look: 'border-amber-300 bg-amber-50 text-amber-950', icon: AlertTriangle },
  serious: { look: 'border-orange-300 bg-orange-100 text-orange-950', icon: AlertTriangle },
  critical: { look: 'border-red-300 bg-red-50 text-red-900', icon: OctagonAlert },
  neutral: { look: 'border-stone-200 bg-stone-100 text-stone-700', icon: null },
} satisfies Record<string, { look: string; icon: LucideIcon | null }>;
export type Tone = keyof typeof TONES;

const LEVEL_TONE: Record<string, Tone> = {
  low: 'good',
  moderate: 'warning',
  high: 'serious',
  critical: 'critical',
  severe: 'critical',
};

export function Badge({ tone = 'neutral', children }: { tone?: Tone; children: ReactNode }) {
  const { look, icon: Icon } = TONES[tone];
  return (
    <span className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-semibold ${look}`}>
      {Icon && <Icon className="size-3.5" aria-hidden />}
      {children}
    </span>
  );
}

export function LevelBadge({ level }: { level: string | null }) {
  const { t } = useI18n();
  return <Badge tone={level ? LEVEL_TONE[level] : 'neutral'}>{t(level ?? 'not measured')}</Badge>;
}

export function Note({ tone = 'info', children }: { tone?: Tone; children: ReactNode }) {
  const { look, icon: Icon } = TONES[tone];
  return (
    <div role={tone === 'critical' ? 'alert' : 'status'} className={`flex gap-2 rounded-xl border p-3 text-sm ${look}`}>
      {Icon && <Icon className="mt-0.5 size-4 shrink-0" aria-hidden />}
      <div>{children}</div>
    </div>
  );
}

export const ErrorNote = ({ message }: { message?: string }) =>
  message ? <Note tone="critical">{message}</Note> : null;

export function Loading() {
  const { t } = useI18n();
  return (
    <p className="flex items-center gap-2 py-8 text-stone-600" role="status">
      <Loader2 className="size-5 animate-spin" aria-hidden /> {t('Loading')}
    </p>
  );
}

export const Empty = ({ children }: { children: ReactNode }) => (
  <p className="rounded-xl border border-dashed border-stone-300 p-6 text-center text-stone-600">{children}</p>
);

export function Page({ title, intro, actions, children }: {
  title: string;
  intro?: string;
  actions?: ReactNode;
  children: ReactNode;
}) {
  return (
    <main className="mx-auto w-full max-w-6xl px-4 py-6 sm:px-6 sm:py-8">
      <title>{`${title} | Trinetra`}</title>
      <div className="mb-6 flex flex-wrap items-start justify-between gap-4">
        <div className="max-w-2xl">
          <h1 className="text-2xl sm:text-3xl">{title}</h1>
          {intro && <p className="mt-1 text-stone-600">{intro}</p>}
        </div>
        {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
      </div>
      {children}
    </main>
  );
}

export function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1 block text-sm font-medium text-stone-800">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-sm text-stone-600">{hint}</span>}
    </label>
  );
}

export function Tabs<T extends string>({ value, onChange, items }: {
  value: T;
  onChange: (value: T) => void;
  items: [T, string][];
}) {
  return (
    <div className="mb-5 flex gap-1 overflow-x-auto rounded-xl bg-saffron-100 p-1" role="group">
      {items.map(([id, label]) => (
        <button
          key={id}
          type="button"
          aria-pressed={value === id}
          onClick={() => onChange(id)}
          className={`min-h-10 flex-1 rounded-lg px-4 text-sm font-semibold whitespace-nowrap ${
            value === id ? 'bg-white text-saffron-800 shadow-sm' : 'text-stone-700 hover:text-saffron-800'
          }`}
        >
          {label}
        </button>
      ))}
    </div>
  );
}
