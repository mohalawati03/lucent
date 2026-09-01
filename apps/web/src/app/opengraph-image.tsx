import { ImageResponse } from "next/og"

export const alt = "Lucent"
export const size = { width: 1200, height: 630 }
export const contentType = "image/png"

const ANGLES = [0, 60, 120, 180, 240, 300]

/**
 * One language-neutral OG image for all routes: the mark and the latin
 * wordmark (the wordmark is latin in both locales by brand design).
 * Rendered at build time — zero runtime cost.
 */
export default function OpengraphImage() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          justifyContent: "center",
          background: "#151c2c",
          backgroundImage:
            "radial-gradient(520px 320px at 50% 8%, rgba(122,148,196,0.28), transparent 70%)",
        }}
      >
        <svg width="168" height="168" viewBox="0 0 100 100">
          {ANGLES.map((angle) => (
            <polygon
              key={angle}
              points="50,4 59,26 50,42 41,26"
              fill="#d6e0ec"
              transform={`rotate(${angle} 50 50)`}
            />
          ))}
        </svg>
        <div
          style={{
            marginTop: 48,
            display: "flex",
            fontSize: 56,
            color: "#eef2f8",
            letterSpacing: 30,
            // compensate trailing letter-spacing so the word sits centered
            paddingLeft: 30,
          }}
        >
          LUCENT
        </div>
        <div
          style={{
            marginTop: 40,
            width: 260,
            height: 1,
            background:
              "linear-gradient(90deg, rgba(214,224,236,0), rgba(214,224,236,0.7), rgba(214,224,236,0))",
          }}
        />
      </div>
    ),
    { ...size }
  )
}
