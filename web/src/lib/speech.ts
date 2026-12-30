/** Speech uses the browser's own engines, so there is no key and no cost. */
export const ASSISTANT_LANGUAGES = {
  en: { name: 'English', tag: 'en-IN' },
  hi: { name: 'हिन्दी', tag: 'hi-IN' },
  mr: { name: 'मराठी', tag: 'mr-IN' },
  gu: { name: 'ગુજરાતી', tag: 'gu-IN' },
  bn: { name: 'বাংলা', tag: 'bn-IN' },
  ta: { name: 'தமிழ்', tag: 'ta-IN' },
  es: { name: 'Español', tag: 'es-ES' },
  fr: { name: 'Français', tag: 'fr-FR' },
  de: { name: 'Deutsch', tag: 'de-DE' },
  ja: { name: '日本語', tag: 'ja-JP' },
};
export type SpokenLanguage = keyof typeof ASSISTANT_LANGUAGES;

interface Recognition {
  lang: string;
  onresult: (event: { results: { transcript: string }[][] }) => void;
  onerror: (event: { error: string }) => void;
  onend: () => void;
  start: () => void;
}
type RecognitionClass = new () => Recognition;

function recognitionClass(): RecognitionClass | undefined {
  const scope = window as unknown as Record<string, RecognitionClass | undefined>;
  return scope.SpeechRecognition ?? scope.webkitSpeechRecognition;
}

export const canListen = () => Boolean(recognitionClass());

export function listen(language: SpokenLanguage): Promise<string> {
  return new Promise((resolve, reject) => {
    const Engine = recognitionClass();
    if (!Engine) return reject(new Error('This browser cannot listen. Please type instead.'));
    const engine = new Engine();
    engine.lang = ASSISTANT_LANGUAGES[language].tag;
    engine.onresult = (event) => resolve(event.results[0][0].transcript);
    engine.onerror = (event) =>
      reject(
        new Error(
          event.error === 'not-allowed'
            ? 'The microphone is blocked. Allow it in your browser settings.'
            : 'I did not hear that. Please try again.',
        ),
      );
    engine.onend = () => reject(new Error('I did not hear that. Please try again.'));
    engine.start();
  });
}

export function speak(text: string, language: SpokenLanguage) {
  if (!('speechSynthesis' in window)) return;
  stopSpeaking();
  const words = new SpeechSynthesisUtterance(text);
  words.lang = ASSISTANT_LANGUAGES[language].tag;
  speechSynthesis.speak(words);
}

export const stopSpeaking = () => window.speechSynthesis?.cancel();

const COMMANDS: [string, RegExp][] = [
  ['/', /home|होम|मुख्य/],
  ['/map', /maps?|नक्श[ाे]|नकाशा/],
  ['/lost-found', /lost|found|खोया|हरवले/],
  ['/family', /family|pilgrim tracker|परिवार|कुटुंब/],
  ['/hazards', /hazards?|disaster|जोखिम|धोके/],
  ['/monitoring', /monitoring|निगरानी/],
  ['/sos', /sos|एसओएस/],
];

/** Voice navigation: "open map" or "नक्शा खोलो" goes straight to the page. */
export function pageFor(text: string): string | null {
  const said = text.toLowerCase().trim();
  const isCommand = /^(open|go to|show|go)\b/.test(said) || /(खोलो|खोलें|खोलिए|उघडा)[।.]?$/.test(said);
  if (!isCommand || said.split(/\s+/).length > 5) return null;
  return COMMANDS.find(([, words]) => words.test(said))?.[0] ?? null;
}
