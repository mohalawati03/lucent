/**
 * Word-cascade hero entrance rendered entirely on the server — each word is
 * an aria-hidden span carrying its own animate-hero-enter delay, so the LCP
 * headline animates pre-hydration with zero client JS. WORD-level only:
 * Arabic ligatures forbid glyph splitting, and DOM-order delays keep RTL
 * wrapping native. Trailing joiner is a non-breaking space — a plain space
 * inside an inline-block is stripped and words would run together.
 */
export function StaggeredHeroText({
  text,
  as: Tag = "p",
  baseDelay = 0.2,
  step = 0.06,
  className,
}: {
  text: string
  as?: "h1" | "p"
  baseDelay?: number
  step?: number
  className?: string
}) {
  const words = text.split(" ")

  return (
    <Tag className={className} aria-label={text}>
      {words.map((word, index) => (
        <span
          key={index}
          aria-hidden="true"
          className="animate-hero-enter inline-block"
          style={
            {
              "--hero-delay": `${Math.min(baseDelay + index * step, 1.2)}s`,
            } as React.CSSProperties
          }
        >
          {word}
          {index < words.length - 1 ? " " : ""}
        </span>
      ))}
    </Tag>
  )
}
