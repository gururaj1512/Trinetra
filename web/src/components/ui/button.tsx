import { cva, type VariantProps } from 'class-variance-authority';
import { Loader2 } from 'lucide-react';
import { Slot } from 'radix-ui';
import type { ComponentProps } from 'react';
import { cn } from '../../lib/cn';

const button = cva(
  'inline-flex shrink-0 items-center justify-center gap-2 rounded-lg font-semibold whitespace-nowrap transition-colors disabled:cursor-not-allowed disabled:opacity-55',
  {
    variants: {
      variant: {
        primary: 'bg-brand text-on-brand hover:bg-brand-strong',
        secondary: 'border border-line-strong bg-surface text-ink hover:bg-sunken',
        soft: 'bg-brand-soft text-brand hover:brightness-95 dark:hover:brightness-125',
        ghost: 'text-ink hover:bg-sunken',
        danger: 'bg-danger text-white hover:bg-danger-strong dark:text-[#2a0507]',
        accent: 'bg-accent text-[#2b1a00] hover:brightness-105',
      },
      size: { sm: 'min-h-9 px-3 text-sm', md: 'min-h-10 px-4 text-sm', lg: 'min-h-12 px-5 text-base', icon: 'size-10' },
    },
    defaultVariants: { variant: 'primary', size: 'md' },
  });

interface Props extends ComponentProps<'button'>, VariantProps<typeof button> {
  /** Style the single child, such as a link, as a button. */
  asChild?: boolean;
  busy?: boolean;
}

export function Button({ asChild, busy, variant, size, className, children, disabled, type = 'button', ...props }: Props) {
  const style = cn(button({ variant, size }), className);
  if (asChild) return <Slot.Root className={style} {...props}>{children}</Slot.Root>;
  return (
    <button type={type} disabled={disabled || busy} aria-busy={busy || undefined} className={style} {...props}>
      {busy && <Loader2 size={16} className="animate-spin" aria-hidden />}{children}
    </button>);
}
