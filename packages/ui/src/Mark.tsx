/** The AIView mark. Kept inline so it follows the theme and needs no asset pipeline. */
export function Mark({ size = 24 }: { size?: number }) {
  return (
    <svg viewBox="0 0 256 256" width={size} height={size} aria-hidden="true">
      <path fill="#1B34B8" d="M108 196 H148 L156 222 H100 Z" />
      <rect x="68" y="214" width="120" height="18" rx="9" fill="#1B34B8" />
      <rect x="20" y="28" width="216" height="176" rx="36" fill="#2B50FF" />
      <rect x="40" y="46" width="176" height="118" rx="18" fill="#FFF6E5" />
      <rect x="92" y="78" width="26" height="44" rx="13" fill="#15172B" />
      <rect x="146" y="78" width="26" height="44" rx="13" fill="#15172B" />
      <circle cx="110" cy="94" r="6" fill="#FFF6E5" />
      <circle cx="164" cy="94" r="6" fill="#FFF6E5" />
      <path
        d="M118 138 Q134 150 148 136"
        fill="none"
        stroke="#15172B"
        strokeWidth="8"
        strokeLinecap="round"
      />
      <circle cx="196" cy="184" r="7" fill="#B8F03C" />
      <rect x="44" y="180" width="44" height="8" rx="4" fill="#1B34B8" />
    </svg>
  );
}
