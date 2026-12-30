import { AlertTriangle, CheckCircle2, CircleAlert, Info, Loader2, OctagonAlert } from 'lucide-react';
import type { ReactNode } from 'react';
import type { Level } from '../lib/api';

export function Page({ title, lead, actions, children }:
  { title: string; lead?: ReactNode; actions?: ReactNode; children: ReactNode }) {
  return (
    <main id="main" className="mx-auto w-full max-w-6xl px-4 pt-8 pb-28 sm:px-6">
      <title>{`${title} · Trinetra`}</title>
      <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div className="max-w-2xl">
          <h1 className="text-2xl font-semibold sm:text-3xl">{title}</h1>
          {lead && <p className="mt-2 text-stone-600">{lead}</p>}
        </div>
        {actions}
      </div>
      {children}
    </main>
  );
}

export function Card({ title, aside, children, className = '' }:
  { title?: ReactNode; aside?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={`min-w-0 rounded-xl border border-saffron-100 bg-white p-5 shadow-sacred ${className}`}>
      {title && (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-lg font-semibold">{title}</h2>
          {aside && <div className="text-sm text-stone-600">{aside}</div>}
        </div>
      )}
      {children}
    </section>
  );
}

const NOTICES = {
  info: ['border-sky-200 bg-sky-50 text-sky-950', Info],
  success: ['border-green-200 bg-green-50 text-green-950', CheckCircle2],
  warning: ['border-amber-300 bg-amber-50 text-amber-950', AlertTriangle],
  error: ['border-red-200 bg-red-50 text-red-950', CircleAlert],
} as const;

export function Notice({ kind = 'info', children }: { kind?: keyof typeof NOTICES; children: ReactNode }) {
  const [style, Icon] = NOTICES[kind];
  return (
    <div role={kind === 'error' ? 'alert' : 'status'} className={`flex gap-3 rounded-lg border p-3 text-sm ${style}`}>
      <Icon size={18} className="mt-0.5 shrink-0" aria-hidden />
      <div className="min-w-0">{children}</div>
    </div>
  );
}

export const Loading = ({ label = 'Loading' }: { label?: string }) => (
  <p role="status" className="flex items-center justify-center gap-2 p-8 text-stone-600">
    <Loader2 size={18} className="animate-spin" aria-hidden /> {label}
  </p>
);

export const Empty = ({ children }: { children: ReactNode }) => (
  <p className="rounded-lg bg-stone-50 p-6 text-center text-sm text-stone-600">{children}</p>
);

export function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1 block text-sm font-medium">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-xs text-stone-600">{hint}</span>}
    </label>
  );
}

const LEVELS = {
  low: ['bg-green-50 text-green-900', CheckCircle2, 'Low'],
  moderate: ['bg-amber-50 text-amber-900', Info, 'Moderate'],
  high: ['bg-orange-100 text-orange-900', AlertTriangle, 'High'],
  critical: ['bg-red-100 text-red-900', OctagonAlert, 'Critical'],
} as const;

export function LevelBadge({ level }: { level: Level | null }) {
  if (!level) return <span className="text-sm text-stone-600">No reading</span>;
  const [style, Icon, text] = LEVELS[level];
  return (
    <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-sm font-medium ${style}`}>
      <Icon size={14} aria-hidden /> {text}
    </span>
  );
}

export const Tag = ({ children }: { children: ReactNode }) => (
  <span className="rounded-full bg-stone-100 px-2.5 py-0.5 text-xs font-medium text-stone-700">{children}</span>
);

export function Stat({ label, value, note }: { label: string; value: ReactNode; note?: ReactNode }) {
  return (
    <div className="rounded-xl border border-saffron-100 bg-white p-4 shadow-sacred">
      <p className="text-sm text-stone-600">{label}</p>
      <div className="mt-1 text-2xl font-semibold text-stone-900">{value}</div>
      {note && <p className="mt-1 text-xs text-stone-600">{note}</p>}
    </div>
  );
}

export function Tabs<T extends string>({ tabs, value, onChange }:
  { tabs: [T, string][]; value: T; onChange: (tab: T) => void }) {
  return (
    <div className="mb-6 flex gap-1 overflow-x-auto border-b border-stone-200">
      {tabs.map(([id, label]) => (
        <button key={id} type="button" aria-pressed={id === value} onClick={() => onChange(id)}
          className={`-mb-px whitespace-nowrap border-b-2 px-4 py-2.5 text-sm font-medium ${
            id === value ? 'border-saffron-700 text-saffron-800' : 'border-transparent text-stone-600 hover:text-stone-900'}`}>
          {label}
        </button>
      ))}
    </div>
  );
}
