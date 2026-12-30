import { MessageCircle, Mic, Send, Volume2, VolumeX, X } from 'lucide-react';
import { useEffect, useRef, useState, type SubmitEvent } from 'react';
import { Link, useNavigate } from 'react-router';
import { api, messageOf } from '../lib/api.ts';
import { useI18n } from '../lib/i18n.tsx';
import { ASSISTANT_LANGUAGES, canListen, listen, pageFor, speak, stopSpeaking, type SpokenLanguage } from '../lib/speech.ts';

interface Turn {
  role: 'user' | 'assistant';
  text: string;
  link?: string;
}

const EXAMPLES = ['How crowded is it now?', 'What is the weather?', 'Someone is lost', 'Nearest hospital'];

export function Assistant() {
  const { t, language: appLanguage } = useI18n();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [chosen, setChosen] = useState<SpokenLanguage | null>(null);
  const language = chosen ?? appLanguage;
  const [turns, setTurns] = useState<Turn[]>([]);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [listening, setListening] = useState(false);
  const [aloud, setAloud] = useState(false);
  const [error, setError] = useState('');
  const end = useRef<HTMLDivElement>(null);

  useEffect(() => {
    end.current?.scrollIntoView({ block: 'end' });
  }, [turns, busy]);
  useEffect(() => stopSpeaking, []);

  const ask = async (question: string) => {
    const clean = question.trim();
    if (!clean || busy) return;
    setText('');
    setError('');
    const page = pageFor(clean);
    if (page) {
      setOpen(false);
      return navigate(page);
    }
    setTurns((old) => [...old, { role: 'user', text: clean }]);
    setBusy(true);
    try {
      const history = turns.slice(-6).map(({ role, text: said }) => ({ role, text: said }));
      const reply = await api<{ text: string; link: string }>('/assistant', { json: { text: clean, language, history } });
      setTurns((old) => [...old, { role: 'assistant', ...reply }]);
      if (aloud) speak(reply.text, language);
    } catch (problem) {
      setError(messageOf(problem));
    } finally {
      setBusy(false);
    }
  };

  const hear = async () => {
    setListening(true);
    setError('');
    try {
      await ask(await listen(language));
    } catch (problem) {
      setError(messageOf(problem));
    } finally {
      setListening(false);
    }
  };

  const submit = (event: SubmitEvent) => {
    event.preventDefault();
    void ask(text);
  };

  if (!open)
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="fixed right-4 bottom-4 z-20 flex min-h-12 min-w-12 items-center justify-center gap-2 rounded-full bg-saffron-700 font-semibold text-white shadow-lg hover:bg-saffron-800 sm:px-5"
      >
        <MessageCircle className="size-5" aria-hidden /> <span className="sr-only sm:not-sr-only">{t('Ask')}</span>
      </button>
    );

  return (
    <section
      aria-label={t('Assistant')}
      className="fixed inset-x-2 bottom-2 z-40 flex max-h-[80dvh] flex-col rounded-2xl border border-saffron-200 bg-white shadow-2xl sm:inset-x-auto sm:right-4 sm:bottom-4 sm:w-96"
    >
      <header className="flex items-center gap-1 border-b border-saffron-100 p-3">
        <h2 className="mr-auto text-base">{t('Assistant')}</h2>
        <select
          aria-label={t('Language')}
          value={language}
          onChange={(e) => setChosen(e.target.value as SpokenLanguage)}
          className="notranslate rounded-md bg-saffron-50 px-2 py-1.5 text-sm"
        >
          {Object.entries(ASSISTANT_LANGUAGES).map(([id, { name }]) => (
            <option key={id} value={id}>
              {name}
            </option>
          ))}
        </select>
        <button
          type="button"
          className="p-2"
          aria-pressed={aloud}
          aria-label={t('Read answers aloud')}
          title={t('Read answers aloud')}
          onClick={() => {
            stopSpeaking();
            setAloud(!aloud);
          }}
        >
          {aloud ? <Volume2 className="size-5" aria-hidden /> : <VolumeX className="size-5" aria-hidden />}
        </button>
        <button type="button" className="p-2" aria-label={t('Close')} onClick={() => setOpen(false)}>
          <X className="size-5" aria-hidden />
        </button>
      </header>
      <div className="min-h-48 flex-1 space-y-3 overflow-auto p-3 text-sm" aria-live="polite">
        {turns.length === 0 && (
          <>
            <p className="text-stone-600">{t('Ask about crowds, weather, routes, hospitals or a lost person.')}</p>
            <div className="flex flex-wrap gap-2">
              {EXAMPLES.map((example) => (
                <button
                  key={example}
                  type="button"
                  onClick={() => ask(t(example))}
                  className="rounded-full border border-saffron-200 px-3 py-2 hover:bg-saffron-50"
                >
                  {t(example)}
                </button>
              ))}
            </div>
          </>
        )}
        {turns.map((turn, i) => (
          <div key={i} className={turn.role === 'user' ? 'text-right' : ''}>
            <div className={`inline-block max-w-[85%] rounded-2xl px-3 py-2 text-left whitespace-pre-wrap ${turn.role === 'user' ? 'bg-saffron-700 text-white' : 'bg-stone-100'}`}>
              {turn.text}
              {turn.link && (
                <Link to={turn.link} onClick={() => setOpen(false)} className="mt-1 block font-semibold text-saffron-800 underline">
                  {t('Open the page')}
                </Link>
              )}
            </div>
          </div>
        ))}
        {busy && <p className="text-stone-600">{t('Thinking')}…</p>}
        {error && (
          <p role="alert" className="text-red-800">
            {t(error)}
          </p>
        )}
        <div ref={end} />
      </div>
      <form onSubmit={submit} className="flex gap-2 border-t border-saffron-100 p-3">
        <input
          className="field"
          aria-label={t('Your question')}
          placeholder={listening ? `${t('Listening')}…` : t('Your question')}
          value={text}
          maxLength={1000}
          onChange={(e) => setText(e.target.value)}
        />
        {canListen() && (
          <button type="button" onClick={hear} disabled={listening} aria-label={t('Speak')} className="rounded-lg border border-stone-300 px-3 disabled:bg-saffron-100">
            <Mic className="size-5" aria-hidden />
          </button>
        )}
        <button type="submit" disabled={busy || !text.trim()} aria-label={t('Send')} className="rounded-lg bg-saffron-700 px-3 text-white disabled:opacity-50">
          <Send className="size-5" aria-hidden />
        </button>
      </form>
    </section>
  );
}
