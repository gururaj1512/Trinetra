import { Bell as BellIcon, BellOff } from 'lucide-react';
import { Popover } from 'radix-ui';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../../lib/api';
import { timeAgo } from '../../lib/format';
import { useApi } from '../../lib/hooks';
import { Button, Empty } from '../ui';

export interface Message { id: number; title: string; body: string | null; link: string | null; read_at: string | null; created_at: string }

export default function Bell() {
  const [open, setOpen] = useState(false);
  const { data, reload } = useApi<{ unread: number; items: Message[] }>('/notifications', 30_000);
  const unread = data?.unread ?? 0;
  const change = (next: boolean) => {
    setOpen(next);
    if (!next && unread) void api('/notifications/read', { method: 'POST' }).then(reload, () => {});
  };
  return (
    <Popover.Root open={open} onOpenChange={change}>
      <Popover.Trigger asChild>
        <Button variant="ghost" size="icon" className="relative" aria-label={unread ? `Notifications, ${unread} new` : 'Notifications'}>
          <BellIcon size={20} />
          {unread > 0 && <span className="absolute top-1 right-1 grid min-w-4.5 place-items-center rounded-full bg-danger px-1 text-[11px] leading-4.5 font-bold text-white">{unread}</span>}
        </Button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content align="end" sideOffset={8} collisionPadding={12} className="z-50 w-80 max-w-[calc(100vw-1.5rem)] animate-enter rounded-2xl border border-line bg-surface p-3 text-ink shadow-xl">
          <h2 className="px-2 pb-2 text-lg">Notifications</h2>
          {!data?.items.length ? <Empty icon={BellOff}>News about your reports and requests appears here.</Empty>
            : <ul className="max-h-96 overflow-y-auto">{data.items.map((item) => (
                <li key={item.id}>
                  <Link to={item.link ?? '/account'} onClick={() => change(false)} className="flex gap-2.5 rounded-lg p-2 text-sm hover:bg-sunken">
                    <span className={`mt-1.5 size-2 shrink-0 rounded-full ${item.read_at ? 'bg-transparent' : 'bg-accent'}`} aria-label={item.read_at ? undefined : 'New'} />
                    <span className="min-w-0"><b className="font-semibold">{item.title}</b>{item.body && <span className="notranslate block text-muted">{item.body}</span>}
                      <span className="block text-xs text-muted">{timeAgo(item.created_at)}</span></span>
                  </Link>
                </li>))}</ul>}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>);
}
