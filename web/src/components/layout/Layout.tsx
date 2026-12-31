import { Bot, ChevronDown, LogIn, LogOut, Menu as MenuIcon, Mic, Moon, Settings, Siren, Sun, X } from 'lucide-react';
import { Suspense, useEffect, useState } from 'react';
import { Link, Outlet, useLocation, useNavigate } from 'react-router-dom';
import om from '../../assets/om.webp';
import type { Announcement } from '../../lib/api';
import { cn } from '../../lib/cn';
import { matchCommand } from '../../lib/commands';
import { useApi, useEvent } from '../../lib/hooks';
import { ROLE_HOME, ROLE_NAMES } from '../../lib/labels';
import { HOME, isStaff, MINE, PUBLIC_ITEMS, workGroups, type NavGroup, type NavItem } from '../../lib/navigation';
import { useSession } from '../../lib/session';
import { canListen, listen } from '../../lib/speech';
import { useTheme } from '../../lib/theme';
import TeamCalls from '../calls/TeamCalls';
import { Avatar, Button, Drawer, Loading, Menu, MenuItem, MenuLabel, MenuLine } from '../ui';
import AnnouncementBar from './Announcements';
import Assistant from './Assistant';
import Bell from './Bell';
import LanguageMenu from './LanguageMenu';

function useCurrent() {
  const { pathname, search } = useLocation();
  // "People search" is a tab of Lost & Found, so only one of the two entries may light up.
  return (to: string) => (to.includes('?') ? (pathname + search).startsWith(to) : to === pathname && !search.startsWith('?tab=review'));
}

function SideLinks({ groups, close }: { groups: NavGroup[]; close?: () => void }) {
  const current = useCurrent();
  return groups.map((group) => (
    <div key={group.title} className="mb-5">
      <p className="mb-1 px-3 text-xs font-medium text-muted">{group.title}</p>
      {group.items.map(({ to, text, icon: Icon }) => (
        <Link key={to} to={to} onClick={close} aria-current={current(to) ? 'page' : undefined}
          className={cn('flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium', current(to) ? 'bg-brand-soft text-brand' : 'hover:bg-sunken')}>
          <Icon size={18} aria-hidden /> {text}</Link>))}
    </div>));
}

export default function Layout() {
  const [drawer, setDrawer] = useState(false);
  const [chat, setChat] = useState(false);
  const [voice, setVoice] = useState<string | null>(null);
  const { user, ready, signOut } = useSession();
  const { dark, toggle } = useTheme();
  const { demo } = useEvent();
  const navigate = useNavigate();
  const current = useCurrent();
  const staff = isStaff(user);
  const announcements = useApi<Announcement[]>('/announcements', 60_000);
  // Waits a moment for the bar above the page, so that the page does not jump. Never longer, SOS must open on a bad connection.
  const [waited, setWaited] = useState(false);
  useEffect(() => { const timer = window.setTimeout(() => setWaited(true), 500); return () => window.clearTimeout(timer); }, []);
  const steady = waited || Boolean(announcements.data ?? announcements.error);
  const work = workGroups(user);
  const groups: NavGroup[] = [...work, { title: staff ? 'What pilgrims see' : 'Explore', items: [HOME, ...PUBLIC_ITEMS.filter(({ to }) => !work.some((g) => g.items.some((item) => item.to === to)))] }, ...(user ? [{ title: 'You', items: [MINE] }] : [])];
  const quick: NavItem[] = staff ? work.flatMap((g) => g.items).slice(0, 3) : [HOME, PUBLIC_ITEMS[1], PUBLIC_ITEMS[0]];

  const command = async () => {
    setVoice('Listening. Say a page, such as "map" or "lost and found".');
    try {
      const said = await listen('en').result;
      const target = matchCommand(said);
      if (target === 'assistant') setChat(true);
      else if (target) void navigate(target);
      setVoice(target ? null : `I heard "${said}". Try "map", "family", "lost and found" or "emergency".`);
    } catch (problem) {
      setVoice((problem as Error).message);
    }
  };

  return (
    <TeamCalls>
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:z-50 focus:bg-surface focus:p-3">Skip to content</a>
      <header className="sticky top-0 z-30 border-b border-line bg-surface">
        <div className={cn('mx-auto flex items-center gap-1 px-3 py-2 sm:px-6', !staff && 'max-w-7xl lg:px-8')}>
          <Button variant="ghost" size="icon" className={staff ? 'lg:hidden' : 'xl:hidden'} aria-label="Menu" onClick={() => setDrawer(true)}><MenuIcon size={22} /></Button>
          <Link to={user && staff ? ROLE_HOME[user.role] : '/'} className="mr-3 flex items-center gap-2">
            <img src={om} alt="" width={34} height={34} className="size-8.5" />
            <span className="notranslate font-display text-2xl leading-none font-semibold max-[380px]:hidden">Trinetra</span>
          </Link>
          {!staff && (
            <nav aria-label="Main" className="hidden xl:flex">
              {PUBLIC_ITEMS.slice(0, 6).map(({ to, text }) => (
                <Link key={to} to={to} aria-current={current(to) ? 'page' : undefined}
                  className={cn('rounded-lg px-2.5 py-2 text-sm font-medium whitespace-nowrap', current(to) ? 'bg-brand-soft text-brand' : 'hover:bg-sunken')}>{text}</Link>))}
            </nav>)}
          <div className="ml-auto flex items-center gap-0.5 sm:gap-1">
            {canListen && <Button variant="ghost" size="icon" className="max-lg:hidden" onClick={() => void command()} aria-label="Voice navigation" title="Voice navigation"><Mic size={19} /></Button>}
            <Button variant="ghost" size="icon" className="max-lg:hidden" onClick={() => setChat(true)} aria-label="Open assistant" title="Assistant"><Bot size={20} /></Button>
            <LanguageMenu />
            <Button variant="ghost" size="icon" onClick={toggle} aria-label={dark ? 'Use light colours' : 'Use dark colours'} className="max-sm:hidden">{dark ? <Sun size={19} /> : <Moon size={19} />}</Button>
            {user && <Bell />}
            {user ? (
              <Menu trigger={<button type="button" aria-label="Your account" className="flex items-center gap-1 rounded-full p-0.5"><Avatar name={user.name} /><ChevronDown size={14} className="max-sm:hidden" aria-hidden /></button>}>
                <MenuLabel><b className="notranslate block">{user.name}</b><span className="text-muted">{ROLE_NAMES[user.role]}</span></MenuLabel><MenuLine />
                <MenuItem asChild><Link to="/account"><MINE.icon size={16} aria-hidden /> My space</Link></MenuItem>
                <MenuItem asChild><Link to="/account?tab=profile"><Settings size={16} aria-hidden /> Profile and security</Link></MenuItem>
                <MenuItem onSelect={toggle}>{dark ? <Sun size={16} aria-hidden /> : <Moon size={16} aria-hidden />} {dark ? 'Light colours' : 'Dark colours'}</MenuItem><MenuLine />
                <MenuItem onSelect={() => void signOut().then(() => navigate('/'))}><LogOut size={16} aria-hidden /> Sign out</MenuItem>
              </Menu>)
              : ready && <Button asChild variant="ghost" className="px-2.5"><Link to="/login" aria-label="Sign in"><LogIn size={17} aria-hidden /> <span className="max-sm:hidden">Sign in</span></Link></Button>}
            {!staff && <Button asChild variant="danger" className="ml-1 max-lg:hidden"><Link to="/sos"><Siren size={18} aria-hidden /> SOS</Link></Button>}
          </div>
        </div>
      </header>
      {demo && (
        <p role="note" className="bg-warn-soft px-4 py-2 text-center text-sm text-warn-ink">
          <b>Demonstration only.</b> Nobody answers SOS requests or reports sent here. In danger, call <a href="tel:112" className="font-semibold underline">112</a>.
          Please use made-up details. Everything you enter is deleted after about a day.
        </p>)}
      <AnnouncementBar items={announcements.data} />

      <div className={cn(staff && 'lg:grid lg:grid-cols-[15rem_1fr]')}>
        {staff && <aside className="sticky top-[57px] hidden h-[calc(100dvh-57px)] overflow-y-auto border-r border-line bg-surface p-3 pt-5 lg:block"><nav aria-label="Main"><SideLinks groups={groups} /></nav></aside>}
        <div className="min-w-0"><Suspense fallback={<main className="mx-auto max-w-7xl p-8"><Loading rows={4} /></main>}>{steady && <Outlet />}</Suspense></div>
      </div>

      <Drawer open={drawer} onOpenChange={setDrawer} title="Trinetra">
        <nav aria-label="All pages"><SideLinks groups={groups} close={() => setDrawer(false)} /></nav>
        <div className="flex flex-wrap gap-2 border-t border-line pt-4">
          <Button variant="secondary" size="sm" onClick={toggle}>{dark ? <Sun size={16} /> : <Moon size={16} />} {dark ? 'Light' : 'Dark'}</Button>
          {canListen && <Button variant="secondary" size="sm" onClick={() => { setDrawer(false); void command(); }}><Mic size={16} aria-hidden /> Voice</Button>}
          {!user && <Button asChild size="sm"><Link to="/login" onClick={() => setDrawer(false)}><LogIn size={16} aria-hidden /> Sign in</Link></Button>}
        </div>
      </Drawer>

      <nav aria-label="Quick" className="fixed inset-x-0 bottom-0 z-30 grid auto-cols-fr grid-flow-col border-t border-line bg-surface pb-[env(safe-area-inset-bottom)] lg:hidden">
        {quick.map(({ to, text, icon: Icon }) => (
          <Link key={to} to={to} aria-current={current(to) ? 'page' : undefined}
            className={cn('grid justify-items-center gap-0.5 py-2 text-center text-[11px] leading-tight font-medium', current(to) ? 'text-brand' : 'text-muted')}><Icon size={21} aria-hidden /> {text}</Link>))}
        <button type="button" onClick={() => setChat(true)} className="grid justify-items-center gap-0.5 py-2 text-[11px] font-medium text-muted"><Bot size={21} aria-hidden /> Assistant</button>
        <Link to="/sos" className="grid justify-items-center gap-0.5 py-2 text-[11px] font-bold text-danger"><Siren size={21} aria-hidden /> SOS</Link>
      </nav>

      {chat ? <Assistant onClose={() => setChat(false)} /> : (
        <div className="fixed right-4 bottom-19 z-20 flex flex-col items-end gap-2 lg:bottom-5">
          {voice && (
            <p role="status" className="flex max-w-72 items-start gap-2 rounded-lg bg-ink p-3 text-sm text-canvas">
              {voice} <button type="button" onClick={() => setVoice(null)} aria-label="Dismiss"><X size={16} /></button>
            </p>)}
        </div>)}
    </TeamCalls>);
}
