import { Bot, LogIn, LogOut, Menu, Mic, Siren, X } from 'lucide-react';
import { useState } from 'react';
import { Link, NavLink, Outlet, useNavigate } from 'react-router-dom';
import om from '../assets/om.webp';
import type { Role } from '../lib/api';
import { matchCommand } from '../lib/commands';
import { useEvent } from '../lib/hooks';
import { useSession } from '../lib/session';
import { canListen, listen } from '../lib/speech';
import Assistant from './Assistant';
import LanguageMenu from './LanguageMenu';

const PUBLIC: [string, string][] = [
  ['/lost-found', 'Lost & Found'], ['/map', 'Map'], ['/sacred-sites', 'Sacred sites'], ['/family', 'Family'],
  ['/disaster', 'Conditions'],
];
const STAFF: [string, string, Role][] = [
  ['/monitoring', 'Monitoring', 'admin'], ['/analysis', 'Footage', 'admin'], ['/medical', 'Medical', 'medical'],
];

export default function Layout() {
  const [open, setOpen] = useState(false);
  const [chat, setChat] = useState(false);
  const [voice, setVoice] = useState<string | null>(null);
  const { role, signOut } = useSession();
  const navigate = useNavigate();
  const { demo } = useEvent();
  const staff = STAFF.filter(([, , needed]) => role === 'admin' || role === needed);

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

  const link = ({ isActive }: { isActive: boolean }) =>
    `block rounded-lg px-3 py-2 text-sm font-medium whitespace-nowrap xl:px-2 ${isActive ? 'bg-saffron-100 text-saffron-900' : 'text-stone-700 hover:bg-saffron-50'}`;

  return (
    <>
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:z-50 focus:bg-white focus:p-3">Skip to content</a>
      <header className="sticky top-0 z-30 border-b border-saffron-100 bg-white">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center xl:flex-nowrap gap-x-1 px-4 py-2 sm:gap-x-2 sm:px-6">
          <Link to="/" className="mr-auto flex items-center gap-1.5 sm:gap-2 xl:mr-2">
            <img src={om} alt="" width={36} height={36} className="size-8 sm:size-9" />
            <span className="notranslate font-display text-base font-semibold max-[350px]:hidden sm:text-lg text-saffron-800">Trinetra</span>
          </Link>
          <LanguageMenu />
          <Link to="/sos" className="btn btn-danger px-3 sm:px-4 xl:order-3"><Siren size={18} aria-hidden /> SOS</Link>
          <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} aria-label="Menu" className="py-2 pl-1 sm:px-2 xl:hidden">
            {open ? <X /> : <Menu />}
          </button>
          <nav aria-label="Main" onClick={() => setOpen(false)}
            className={`${open ? 'block' : 'hidden'} w-full space-y-1 border-t border-stone-100 py-2 xl:order-1 xl:flex xl:w-auto xl:flex-1 xl:items-center xl:space-y-0 xl:border-0 xl:py-0`}>
            {PUBLIC.map(([to, text]) => <NavLink key={to} to={to} className={link}>{text}</NavLink>)}
            {staff.length > 0 && <span className="mx-1 hidden h-5 w-px bg-stone-300 xl:block" />}
            {staff.map(([to, text]) => <NavLink key={to} to={to} className={link}>{text}</NavLink>)}
            {role
              ? <button type="button" onClick={() => void signOut().then(() => navigate('/'))} className="flex items-center gap-1 px-3 py-2 text-sm whitespace-nowrap text-stone-700 xl:ml-auto"><LogOut size={16} aria-hidden /> Sign out</button>
              : <NavLink to="/login" className="flex items-center gap-1 px-3 py-2 text-sm text-stone-700 xl:ml-auto"><LogIn size={16} aria-hidden /> Staff</NavLink>}
          </nav>
        </div>
      </header>

      {demo && (
        <p role="note" className="bg-amber-100 px-4 py-2 text-center text-sm text-amber-950">
          <b>Demonstration only.</b> Nobody answers SOS requests or reports sent here. In danger, call <a href="tel:112" className="font-semibold underline">112</a>.
          Please use made-up details. Everything you enter is deleted after about a day.
        </p>)}

      <Outlet />

      {chat ? <Assistant onClose={() => setChat(false)} /> : (
        <div className="fixed right-4 bottom-4 z-20 flex flex-col items-end gap-2">
          {voice && (
            <p role="status" className="flex max-w-72 items-start gap-2 rounded-lg bg-stone-900 p-3 text-sm text-white">
              {voice} <button type="button" onClick={() => setVoice(null)} aria-label="Dismiss"><X size={16} /></button>
            </p>)}
          <div className="flex gap-2">
            {canListen && (
              <button type="button" onClick={() => void command()} aria-label="Voice navigation" title="Voice navigation"
                className="grid size-12 place-items-center rounded-full border border-saffron-200 bg-white text-saffron-800 shadow-lg"><Mic size={20} /></button>)}
            <button type="button" onClick={() => setChat(true)} className="flex h-12 items-center gap-2 rounded-full bg-saffron-700 px-5 font-semibold text-white shadow-lg hover:bg-saffron-800">
              <Bot size={20} aria-hidden /> Ask
            </button>
          </div>
        </div>)}
    </>
  );
}
