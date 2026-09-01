import { ImageResponse } from "next/og"

export const size = { width: 180, height: 180 }
export const contentType = "image/png"

const ANGLES = [0, 60, 120, 180, 240, 300]

export default function AppleIcon() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          background: "#171e2e",
        }}
      >
        <svg width="124" height="124" viewBox="0 0 100 100">
          {ANGLES.map((angle) => (
            <polygon
              key={angle}
              points="50,4 59,26 50,42 41,26"
              fill="#d6e0ec"
              transform={`rotate(${angle} 50 50)`}
            />
          ))}
        </svg>
      </div>
    ),
    { ...size }
  )
}
