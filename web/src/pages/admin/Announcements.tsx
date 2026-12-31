import { Megaphone, Send, Trash2 } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { Badge, Button, Card, Empty, Field, Input, Loading, Notice, Page, Select, Textarea, useFeedback } from '../../components/ui';
import { api, type Announcement } from '../../lib/api';
import { dateTime, timeAgo } from '../../lib/format';
import { useAction, useApi } from '../../lib/hooks';

const SEVERITY = { info: ['Information', 'info'], warning: ['Important', 'warn'], critical: ['Urgent', 'danger'] } as const;

export default function Announcements() {
  const { data, error, reload } = useApi<Announcement[]>('/announcements', 30_000);
  const [severity, setSeverity] = useState('info');
  const { busy, error: failure, run } = useAction();
  const { confirm, toast } = useFeedback();
  const publish = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const target = e.currentTarget, form = new FormData(target);
    void run(async () => {
      if (severity === 'critical' && !await confirm({ title: 'Publish an urgent announcement?', text: 'It appears in red at the top of every page.', action: 'Publish', danger: true })) return;
      await api('/announcements', { json: { title: form.get('title'), body: form.get('body') || null, severity, audience: form.get('audience'), hours: Number(form.get('hours')) || null } });
      target.reset();
      setSeverity('info');
      toast('Published');
      reload();
    });
  };
  const remove = async (item: Announcement) => {
    if (await confirm({ title: `Remove “${item.title}”?`, action: 'Remove', danger: true })) await run(async () => { await api(`/announcements/${item.id}`, { method: 'DELETE' }); reload(); });
  };
  return (
    <Page title="Announcements" lead="Tell pilgrims or staff what they need to know. Important and urgent ones appear at the top of every page.">
      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[24rem_1fr]">
        <Card title="New announcement" icon={Megaphone}><form className="space-y-4" onSubmit={publish}>
          <Field label="Title"><Input name="title" required maxLength={120} placeholder="Gate 3 is closed until 6 PM" /></Field>
          <Field label="Details (optional)"><Textarea name="body" rows={3} maxLength={1000} /></Field>
          <div className="grid grid-cols-2 gap-3"><Field label="How important"><Select value={severity} onChange={(e) => setSeverity(e.target.value)} options={Object.entries(SEVERITY).map(([id, [name]]) => [id, name] as const)} /></Field>
            <Field label="For"><Select name="audience" options={[['everyone', 'Everyone'], ['staff', 'Staff only']]} /></Field></div>
          <Field label="Show for"><Select name="hours" defaultValue="24" options={[['1', '1 hour'], ['6', '6 hours'], ['24', '1 day'], ['72', '3 days'], ['168', '1 week'], ['', 'Until removed']]} /></Field>
          {failure && <Notice kind="error">{failure}</Notice>}
          <Button type="submit" busy={busy}><Send size={16} aria-hidden /> Publish</Button></form></Card>
        <Card title="Showing now">
          {error ? <Notice kind="error">{error}</Notice> : !data ? <Loading /> : data.length === 0 ? <Empty icon={Megaphone}>Nothing is published.</Empty>
            : <ul className="divide-y divide-line">{data.map((item) => (
                <li key={item.id} className="flex items-start gap-3 py-4 first:pt-0"><div className="flex-1 text-sm">
                  <p className="flex flex-wrap items-center gap-2"><b className="text-base">{item.title}</b><Badge tone={SEVERITY[item.severity][1]}>{SEVERITY[item.severity][0]}</Badge>{item.audience === 'staff' && <Badge>Staff only</Badge>}</p>
                  {item.body && <p className="mt-1">{item.body}</p>}
                  <p className="mt-1 text-muted"><span className="notranslate">{item.author}</span> · {timeAgo(item.created_at)} · {item.expires_at ? `until ${dateTime(item.expires_at)}` : 'until removed'}</p></div>
                  <Button variant="ghost" size="icon" aria-label={`Remove ${item.title}`} disabled={busy} onClick={() => void remove(item)}><Trash2 size={17} /></Button></li>))}</ul>}
        </Card>
      </div>
    </Page>);
}
