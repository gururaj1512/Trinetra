/** Voice navigation. Longer, more specific phrases win over short ones. */
const COMMANDS: [path: string, phrases: string[]][] = [
  ['/', ['home', 'main page', 'होम', 'मुख्य पेज']],
  ['/sos', ['sos', 'emergency', 'ambulance', 'help me', 'आपातकाल', 'एम्बुलेंस', 'बचाओ']],
  ['/doctor', ['doctor', 'call a doctor', 'video call', 'डॉक्टर', 'वीडियो कॉल']],
  ['/lost-found', ['lost and found', 'lost', 'missing', 'खोया', 'खो गया', 'खो गई', 'लापता']],
  ['/map', ['map', 'maps', 'directions', 'route', 'navigation', 'नक्शा', 'रास्ता']],
  ['/sacred-sites', ['sacred sites', 'sacred', 'temple', 'temples', 'ghat', 'ghats', 'मंदिर', 'घाट']],
  ['/family', ['family', 'track family', 'परिवार']],
  ['/report', ['report a problem', 'problem', 'complaint', 'समस्या', 'शिकायत']],
  ['/account', ['my space', 'my account', 'my reports', 'मेरा खाता']],
  ['/conditions', ['conditions', 'warnings', 'disaster', 'weather', 'flood', 'मौसम', 'बाढ़', 'आपदा']],
  ['/monitoring', ['monitoring', 'control room', 'monitoring dashboard', 'cameras', 'निगरानी']],
  ['/analysis', ['analysis', 'analyse footage', 'crowd density', 'behaviour', 'behavior']],
  ['/medical', ['medical dashboard', 'medical admin', 'चिकित्सा']],
  ['assistant', ['assistant', 'chat', 'chatbot', 'सहायक']],
];

export function matchCommand(spoken: string): string | null {
  const text = ` ${spoken.toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ').trim()} `;
  let best: { path: string; length: number } | null = null;
  for (const [path, phrases] of COMMANDS) {
    for (const phrase of phrases) {
      if (text.includes(` ${phrase} `) && phrase.length > (best?.length ?? 0)) best = { path, length: phrase.length };
    }
  }
  return best?.path ?? null;
}
