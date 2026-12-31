import { Languages } from 'lucide-react';
import { useEffect, useState } from 'react';

const LANGUAGES: [string, string][] = [
  ['en', 'English'], ['hi', 'हिन्दी'], ['bn', 'বাংলা'], ['mr', 'मराठी'], ['te', 'తెలుగు'], ['ta', 'தமிழ்'],
  ['gu', 'ગુજરાતી'], ['kn', 'ಕನ್ನಡ'], ['ml', 'മലയാളം'], ['pa', 'ਪੰਜਾਬੀ'], ['or', 'ଓଡ଼ିଆ'], ['as', 'অসমীয়া'],
  ['ur', 'اردو'], ['ne', 'नेपाली'], ['fr', 'Français'], ['de', 'Deutsch'], ['es', 'Español'], ['ru', 'Русский'],
  ['ja', '日本語'], ['zh-CN', '中文'],
];
const COOKIE = 'googtrans';

function chosen(): string {
  const value = document.cookie.split('; ').find((c) => c.startsWith(`${COOKIE}=`))?.split('/').at(-1);
  return LANGUAGES.some(([code]) => code === value) ? (value as string) : 'en';
}

/** Google Translate replaces text nodes that React still owns. Without this, React crashes on update. */
function protectReact() {
  const { removeChild, insertBefore } = Node.prototype;
  Node.prototype.removeChild = function <T extends Node>(child: T): T {
    return child.parentNode === this ? (removeChild.call(this, child) as T) : child;
  };
  Node.prototype.insertBefore = function <T extends Node>(node: T, before: Node | null): T {
    return (insertBefore.call(this, node, before?.parentNode === this ? before : null)) as T;
  };
}

/**
 * Page translation by Google. The script loads only after a visitor picks a language,
 * and text inside `notranslate` (names, phone numbers, notes) is never sent.
 */
export default function LanguageMenu() {
  const [language] = useState(chosen);
  useEffect(() => {
    if (language === 'en' || document.getElementById('translate-host')) return;
    protectReact();
    const host = document.createElement('div');
    host.id = 'translate-host';
    document.body.append(host);
    const scope = window as unknown as Record<string, unknown>;
    scope.startTranslate = () => {
      const Element = (scope.google as { translate: { TranslateElement: new (o: object, id: string) => void } })
        .translate.TranslateElement;
      new Element({ pageLanguage: 'en', autoDisplay: false }, 'translate-host');
    };
    const script = document.createElement('script');
    script.src = 'https://translate.google.com/translate_a/element.js?cb=startTranslate';
    document.body.append(script);
  }, [language]);

  const choose = (code: string) => {
    document.cookie = `${COOKIE}=${code === 'en' ? '; max-age=0' : `/en/${code}`}; path=/`;
    location.reload();
  };
  return (
    <label className="notranslate flex items-center gap-1 text-muted" title="Translated by Google">
      <Languages size={18} aria-hidden />
      <span className="sr-only">Language</span>
      <select value={language} onChange={(e) => choose(e.target.value)} className="w-19 rounded-lg bg-transparent py-2 text-sm text-ink">
        {LANGUAGES.map(([code, name]) => <option key={code} value={code} className="bg-surface">{name}</option>)}
      </select>
    </label>
  );
}
