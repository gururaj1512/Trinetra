/** The Triveni Sangam: Ganga, Yamuna and the unseen Saraswati meeting as three currents. */
export default function Confluence({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 520 420" fill="none" strokeLinecap="round" aria-hidden className={className}>
      <circle cx="392" cy="92" r="46" fill="#f0a31c" />
      {[0, 1, 2, 3, 4].map((i) => <path key={i} d={`M-20 ${60 + i * 15}C110 ${70 + i * 14} 170 ${190 + i * 9} 270 ${226 + i * 6}S430 ${262 + i * 9} 560 ${250 + i * 15}`} stroke="#8fd6e8" strokeOpacity={0.95 - i * 0.16} strokeWidth={3.4 - i * 0.4} />)}
      {[0, 1, 2, 3, 4].map((i) => <path key={i} d={`M-20 ${392 - i * 15}C120 ${392 - i * 16} 180 ${290 - i * 8} 270 ${262 - i * 5}S430 ${262 + i * 12} 560 ${262 + i * 18}`} stroke="#4f9fd0" strokeOpacity={0.95 - i * 0.16} strokeWidth={3.4 - i * 0.4} />)}
      {[0, 1].map((i) => <path key={i} d={`M196 -20C${206 + i * 10} 80 ${196 + i * 12} 170 ${270 + i * 4} ${244 + i * 5}S430 ${280 + i * 10} 560 ${296 + i * 14}`} stroke="#f0a31c" strokeOpacity={0.9 - i * 0.35} strokeWidth="2.6" strokeDasharray="2 11" />)}
      <circle cx="270" cy="246" r="9" fill="#fff" /><circle cx="270" cy="246" r="19" stroke="#fff" strokeOpacity="0.5" strokeWidth="2" />
    </svg>);
}
