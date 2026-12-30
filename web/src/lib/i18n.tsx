import { createContext, use, useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { HINDI } from './hindi.ts';

export const LANGUAGES = { en: 'English', hi: 'हिन्दी' };
export type Language = keyof typeof LANGUAGES;

/** Keys that are not their own English text. */
const ENGLISH: Record<string, string> = {
  'kind:ghat': 'Ghats',
  'kind:hospital': 'Hospitals',
  'kind:temple': 'Temples and shrines',
  'kind:transport': 'Stations, bus stands and airport',
  'kind:police': 'Police',
  'kind:landmark': 'Landmarks',
  'kind:bridge': 'Bridges',
  'hazard:heat': 'Heat',
  'hazard:cold': 'Cold',
  'hazard:rain': 'Rain',
  'hazard:wind': 'Wind',
  'hazard:storm': 'Thunderstorm',
  'hazard:fog': 'Fog',
  'hazard:river': 'River',
  'hazard:earthquake': 'Earthquake',
  'hazard:crowd': 'Crowd',
  'to:left': 'left',
  'to:right': 'right',
  'to:up': 'away from the camera',
  'to:down': 'towards the camera',
};

type Translate = (text: string, values?: Record<string, string | number>) => string;
interface I18n {
  t: Translate;
  language: Language;
  setLanguage: (language: Language) => void;
}

const I18nContext = createContext<I18n | null>(null);
const STORED = 'language';

export function I18nProvider({ children }: { children: ReactNode }) {
  const [language, setChoice] = useState<Language>(() => {
    const saved = localStorage.getItem(STORED);
    if (saved === 'en' || saved === 'hi') return saved;
    return navigator.language.startsWith('hi') ? 'hi' : 'en';
  });
  useEffect(() => {
    document.documentElement.lang = language;
  }, [language]);

  const t = useCallback<Translate>(
    (text, values) => {
      const line = (language === 'hi' && HINDI[text]) || ENGLISH[text] || text;
      return values ? line.replace(/\{(\w+)\}/g, (_, name) => String(values[name] ?? '')) : line;
    },
    [language],
  );
  const value = useMemo(
    () => ({
      t,
      language,
      setLanguage: (next: Language) => {
        localStorage.setItem(STORED, next);
        setChoice(next);
      },
    }),
    [t, language],
  );
  return <I18nContext value={value}>{children}</I18nContext>;
}

export function useI18n(): I18n {
  const i18n = use(I18nContext);
  if (!i18n) throw new Error('I18nProvider is missing');
  return i18n;
}

/**
 * Other languages use the free Google Translate widget. It loads only on request, because it sends the page
 * text to Google. Names, reports and alerts carry the class "notranslate" and are left out.
 */
export function openMoreLanguages() {
  if (document.getElementById('google_translate_script')) return;
  keepReactStable();
  const scope = window as unknown as Record<string, unknown>;
  scope.startTranslate = () => {
    const { translate } = scope.google as { translate: { TranslateElement: new (options: object, id: string) => void } };
    new translate.TranslateElement({ pageLanguage: 'en', autoDisplay: false }, 'google_translate');
  };
  const script = document.createElement('script');
  script.id = 'google_translate_script';
  script.src = 'https://translate.google.com/translate_a/element.js?cb=startTranslate';
  document.head.append(script);
}

/** The widget moves text nodes that React owns. Without this, React stops when it removes one of them. */
function keepReactStable() {
  const { removeChild, insertBefore } = Node.prototype;
  Node.prototype.removeChild = function <T extends Node>(child: T): T {
    return child.parentNode === this ? (removeChild.call(this, child) as T) : child;
  };
  Node.prototype.insertBefore = function <T extends Node>(node: T, before: Node | null): T {
    return insertBefore.call(this, node, before?.parentNode === this ? before : null) as T;
  };
}
