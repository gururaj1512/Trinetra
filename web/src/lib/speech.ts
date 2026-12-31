/** Browser speech. Chrome and Safari may process the audio on their own servers. */
interface Recognition extends EventTarget {
  lang: string; interimResults: boolean;
  start(): void; stop(): void; abort(): void;
  onresult: ((event: { results: { transcript: string }[][] }) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
}
type Constructor = new () => Recognition;
const Recognizer = (globalThis as unknown as Record<string, Constructor | undefined>).SpeechRecognition
  ?? (globalThis as unknown as Record<string, Constructor | undefined>).webkitSpeechRecognition;

export const canListen = Boolean(Recognizer);
export const canSpeak = 'speechSynthesis' in globalThis;

export function listen(language: string): { result: Promise<string>; stop: () => void } {
  if (!Recognizer) return { result: Promise.reject(new Error('This browser has no voice input.')), stop: () => {} };
  const recognition = new Recognizer();
  recognition.lang = `${language}-IN`;
  recognition.interimResults = false;
  const result = new Promise<string>((resolve, reject) => {
    recognition.onresult = (event) => resolve(event.results[0][0].transcript);
    recognition.onerror = ({ error }) => reject(new Error(
      error === 'not-allowed' ? 'Microphone permission was refused.' : 'I did not hear anything. Please try again.'));
    recognition.onend = () => reject(new Error('I did not hear anything. Please try again.'));
  });
  recognition.start();
  return { result, stop: () => recognition.stop() };
}

export function speak(text: string, language: string) {
  if (!canSpeak) return;
  speechSynthesis.cancel();
  const utterance = new SpeechSynthesisUtterance(text);
  utterance.lang = `${language}-IN`;
  speechSynthesis.speak(utterance);
}
