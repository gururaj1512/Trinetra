import { AlertTriangle, CheckCircle2, CircleAlert, Inbox, Info, OctagonAlert, type LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import type { Level } from '../../lib/api';
import { cn } from '../../lib/cn';

export function Page({ title, lead, actions, children }:
  { title: string; lead?: ReactNode; actions?: ReactNode; children: ReactNode }) {
  return (
    <main id="main" className="mx-auto w-full max-w-7xl px-4 pt-7 pb-32 sm:px-6 lg:px-8">
      <title>{`${title} · Trinetra`}</title>
      <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div className="max-w-2xl">
          <h1 className="text-3xl leading-tight sm:text-4xl">{title}</h1>
          {lead && <p className="mt-1.5 text-muted">{lead}</p>}
        </div>
        {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
      </div>
      {children}
    </main>);
}

export function Card({ title, aside, icon: Icon, children, className }:
  { title?: ReactNode; aside?: ReactNode; icon?: LucideIcon; children: ReactNode; className?: string }) {
  return (
    <section className={cn('min-w-0 rounded-2xl border border-line bg-surface p-5 shadow-card', className)}>
      {title && (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
          <h2 className="flex items-center gap-2 text-xl leading-tight">{Icon && <Icon size={19} className="text-brand" aria-hidden />}{title}</h2>
          {aside && <div className="text-sm text-muted">{aside}</div>}
        </div>)}
      {children}
    </section>);
}

const NOTICES = {
  info: ['bg-info-soft text-info-ink', Info], success: ['bg-good-soft text-good-ink', CheckCircle2],
  warning: ['bg-warn-soft text-warn-ink', AlertTriangle], error: ['bg-danger-soft text-danger-ink', CircleAlert],
} as const;

export function Notice({ kind = 'info', children, className }:
  { kind?: keyof typeof NOTICES; children: ReactNode; className?: string }) {
  const [style, Icon] = NOTICES[kind];
  return (
    <div role={kind === 'error' ? 'alert' : 'status'} className={cn('flex gap-3 rounded-xl p-3.5 text-sm', style, className)}>
      <Icon size={18} className="mt-0.5 shrink-0" aria-hidden /><div className="min-w-0 flex-1">{children}</div>
    </div>);
}

/** Grey blocks in the shape of the content that is on its way. */
export function Loading({ rows = 3, label = 'Loading' }: { rows?: number; label?: string }) {
  return (
    <div role="status" aria-label={label} className="animate-pulse space-y-3 py-1">
      {Array.from({ length: rows }, (_, i) => <div key={i} className="h-14 rounded-xl bg-sunken" style={{ opacity: 1 - i * 0.25 }} />)}
    </div>);
}

export function Empty({ icon: Icon = Inbox, title, children, action }:
  { icon?: LucideIcon; title?: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="grid justify-items-center gap-1 rounded-xl border border-dashed border-line-strong px-6 py-8 text-center">
      <Icon size={26} className="mb-1 text-muted" aria-hidden />
      {title && <p className="font-semibold">{title}</p>}
      {children && <div className="max-w-md text-sm text-muted">{children}</div>}
      {action && <div className="mt-3">{action}</div>}
    </div>);
}

const TONES = {
  neutral: 'bg-sunken text-muted', brand: 'bg-brand-soft text-brand', good: 'bg-good-soft text-good-ink',
  warn: 'bg-warn-soft text-warn-ink', danger: 'bg-danger-soft text-danger-ink', info: 'bg-info-soft text-info-ink',
} as const;
export type Tone = keyof typeof TONES;

export function Badge({ tone = 'neutral', icon: Icon, className, children }: { tone?: Tone; icon?: LucideIcon; className?: string; children: ReactNode }) {
  return (
    <span className={cn('inline-flex h-fit w-fit shrink-0 items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold whitespace-nowrap', TONES[tone], className)}>
      {Icon && <Icon size={13} aria-hidden />}{children}
    </span>);
}

const LEVELS: Record<Level, [Tone, LucideIcon, string]> = {
  low: ['good', CheckCircle2, 'Low'], moderate: ['warn', Info, 'Moderate'], high: ['warn', AlertTriangle, 'High'],
  critical: ['danger', OctagonAlert, 'Critical'],
};

export function LevelBadge({ level }: { level: Level | null }) {
  if (!level) return <Badge>No reading</Badge>;
  const [tone, icon, text] = LEVELS[level];
  return <Badge tone={tone} icon={icon}>{text}</Badge>;
}

export function Stat({ label, value, note, icon: Icon, tone = 'brand' }:
  { label: string; value: ReactNode; note?: ReactNode; icon?: LucideIcon; tone?: Tone }) {
  return (
    <div className="flex items-start gap-3 rounded-2xl border border-line bg-surface p-4 shadow-card">
      {Icon && <span className={cn('grid size-10 shrink-0 place-items-center rounded-xl max-sm:hidden', TONES[tone])}><Icon size={20} aria-hidden /></span>}
      <div className="min-w-0">
        <p className="text-sm text-muted">{label}</p>
        <div className="font-display text-2xl font-semibold">{value}</div>
        {note && <p className="text-xs text-muted">{note}</p>}
      </div>
    </div>);
}

export function Avatar({ name, className }: { name: string; className?: string }) {
  const letters = name.split(/\s+/).slice(0, 2).map((part) => part[0]).join('').toUpperCase();
  return <span aria-hidden className={cn('notranslate grid size-9 shrink-0 place-items-center rounded-full bg-brand-soft text-sm font-semibold text-brand', className)}>{letters}</span>;
}

/** Name and value pairs. Empty values are left out. */
export function Facts({ items }: { items: [string, ReactNode][] }) {
  return (
    <dl className="notranslate grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm">
      {items.filter(([, value]) => value !== null && value !== undefined && value !== '').map(([name, value]) => (
        <div key={name} className="contents"><dt className="text-muted">{name}</dt><dd className="min-w-0 break-words">{value}</dd></div>))}
    </dl>);
}

export function Table({ head, children }: { head: string[]; children: ReactNode }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-left text-sm [&_td]:py-2.5 [&_td]:pr-4 [&_tbody_tr]:border-t [&_tbody_tr]:border-line [&_th]:pr-4 [&_th]:pb-2">
        <thead className="text-muted"><tr>{head.map((name) => <th key={name} className="font-medium">{name}</th>)}</tr></thead>
        <tbody>{children}</tbody>
      </table>
    </div>);
}
