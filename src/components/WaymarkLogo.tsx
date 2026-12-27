interface WaymarkLogoProps {
  compact?: boolean;
  subtitle?: string;
}

export function PaaniAlertLogo({ compact = false, subtitle }: WaymarkLogoProps) {
  const iconSize = compact ? 30 : 36;

  return (
    <div className="inline-flex items-center gap-2.5 shrink-0 select-none">
      {/* Distinctive Paani Alert emblem: hydro-teal radar square with crisp aqua water droplet & signal ripple */}
      <svg
        width={iconSize}
        height={iconSize}
        viewBox="0 0 64 64"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-hidden="true"
        className="shrink-0"
      >
        <defs>
          <linearGradient id="paBg" x1="6" y1="4" x2="58" y2="60" gradientUnits="userSpaceOnUse">
            <stop stopColor="#083344" />
            <stop offset="1" stopColor="#0B2545" />
          </linearGradient>
          <linearGradient id="paDrop" x1="20" y1="12" x2="44" y2="49" gradientUnits="userSpaceOnUse">
            <stop stopColor="#22D3EE" />
            <stop offset="0.6" stopColor="#0EA5E9" />
            <stop offset="1" stopColor="#0369A1" />
          </linearGradient>
        </defs>

        <rect x="2" y="2" width="60" height="60" rx="16" fill="url(#paBg)" />
        <rect
          x="2.75"
          y="2.75"
          width="58.5"
          height="58.5"
          rx="15.25"
          stroke="#22D3EE"
          strokeOpacity="0.28"
          strokeWidth="1.5"
        />

        {/* Subtle radar ripple beneath droplet */}
        <ellipse
          cx="32"
          cy="48.5"
          rx="16"
          ry="4.2"
          stroke="#22D3EE"
          strokeOpacity="0.55"
          strokeWidth="2.2"
        />
        <ellipse
          cx="32"
          cy="48.5"
          rx="9"
          ry="2.3"
          stroke="#7DD3FC"
          strokeOpacity="0.85"
          strokeWidth="1.8"
        />

        {/* Clean water droplet */}
        <path
          d="M32 10.5C32 10.5 16.5 28.2 16.5 37.8C16.5 46.2 23.4 51.2 32 51.2C40.6 51.2 47.5 46.2 47.5 37.8C47.5 28.2 32 10.5 32 10.5Z"
          fill="url(#paDrop)"
        />
        {/* Crisp highlight arc inside droplet */}
        <path
          d="M25.5 36.2C25.5 32.3 28 27.6 31.2 23"
          stroke="#E0F2FE"
          strokeOpacity="0.9"
          strokeWidth="2.8"
          strokeLinecap="round"
        />
        {/* Alert signal dot */}
        <circle cx="44" cy="18" r="5" fill="#F97316" stroke="#083344" strokeWidth="2.5" />
      </svg>

      <div className="flex flex-col leading-none">
        <span
          className={`font-extrabold tracking-tight leading-none whitespace-nowrap ${
            compact ? 'text-[17px]' : 'text-[19px]'
          }`}
        >
          <span className="text-[#0B2545] dark:text-white">Way</span>
          <span className="text-[#0284C7] dark:text-[#22D3EE]">mark</span>
        </span>
        {subtitle && !compact && (
          <span className="text-[10px] font-semibold tracking-wide text-cyan-800/80 dark:text-cyan-300/85 mt-1 whitespace-nowrap uppercase">
            {subtitle}
          </span>
        )}
      </div>
    </div>
  );
}

// Keep alias export so any existing imports continue resolving seamlessly
export const WaymarkLogo = PaaniAlertLogo;
