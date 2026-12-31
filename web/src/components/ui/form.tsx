import { createContext, useContext, useId, type ComponentProps, type ReactNode } from 'react';
import { cn } from '../../lib/cn';

const FieldIds = createContext<{ id?: string; 'aria-describedby'?: string }>({});

/** A label, one control and an optional hint, tied together for screen readers. */
export function Field({ label, hint, children }: { label: string; hint?: ReactNode; children: ReactNode }) {
  const id = useId();
  return (
    <div>
      <label htmlFor={id} className="mb-1 block text-sm font-medium">{label}</label>
      <FieldIds value={{ id, 'aria-describedby': hint ? `${id}-hint` : undefined }}>{children}</FieldIds>
      {hint && <p id={`${id}-hint`} className="mt-1 text-xs text-muted">{hint}</p>}
    </div>);
}

export const Input = ({ className, ...props }: ComponentProps<'input'>) => <input {...useContext(FieldIds)} className={cn('field', className)} {...props} />;
export const Textarea = ({ className, ...props }: ComponentProps<'textarea'>) => <textarea {...useContext(FieldIds)} className={cn('field', className)} {...props} />;

export function Select({ options, className, ...props }: ComponentProps<'select'> & { options: readonly (readonly [string, string])[] }) {
  return <select {...useContext(FieldIds)} className={cn('field', className)} {...props}>{options.map(([value, text]) => <option key={value} value={value}>{text}</option>)}</select>;
}

export function Checkbox({ label, hint, ...props }: Omit<ComponentProps<'input'>, 'type'> & { label: ReactNode; hint?: string }) {
  return (
    <label className="flex cursor-pointer gap-3 text-sm">
      <input type="checkbox" className="mt-0.5 size-4 shrink-0 accent-brand" {...props} />
      <span>{label}{hint && <span className="block text-xs text-muted">{hint}</span>}</span>
    </label>);
}

/** Filter buttons where any number can be on. */
export function Chip({ active, children, ...props }: ComponentProps<'button'> & { active: boolean }) {
  return (
    <button type="button" aria-pressed={active} {...props}
      className={cn('inline-flex min-h-9 items-center gap-1.5 rounded-full border px-3 text-sm font-medium transition-colors',
        active ? 'border-brand bg-brand text-on-brand' : 'border-line-strong bg-surface hover:bg-sunken')}>{children}</button>);
}
