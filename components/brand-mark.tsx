/** Small Kōkua Counter mark: a bowl under a rising sun, on a lagoon tile. Matches app/icon.svg. */
export function BrandMark({ className = "size-9" }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" className={className} aria-hidden="true">
      <defs>
        <linearGradient id="kc-mark-bg" x1="0" x2="1" y1="0" y2="1">
          <stop offset="0%" stopColor="hsl(190 85% 38%)" />
          <stop offset="100%" stopColor="hsl(205 80% 22%)" />
        </linearGradient>
      </defs>
      <rect width="32" height="32" rx="9" fill="url(#kc-mark-bg)" />
      <circle cx="16" cy="13" r="5.2" fill="hsl(44 96% 62%)" />
      <path d="M6.5 15.5h19a9.5 9.5 0 0 1-19 0Z" fill="#fff" />
      <path d="M10 15.5h12" stroke="hsl(4 74% 52%)" strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  );
}
