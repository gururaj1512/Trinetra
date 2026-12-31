import { Megaphone, X } from 'lucide-react';
import type { Announcement } from '../../lib/api';
import { cn } from '../../lib/cn';
import { useApi, useStored } from '../../lib/hooks';

/** The most important current message on every page, until the visitor closes it. */
export default function AnnouncementBar() {
  const { data } = useApi<Announcement[]>('/announcements', 60_000);
  const [closed, setClosed] = useStored<number[]>('closed-announcements', []);
  const shown = data?.find((item) => item.severity !== 'info' && !closed.includes(item.id));
  if (!shown) return null;
  return (
    <div role={shown.severity === 'critical' ? 'alert' : 'status'}
      className={cn('flex items-start gap-3 px-4 py-2.5 text-sm sm:px-6 lg:px-8', shown.severity === 'critical' ? 'bg-danger text-white dark:text-[#2a0507]' : 'bg-accent-soft text-accent-ink')}>
      <Megaphone size={18} className="mt-0.5 shrink-0" aria-hidden />
      <p className="flex-1"><b>{shown.title}</b>{shown.body && <span className="block sm:ml-2 sm:inline">{shown.body}</span>}</p>
      <button type="button" aria-label="Close this announcement" onClick={() => setClosed([...closed.slice(-50), shown.id])}><X size={18} /></button>
    </div>);
}
