// Decorative background field for the public event registration page.
// Purely presentational: no data, no interaction, hidden from assistive tech.

const dots = [
  { top: "3%", left: "70%", size: 10, color: "bg-register/40" },
  { top: "29%", left: "8%", size: 12, color: "bg-register" },
  { top: "88%", left: "9%", size: 12, color: "bg-gold/70" },
  { top: "91%", left: "62%", size: 12, color: "bg-register/60" },
  { top: "90%", left: "90%", size: 10, color: "bg-hero" },
  { top: "46%", left: "41%", size: 14, color: "bg-hero/50" },
];

const shapes = [
  { top: "2%", left: "26%", rotate: 20, kind: "square" as const, delay: "0s" },
  { top: "3%", left: "92%", rotate: 35, kind: "square" as const, delay: "1.4s" },
  { top: "24%", left: "92%", rotate: 12, kind: "square" as const, delay: "2.1s" },
  { top: "48%", left: "78%", rotate: 0, kind: "triangle" as const, delay: "0.8s" },
  { top: "17%", left: "52%", rotate: 180, kind: "triangle" as const, delay: "2.6s" },
  { top: "62%", left: "96%", rotate: 200, kind: "triangle" as const, delay: "1.1s" },
  { top: "96%", left: "25%", rotate: 45, kind: "square" as const, delay: "3s" },
];

export function EventDecorField() {
  return (
    <div aria-hidden className="pointer-events-none absolute inset-0 overflow-hidden">
      {dots.map((d, i) => (
        <span
          key={`dot-${i}`}
          className={`animate-float absolute rounded-full ${d.color}`}
          style={{
            top: d.top,
            left: d.left,
            width: d.size,
            height: d.size,
            animationDelay: `${i * 0.7}s`,
          }}
        />
      ))}
      {shapes.map((s, i) =>
        s.kind === "square" ? (
          <span
            key={`shape-${i}`}
            className="animate-float border-hero/50 absolute size-4 rounded-[4px] border-2"
            style={{ top: s.top, left: s.left, rotate: `${s.rotate}deg`, animationDelay: s.delay }}
          />
        ) : (
          <span
            key={`shape-${i}`}
            className="animate-float border-r-gold/70 absolute size-0 border-y-8 border-r-[14px] border-y-transparent"
            style={{ top: s.top, left: s.left, rotate: `${s.rotate}deg`, animationDelay: s.delay }}
          />
        ),
      )}
    </div>
  );
}
