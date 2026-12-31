import { X } from 'lucide-react';
import { AlertDialog, Dialog as RadixDialog, DropdownMenu, Tabs as RadixTabs, Toast } from 'radix-ui';
import { createContext, use, useCallback, useRef, useState, type ReactNode } from 'react';
import { cn } from '../../lib/cn';
import { Button } from './button';

const SHADE = 'fixed inset-0 z-50 bg-black/50';
const PANEL = 'fixed top-1/2 left-1/2 z-50 max-h-[90dvh] w-[calc(100%-2rem)] -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-2xl border border-line bg-surface p-6 shadow-2xl';

export function Dialog({ open, onOpenChange, title, description, children, wide }: {
  open: boolean; onOpenChange: (open: boolean) => void; title: string; description?: string; children: ReactNode; wide?: boolean;
}) {
  return (
    <RadixDialog.Root open={open} onOpenChange={onOpenChange}>
      <RadixDialog.Portal>
        <RadixDialog.Overlay className={SHADE} />
        <RadixDialog.Content className={cn(PANEL, wide ? 'max-w-2xl' : 'max-w-md')} {...(!description && { 'aria-describedby': undefined })}>
          <RadixDialog.Title className="pr-8 text-2xl leading-tight">{title}</RadixDialog.Title>
          {description && <RadixDialog.Description className="mt-1 text-sm text-muted">{description}</RadixDialog.Description>}
          <div className="mt-5">{children}</div>
          <RadixDialog.Close aria-label="Close" className="absolute top-5 right-5 rounded-lg p-1.5 text-muted hover:bg-sunken"><X size={18} /></RadixDialog.Close>
        </RadixDialog.Content>
      </RadixDialog.Portal>
    </RadixDialog.Root>);
}

/** A panel from the side, for navigation on small screens. */
export function Drawer({ open, onOpenChange, title, children }:
  { open: boolean; onOpenChange: (open: boolean) => void; title: string; children: ReactNode }) {
  return (
    <RadixDialog.Root open={open} onOpenChange={onOpenChange}>
      <RadixDialog.Portal>
        <RadixDialog.Overlay className={SHADE} />
        <RadixDialog.Content aria-describedby={undefined}
          className="fixed inset-y-0 left-0 z-50 w-72 max-w-[85vw] animate-slide overflow-y-auto border-r border-line bg-surface p-4">
          <div className="mb-3 flex items-center justify-between">
            <RadixDialog.Title className="notranslate text-xl">{title}</RadixDialog.Title>
            <RadixDialog.Close aria-label="Close menu" className="rounded-lg p-2 hover:bg-sunken"><X size={20} /></RadixDialog.Close>
          </div>
          {children}
        </RadixDialog.Content>
      </RadixDialog.Portal>
    </RadixDialog.Root>);
}

export function Menu({ trigger, children }: { trigger: ReactNode; children: ReactNode }) {
  return (
    <DropdownMenu.Root modal={false}>
      <DropdownMenu.Trigger asChild>{trigger}</DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content align="end" sideOffset={8}
          className="z-50 min-w-56 animate-enter rounded-xl border border-line bg-surface p-1.5 text-sm text-ink shadow-xl">{children}</DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>);
}
export function MenuItem({ onSelect, asChild, children }: { onSelect?: () => void; asChild?: boolean; children: ReactNode }) {
  return (
    <DropdownMenu.Item asChild={asChild} onSelect={onSelect}
      className="flex cursor-pointer items-center gap-2.5 rounded-lg px-3 py-2 outline-none data-[highlighted]:bg-sunken">{children}</DropdownMenu.Item>);
}
export const MenuLabel = ({ children }: { children: ReactNode }) => <DropdownMenu.Label className="px-3 py-2">{children}</DropdownMenu.Label>;
export const MenuLine = () => <DropdownMenu.Separator className="my-1 h-px bg-line" />;

export function Tabs<T extends string>({ tabs, value, onChange, children }:
  { tabs: readonly (readonly [T, string, number?])[]; value: T; onChange: (tab: T) => void; children: ReactNode }) {
  return (
    <RadixTabs.Root value={value} onValueChange={(next) => onChange(next as T)}>
      <RadixTabs.List className="scroll-hint mb-6 flex gap-1 overflow-x-auto rounded-xl p-1 sm:w-fit">
        {tabs.map(([id, label, count]) => (
          <RadixTabs.Trigger key={id} value={id}
            className="flex min-h-9 flex-1 items-center justify-center gap-2 rounded-lg px-2.5 text-[13px] font-medium whitespace-nowrap text-muted sm:px-4 sm:text-sm hover:text-ink data-[state=active]:bg-surface data-[state=active]:text-ink data-[state=active]:shadow-sm">
            {label}{count ? <span className="rounded-full bg-danger px-1.5 text-xs font-semibold text-white">{count}</span> : null}
          </RadixTabs.Trigger>))}
      </RadixTabs.List>
      <RadixTabs.Content value={value} className="outline-none">{children}</RadixTabs.Content>
    </RadixTabs.Root>);
}

interface Question { title: string; text?: string; action: string; danger?: boolean }
interface Feedback { toast: (text: string, kind?: 'success' | 'error') => void; confirm: (question: Question) => Promise<boolean> }
const Context = createContext<Feedback | null>(null);

/** Short messages and yes-or-no questions, available to every page. */
export function FeedbackProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<{ id: number; text: string; kind: string }[]>([]);
  const [question, setQuestion] = useState<Question | null>(null);
  const answer = useRef<(yes: boolean) => void>(() => {});
  const next = useRef(0);
  const toast = useCallback((text: string, kind = 'success') => setToasts((all) => [...all.slice(-2), { id: next.current++, text, kind }]), []);
  const confirm = useCallback((asked: Question) => new Promise<boolean>((resolve) => { answer.current = resolve; setQuestion(asked); }), []);
  const close = (yes: boolean) => { answer.current(yes); setQuestion(null); };
  return (
    <Context value={{ toast, confirm }}>
      <Toast.Provider duration={5000} swipeDirection="right">
        {children}
        {toasts.map(({ id, text, kind }) => (
          <Toast.Root key={id} onOpenChange={(open) => { if (!open) setToasts((all) => all.filter((t) => t.id !== id)); }}
            className={cn('flex animate-enter items-start gap-3 rounded-xl border-l-4 bg-ink p-4 text-sm text-canvas shadow-xl', kind === 'error' ? 'border-danger' : 'border-accent')}>
            <Toast.Description className="flex-1">{text}</Toast.Description>
            <Toast.Close aria-label="Dismiss"><X size={16} /></Toast.Close>
          </Toast.Root>))}
        <Toast.Viewport className="fixed right-4 bottom-20 z-[60] flex w-80 max-w-[calc(100vw-2rem)] flex-col gap-2 outline-none lg:bottom-4" />
      </Toast.Provider>
      <AlertDialog.Root open={question !== null} onOpenChange={(open) => { if (!open) close(false); }}>
        <AlertDialog.Portal>
          <AlertDialog.Overlay className={SHADE} />
          <AlertDialog.Content className={cn(PANEL, 'max-w-sm')}>
            <AlertDialog.Title className="text-xl leading-tight">{question?.title}</AlertDialog.Title>
            <AlertDialog.Description className="mt-2 text-sm text-muted">{question?.text}</AlertDialog.Description>
            <div className="mt-6 flex justify-end gap-2">
              <AlertDialog.Cancel asChild><Button variant="secondary">Go back</Button></AlertDialog.Cancel>
              <Button variant={question?.danger ? 'danger' : 'primary'} onClick={() => close(true)}>{question?.action}</Button>
            </div>
          </AlertDialog.Content>
        </AlertDialog.Portal>
      </AlertDialog.Root>
    </Context>);
}

export function useFeedback(): Feedback {
  const feedback = use(Context);
  if (!feedback) throw new Error('FeedbackProvider is missing');
  return feedback;
}
