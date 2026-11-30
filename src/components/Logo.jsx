// The TripMate logo: solid black letters with live water inside.
// The letter shape comes from the artwork (public/brand/logo-mask.png, used as a CSS mask).
// Inside it: black, then SVG waves in the logo's blues that slide, bob and rise/fall like a tide,
// drawn in the artwork's coordinates (2172 × 724) so the water sits where the static logo has it.
const W = 2172;
const H = 724;

// A wave line at height y: crests and troughs `period` wide, from one period off the left edge to
// one past the right, so sliding it by exactly one period loops seamlessly.
function wavePath(y, amp, period, closed) {
  let d = `M ${-period} ${y}`;
  let x = -period;
  while (x < W + period) {
    d += ` q ${period / 4} ${-amp} ${period / 2} 0 t ${period / 2} 0`;
    x += period;
  }
  return closed ? `${d} L ${x} ${H} L ${-period} ${H} Z` : d;
}

// From the artwork: light cyan water, a thick white line, deep blue below with a thinner white line
const BANDS = [
  { y: 424, amp: 24, period: 280, fill: 'url(#tm-light)', line: 0, slide: 'tm-slide-a', bob: 'tm-bob-a' },
  { y: 490, amp: 19, period: 300, fill: 'url(#tm-deep)', line: 11, slide: 'tm-slide-b', bob: 'tm-bob-b' },
  { y: 552, amp: 14, period: 240, fill: 'url(#tm-deep)', line: 8, slide: 'tm-slide-c', bob: 'tm-bob-c' },
];

// `ink` is the letter colour above the water: black on light pages, white on dark/blue ones
export default function Logo({ height = 44, className = '', ink = '#000' }) {
  return (
    <span className={`tm-logo ${className}`} style={{ height }} role="img" aria-label="TripMate">
      <svg className="tm-logo-fill" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" aria-hidden="true">
        <defs>
          <linearGradient id="tm-light" gradientUnits="userSpaceOnUse" x1="0" y1="400" x2="0" y2="500">
            <stop offset="0" stopColor="#14c2ff" />
            <stop offset="1" stopColor="#00a8f2" />
          </linearGradient>
          <linearGradient id="tm-deep" gradientUnits="userSpaceOnUse" x1="0" y1="480" x2="0" y2="640">
            <stop offset="0" stopColor="#0a7ae0" />
            <stop offset="1" stopColor="#005cc4" />
          </linearGradient>
        </defs>
        <rect width={W} height={H} fill={ink} />
        <g className="tm-tide">
          {BANDS.map((b) => (
            <g key={b.y} className={b.bob}>
              <g className={b.slide} style={{ '--period': `${b.period}px` }}>
                <path d={wavePath(b.y, b.amp, b.period, true)} fill={b.fill} />
                {b.line > 0 && <path d={wavePath(b.y, b.amp, b.period, false)} fill="none" stroke="#fff" strokeWidth={b.line} />}
              </g>
            </g>
          ))}
        </g>
      </svg>
    </span>
  );
}
