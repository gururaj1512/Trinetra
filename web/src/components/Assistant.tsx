import { Bot, Mic, Send, Volume2, X } from 'lucide-react';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../lib/api';
import { useAction, useEvent, useStored } from '../lib/hooks';
import { canListen, canSpeak, listen, speak } from '../lib/speech';

interface Message { role: 'user' | 'assistant'; text: string; page?: string | null; language?: string }

const LANGUAGES: [string, string][] = [['en', 'English'], ['hi', 'हिन्दी']];
const MORE: [string, string][] = [
  ['bn', 'বাংলা'], ['mr', 'मराठी'], ['te', 'తెలుగు'], ['ta', 'தமிழ்'], ['gu', 'ગુજરાતી'], ['kn', 'ಕನ್ನಡ'],
  ['ml', 'മലയാളം'], ['pa', 'ਪੰਜਾਬੀ'], ['ur', 'اردو'],
];
const SUGGESTIONS: Record<string, string[]> = {
  en: ['I lost a family member', 'Where is the nearest hospital?', 'What is the weather?', 'Is it crowded now?'],
  hi: ['परिवार का सदस्य खो गया', 'पास में अस्पताल कहाँ है?', 'मौसम कैसा है?', 'अभी भीड़ कितनी है?'],
};

export default function Assistant({ onClose }: { onClose: () => void }) {
  const [language, setLanguage] = useStored('assistant-language', 'en');
  const [messages, setMessages] = useState<Message[]>([]);
  const [text, setText] = useState('');
  const [hearing, setHearing] = useState(false);
  const { busy, error, setError, run } = useAction();
  const event = useEvent();
  const end = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  // Braces matter: newer browsers return a promise here, which React would treat as a cleanup.
  useEffect(() => { void end.current?.scrollIntoView({ block: 'nearest' }); }, [messages, busy]);
  useEffect(() => { input.current?.focus(); }, []);

  const ask = (question: string, aloud = false) => run(async () => {
    const history = messages.slice(-6).map(({ role, text: said }) => ({ role, text: said }));
    setMessages((all) => [...all, { role: 'user', text: question }]);
    setText('');
    const answer = await api<{ reply: string; page: string | null; language: string }>(
      '/assistant', { json: { message: question, language, history } });
    setMessages((all) => [...all, { role: 'assistant', text: answer.reply, page: answer.page, language: answer.language }]);
    if (aloud) speak(answer.reply, answer.language);
  });

  const hear = async () => {
    setHearing(true);
    try {
      const said = await listen(language).result;
      setHearing(false);
      await ask(said, true);
    } catch (problem) {
      setError((problem as Error).message);
    } finally {
      setHearing(false);
    }
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (text.trim() && !busy) void ask(text.trim());
  };

  return (
    <section aria-label="Assistant" onKeyDown={(e) => e.key === 'Escape' && onClose()}
      className="notranslate fixed inset-x-3 bottom-3 z-40 flex h-[min(34rem,85dvh)] flex-col rounded-2xl border border-saffron-200 bg-white shadow-2xl sm:left-auto sm:w-96">
      <header className="flex items-center gap-2 rounded-t-2xl bg-sacred px-4 py-3 text-white">
        <Bot size={20} aria-hidden /> <h2 className="font-semibold text-white">Assistant</h2>
        <select aria-label="Assistant language" value={language} onChange={(e) => setLanguage(e.target.value)}
          className="ml-auto rounded bg-white/15 px-2 py-1 text-sm">
          {[...LANGUAGES, ...(event.assistant === 'gemini' ? MORE : [])].map(([code, name]) => (
            <option key={code} value={code} className="text-stone-900">{name}</option>))}
        </select>
        <button type="button" onClick={onClose} aria-label="Close assistant" className="p-1"><X size={20} /></button>
      </header>
      <div className="flex-1 space-y-3 overflow-y-auto p-4 text-sm" aria-live="polite">
        {messages.length === 0 && (
          <div className="space-y-2">
            <p className="text-stone-600">{language === 'hi' ? 'आप क्या जानना चाहते हैं?' : 'What would you like to know?'}</p>
            {(SUGGESTIONS[language] ?? SUGGESTIONS.en).map((question) => (
              <button key={question} type="button" onClick={() => void ask(question)}
                className="block w-full rounded-lg border border-saffron-200 px-3 py-2 text-left hover:bg-saffron-50">{question}</button>))}
          </div>)}
        {messages.map((message, i) => (
          <div key={i} className={message.role === 'user' ? 'ml-8 rounded-xl bg-saffron-100 px-3 py-2' : 'mr-8 rounded-xl bg-stone-100 px-3 py-2'}>
            <p className="whitespace-pre-wrap">{message.text}</p>
            {message.role === 'assistant' && (
              <div className="mt-2 flex items-center gap-3">
                {message.page && <Link to={message.page} onClick={onClose} className="font-semibold text-saffron-800 underline">Open page</Link>}
                {canSpeak && <button type="button" onClick={() => speak(message.text, message.language ?? language)} aria-label="Read aloud"><Volume2 size={16} /></button>}
              </div>)}
          </div>))}
        {busy && <p className="text-stone-600">…</p>}
        {error && <p role="alert" className="text-red-800">{error}</p>}
        <div ref={end} />
      </div>
      <form onSubmit={submit} className="flex gap-2 border-t border-stone-200 p-3">
        <input ref={input} value={text} onChange={(e) => setText(e.target.value)} maxLength={500} className="field"
          aria-label="Your question" placeholder={hearing ? 'Listening…' : 'Type a question'} />
        {canListen && <button type="button" onClick={() => void hear()} disabled={hearing || busy} aria-label="Speak" className="btn btn-secondary px-3"><Mic size={18} /></button>}
        <button disabled={busy || !text.trim()} aria-label="Send" className="btn btn-primary px-3"><Send size={18} /></button>
      </form>
    </section>
  );
}
