/**
 * The Building Desk mark: a block of flats with one lit window. The geometry matches
 * scripts/brand-assets.mjs, which draws the same mark for the app icon and favicon.
 */
const LEFT = (u: number, v: number) => [5 + 19 * u, 13.5 + 10.5 * u + 21 * v];
const RIGHT = (u: number, v: number) => [24 + 19 * u, 24 - 10.5 * u + 21 * v];
type Span = [number, number];
const COLS: Span[] = [
  [0.18, 0.42],
  [0.58, 0.82],
];
const ROWS: Span[] = [
  [0.12, 0.3],
  [0.4, 0.58],
  [0.68, 0.86],
];

function quad(face: typeof LEFT, [u0, u1]: Span, [v0, v1]: Span) {
  return [face(u0, v0), face(u1, v0), face(u1, v1), face(u0, v1)].map((p) => p.join(',')).join(' ');
}

export function LogoMark({ className = 'size-8' }: { className?: string }) {
  return (
    <svg viewBox="0 0 48 48" className={className} aria-hidden>
      <polygon points="24,3 43,13.5 24,24 5,13.5" fill="#5A76FF" />
      <polygon points="5,13.5 24,24 24,45 5,34.5" fill="#1F4BFF" />
      <polygon points="24,24 43,13.5 43,34.5 24,45" fill="#16259A" />
      {ROWS.flatMap((row, r) =>
        COLS.map((col, c) => (
          <polygon
            key={`l-${row[0]}-${col[0]}`}
            points={quad(LEFT, col, row)}
            fill={r === 1 && c === 1 ? '#FF6A3D' : '#FFFFFF'}
            fillOpacity={r === 1 && c === 1 ? 1 : 0.34}
          />
        )),
      )}
      {ROWS.flatMap((row) =>
        COLS.map((col) => (
          <polygon
            key={`r-${row[0]}-${col[0]}`}
            points={quad(RIGHT, col, row)}
            fill="#FFFFFF"
            fillOpacity={0.22}
          />
        )),
      )}
    </svg>
  );
}

/** One face of the CSS cube: a grid of windows, one of them lit when asked. */
function Face({ className, lit }: { className: string; lit?: number }) {
  return (
    <div className={`absolute inset-0 grid grid-cols-2 grid-rows-3 gap-[14%] p-[16%] ${className}`}>
      {[0, 1, 2, 3, 4, 5].map((i) => (
        <span
          key={i}
          className={`rounded-[2px] ${i === lit ? 'bg-glow shadow-[0_0_18px_#ff6a3d]' : 'bg-brand/30'}`}
        />
      ))}
    </div>
  );
}

/** The mark as a slowly turning 3D block, drawn with CSS transforms. Still with Reduce Motion. */
export function LogoCube({ size = 140 }: { size?: number }) {
  const half = size / 2;
  return (
    <div style={{ width: size, height: size, perspective: size * 6 }} aria-hidden>
      <div
        className="relative size-full animate-spin-cube motion-reduce:animate-none"
        style={{
          transformStyle: 'preserve-3d',
          transform: 'rotateX(-24deg) rotateY(-45deg)',
        }}
      >
        <div className="absolute inset-0" style={{ transform: `translateZ(${half}px)` }}>
          <Face className="bg-[#e4e9ff]" lit={3} />
        </div>
        <div
          className="absolute inset-0"
          style={{ transform: `rotateY(90deg) translateZ(${half}px)` }}
        >
          <Face className="bg-[#a9b8ff]" />
        </div>
        <div
          className="absolute inset-0"
          style={{ transform: `rotateY(180deg) translateZ(${half}px)` }}
        >
          <Face className="bg-[#c8d2ff]" lit={2} />
        </div>
        <div
          className="absolute inset-0"
          style={{ transform: `rotateY(-90deg) translateZ(${half}px)` }}
        >
          <Face className="bg-[#8fa2ff]" />
        </div>
        <div
          className="absolute inset-0 bg-white"
          style={{ transform: `rotateX(90deg) translateZ(${half}px)` }}
        />
      </div>
    </div>
  );
}
