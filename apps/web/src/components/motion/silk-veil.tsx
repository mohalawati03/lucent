"use client"

import * as React from "react"
import { useTheme } from "@/components/theme-provider"

import { HERO_LIGHT_REFERENCE } from "@/components/shared/hero-shell"
import { cn } from "@/lib/utils"

/**
 * "Silk veil" — a calm WebGL silk/aurora background in brand colors, adapted
 * from a shader concept into a background-only layer. It renders BEHIND the
 * existing CSS aurora: if WebGL is unavailable or fails, the canvas simply
 * stays transparent and the CSS aurora remains. Reduced motion renders a
 * single static frame. The loop pauses while offscreen; DPR is capped.
 */

const VERTEX_SHADER = `
attribute vec2 position;
void main() { gl_Position = vec4(position, 0.0, 1.0); }
`

const FRAGMENT_SHADER = `
precision highp float;

uniform vec2 u_res;
uniform vec2 u_mouse;
uniform float u_time;
uniform float u_speed;
uniform float u_intensity;
uniform float u_grain;
uniform float u_vignette;
uniform float u_mouseInfluence;
uniform float u_invert;
// canvas height over the home hero's reference height: multiplying the silk
// coordinates by it pins every ribbon to ONE physical size, so a shorter
// hero shows the same large light through a smaller window (founder's call:
// the interior heroes' lights must not scale down). 1.0 = the old behaviour.
uniform float u_refScale;
uniform vec3 u_base;
uniform vec3 u_mid;
uniform vec3 u_sheen;
uniform vec3 u_accent;

float hash(vec2 p) {
  return fract(sin(dot(p, vec2(41.93, 289.17))) * 43758.5453123);
}

float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  float a = hash(i);
  float b = hash(i + vec2(1.0, 0.0));
  float c = hash(i + vec2(0.0, 1.0));
  float d = hash(i + vec2(1.0, 1.0));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

float fbm(vec2 p) {
  float value = 0.0;
  float amp = 0.5;
  mat2 rot = mat2(0.82, 0.57, -0.57, 0.82);
  for (int i = 0; i < 5; i++) {
    value += amp * noise(p);
    p = rot * p * 2.03;
    amp *= 0.5;
  }
  return value;
}

float ribbon(vec2 p, float offset, float width, float softness) {
  float y = p.y + sin(p.x * 1.8 + offset) * 0.18;
  /* the detail wave, at 2.6 not 4.2: the higher harmonic put a visible
     ripple INSIDE each ribbon's shoulder that scanned as banding the moment
     the veils moved. One-and-a-half octaves above the carrier is enough to
     keep the silk from reading as a plain sine, without a frequency the
     shoulder's smoothstep turns into contour lines. */
  y += sin(p.x * 2.6 - offset * 0.7) * 0.03;
  return smoothstep(width + softness, width, abs(y));
}

void main() {
  vec2 uv = gl_FragCoord.xy / u_res;
  float aspect = u_res.x / max(u_res.y, 1.0);
  // frame stays normalised to THIS canvas (the vignette must hug its own
  // edges); p carries the pinned-size silk world the ribbons live in
  vec2 frame = (uv - 0.5) * vec2(aspect, 1.0);
  vec2 p = frame * u_refScale;

  vec2 mouse = (u_mouse - 0.5) * vec2(aspect, 1.0) * u_refScale;
  float t = u_time * 0.12 * u_speed;
  float pointerFalloff = smoothstep(0.72, 0.0, length(p - mouse));
  p += (mouse - p) * pointerFalloff * 0.05 * u_mouseInfluence;

  vec2 silk = p;
  silk.x += fbm(p * 1.6 + vec2(t * 0.8, -t * 0.35)) * 0.16;
  silk.y += fbm(p * 2.2 + vec2(-t * 0.25, t * 0.7)) * 0.10;

  // A ribbon's broad shoulder is what makes it read as LIGHT spilling across
  // a dark ground. Over a white ground the same shoulder just hazes the whole
  // frame, so the wash palette draws the identical ribbons with a tighter
  // falloff and they stay ribbons. u_invert = 0 leaves this at exactly 1.0.
  float soft = mix(1.0, 0.42, u_invert);
  float veilA = ribbon(silk + vec2(-0.18, 0.08), t * 2.1, 0.055, 0.22 * soft);
  float veilB = ribbon(silk * vec2(0.86, 1.18) + vec2(0.2, -0.14), -t * 2.8 + 1.7, 0.038, 0.18 * soft);
  float veilC = ribbon(silk * vec2(1.18, 0.9) + vec2(-0.08, 0.24), t * 1.4 - 2.1, 0.03, 0.16 * soft);

  float atmosphere = fbm(p * 1.35 + vec2(t * 0.22, -t * 0.1));
  /* the sheen's frequencies all stepped down (7.5/4.0/2.5 -> 4.5/2.5/1.6):
     at the old pitch the pearlescent stripes were narrow enough to alias
     against the 0.75-DPR upscale and read as a travelling interference
     wave — the "disturbance" the founder saw. Wider, slower stripes carry
     the same iridescence with nothing for the upscaler to beat against. */
  float pearlescent = pow(max(0.0, sin((p.x - p.y) * 4.5 + atmosphere * 2.5 - t * 1.6)), 5.0);

  vec3 ground = mix(u_base, u_mid, smoothstep(-0.45, 0.75, p.y + atmosphere * 0.75));

  // ADDITIVE: light poured ONTO a dark ground. The night palettes.
  vec3 lit = ground;
  lit += u_accent * veilA * 0.55 * u_intensity;
  lit += u_sheen * veilB * 0.5 * u_intensity;
  lit += mix(u_sheen, u_accent, 0.35) * veilC * 0.35 * u_intensity;
  lit += u_sheen * pearlescent * 0.06 * u_intensity;
  lit += u_sheen * pointerFalloff * 0.06 * u_mouseInfluence;

  // WASH: the same ribbons, tinting a ground that is already at full
  // brightness. Adding to white returns white, so on the light palette the
  // veils have to CARRY colour into the air instead of light onto a dark.
  vec3 wash = ground;
  wash = mix(wash, u_accent, clamp(veilA * 0.6 * u_intensity, 0.0, 1.0));
  wash = mix(wash, u_sheen, clamp(veilB * 0.5 * u_intensity, 0.0, 1.0));
  wash = mix(wash, mix(u_sheen, u_accent, 0.35), clamp(veilC * 0.38 * u_intensity, 0.0, 1.0));
  wash = mix(wash, u_sheen, clamp(pearlescent * 0.2 * u_intensity, 0.0, 1.0));
  wash = mix(wash, u_sheen, pointerFalloff * 0.1 * u_mouseInfluence);

  vec3 col = mix(lit, wash, u_invert);

  float vignette = smoothstep(1.25, 0.22, length(frame));
  col = mix(col, u_base, (1.0 - vignette) * u_vignette);

  // half the grain over a white ground: on a dark base both halves of the
  // speckle show, on white only the darkening half can, so full strength
  // reads as dirt rather than as air.
  float grain = (hash(gl_FragCoord.xy + t * 90.0) - 0.5) * 0.08 * u_grain * mix(1.0, 0.5, u_invert);
  col += grain;

  // Interleaved-gradient dither, ~1.5 LSB of the 8-bit output. The ramps in
  // this shader are shallower than a level per pixel, so quantisation draws
  // them as contour lines that CRAWL while the veils drift. Blue-noise-like
  // and time-free on purpose: it breaks the contours without shimmering, and
  // the reduced-motion still frame gets exactly the same treatment.
  float dither = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) - 0.5;
  col += dither * (1.5 / 255.0);

  gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}
`

type Palette = {
  base: [number, number, number]
  mid: [number, number, number]
  sheen: [number, number, number]
  accent: [number, number, number]
  intensity: number
  vignette: number
  /** 1 = the ribbons TINT a bright ground; 0 (default) = they ADD light. */
  invert?: number
}

const hex = (value: string): [number, number, number] => [
  parseInt(value.slice(1, 3), 16) / 255,
  parseInt(value.slice(3, 5), 16) / 255,
  parseInt(value.slice(5, 7), 16) / 255,
]

/* Brand palettes — midnight navy silk in dark, pearl-ice silk in light.
   The tall bottom fade (below) handles melting the hero into the page. */
const PALETTES: Record<"dark" | "light", Palette> = {
  dark: {
    /* The original Calm Light night, restored. The values these replaced
       (#12171f / #1b2434) were tuned to sit ON the warm era's dark page,
       which no longer exists; against the restored page (#0f151e) they read
       as flat charcoal. These sit ~0.03 oklch L above the page with roughly
       twice the chroma at hue ~265, so the hero reads as LIT night air
       rather than as a darker rectangle. */
    base: hex("#152238"),
    mid: hex("#1b2c48"),
    sheen: hex("#c8d9e6"),
    accent: hex("#5f7f9d"),
    intensity: 0.42,
    vignette: 0.55,
  },
  light: {
    /* INVERTED, by the founder's call. It used to be an ice-blue ground with
       WHITE light moving through it (base #eef3f9 / mid #dde7f3 / sheen
       #ffffff / accent #a9c0da). It is now the reverse: a WHITE ground with
       ICY BLUE light moving through it — so the relationship is swapped, not
       the family. Snow is the air, Frost is the faint cool at the top edge
       (and the page's own colour, so the hero never fights the sections
       under it), Rime carries the soft veils and Comet the deep ones. Brand
       hues only; nothing here is a new colour.
       intensity rises 0.6 -> 1.0 because the wash path scales a MIX factor
       rather than an added light, so 0.6 left the ribbons almost invisible
       against white. The darkest pixel three overlapping veils can produce
       is ~#c4dcee, where Ice still measures 5.0:1 — see the header note.
       Base rides the page's Wool, back on #faf8f4 with the site ground (the
       founder's call — the platform keeps #f5f1ea, this site does not); mid
       holds the same half-step below it that it always kept, so the veil
       still melts into the page it sits on. */
    base: hex("#faf8f4"),
    mid: hex("#f5f1ea"),
    sheen: hex("#c8d9e6"),
    accent: hex("#9db9cc"),
    intensity: 1,
    vignette: 0.2,
    invert: 1,
  },
}

const emptySubscribe = () => () => {}

export function SilkVeil({
  className,
  scrim = true,
  plain = false,
}: {
  className?: string
  /** The soft readability scrim behind centered content — off for bands. */
  scrim?: boolean
  /** Canvas only — no scrim, no edge fades. The hero's overlays are sized
   *  for a full viewport; inside a CARD (the yearly plan) they blanked the
   *  silk almost completely, which is how "same as the hero" arrived
   *  looking like nothing was moving at all (founder). */
  plain?: boolean
}) {
  const { resolvedTheme } = useTheme()
  const mounted = React.useSyncExternalStore(
    emptySubscribe,
    () => true,
    () => false
  )
  const containerRef = React.useRef<HTMLDivElement>(null)
  const canvasRef = React.useRef<HTMLCanvasElement>(null)
  const [ready, setReady] = React.useState(false)
  const readyRef = React.useRef(false)

  const theme: "dark" | "light" = resolvedTheme === "dark" ? "dark" : "light"

  /* WebGL waits for the page to settle. Compiling the shaders and drawing
     the first frames during hydration lengthened a phone's first seconds of
     unresponsiveness; the CSS aurora under the canvas carries the hero until
     the silk fades in (the canvas already fades over a second). */
  const [settled, setSettled] = React.useState(false)
  React.useEffect(() => {
    if (typeof window.requestIdleCallback === "function") {
      const id = window.requestIdleCallback(() => setSettled(true), { timeout: 1500 })
      return () => window.cancelIdleCallback(id)
    }
    const id = window.setTimeout(() => setSettled(true), 300)
    return () => window.clearTimeout(id)
  }, [])

  React.useEffect(() => {
    if (!mounted || !settled) return
    const container = containerRef.current
    const canvas = canvasRef.current
    if (!container || !canvas) return

    const palette = PALETTES[theme]
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches

    const mouse = { x: 0.5, y: 0.5 }
    const targetMouse = { x: 0.5, y: 0.5 }
    const visible = { current: true }

    const handlePointerMove = (event: PointerEvent) => {
      const rect = container.getBoundingClientRect()
      targetMouse.x = (event.clientX - rect.left) / rect.width
      targetMouse.y = 1 - (event.clientY - rect.top) / rect.height
    }
    const handlePointerLeave = () => {
      targetMouse.x = 0.5
      targetMouse.y = 0.5
    }

    let gl: WebGLRenderingContext | null = null
    let rafId = 0
    let cleanupGL = () => {}

    try {
      /* failIfMajorPerformanceCaveat: no context where the browser would
         draw this shader on the CPU (no GPU, or a blocklisted driver). A
         full-screen fragment shader redrawn every frame in software is a
         device working hard for a backdrop, so those visitors get the CSS
         aurora underneath, as when WebGL is missing. Headless test browsers
         (Lighthouse, PageSpeed) render without a GPU too, and now measure
         the page they would actually be given. */
      gl = canvas.getContext("webgl", { antialias: false, alpha: false, failIfMajorPerformanceCaveat: true })
      if (!gl) return

      const compile = (type: number, source: string) => {
        const shader = gl!.createShader(type)
        if (!shader) return null
        gl!.shaderSource(shader, source)
        gl!.compileShader(shader)
        if (!gl!.getShaderParameter(shader, gl!.COMPILE_STATUS)) {
          gl!.deleteShader(shader)
          return null
        }
        return shader
      }

      const vertexShader = compile(gl.VERTEX_SHADER, VERTEX_SHADER)
      const fragmentShader = compile(gl.FRAGMENT_SHADER, FRAGMENT_SHADER)
      if (!vertexShader || !fragmentShader) return

      const program = gl.createProgram()
      if (!program) return
      gl.attachShader(program, vertexShader)
      gl.attachShader(program, fragmentShader)
      gl.linkProgram(program)
      if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return
      gl.useProgram(program)

      const position = gl.getAttribLocation(program, "position")
      const buffer = gl.createBuffer()
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer)
      gl.bufferData(
        gl.ARRAY_BUFFER,
        new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]),
        gl.STATIC_DRAW
      )
      gl.enableVertexAttribArray(position)
      gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0)

      const u = (name: string) => gl!.getUniformLocation(program, name)
      const uRes = u("u_res")
      const uMouse = u("u_mouse")
      const uTime = u("u_time")
      const uSpeed = u("u_speed")
      const uIntensity = u("u_intensity")
      const uGrain = u("u_grain")
      const uVignette = u("u_vignette")
      const uMouseInfluence = u("u_mouseInfluence")
      const uRefScale = u("u_refScale")

      gl.uniform3f(u("u_base"), ...palette.base)
      gl.uniform3f(u("u_mid"), ...palette.mid)
      gl.uniform3f(u("u_sheen"), ...palette.sheen)
      gl.uniform3f(u("u_accent"), ...palette.accent)
      gl.uniform1f(uIntensity, palette.intensity)
      gl.uniform1f(uVignette, palette.vignette)
      gl.uniform1f(uGrain, 0.5)
      gl.uniform1f(uSpeed, reducedMotion ? 0 : 1)
      gl.uniform1f(uMouseInfluence, reducedMotion ? 0 : 1)
      gl.uniform1f(u("u_invert"), palette.invert ?? 0)

      const resize = () => {
        /* 0.75, not 1.5. This is soft drifting light with no edge anyone can
           resolve, so it is drawn at three quarters of CSS pixels and let the
           GPU scale it up — a quarter of the fragments of the old cap, and
           indistinguishable on screen. The fragment shader runs 15 octaves of
           noise per pixel, so fragment count IS the cost. */
        const dpr = Math.min(window.devicePixelRatio || 1, 1) * 0.75
        const rect = container.getBoundingClientRect()
        canvas.width = Math.max(1, Math.floor(rect.width * dpr))
        canvas.height = Math.max(1, Math.floor(rect.height * dpr))
        gl!.viewport(0, 0, canvas.width, canvas.height)
        gl!.uniform2f(uRes, canvas.width, canvas.height)
        /* the pin (HERO_LIGHT_REFERENCE): the theme veils measure themselves
           against the home hero's silk canvas on this same viewport, so the
           ribbons hold one physical size on every page — 1 on the home hero
           by construction, under 1 on the shorter heroes and bands, which
           draws the same large light through their smaller windows. */
        const { minHeightViewportFraction, headerPx, overdraw } =
          HERO_LIGHT_REFERENCE
        const referencePx =
          (window.innerHeight * minHeightViewportFraction + headerPx) * overdraw
        gl!.uniform1f(uRefScale, rect.height / Math.max(referencePx, 1))
      }
      resize()
      const resizeObserver = new ResizeObserver(resize)
      resizeObserver.observe(container)

      const intersectionObserver = new IntersectionObserver(([entry]) => {
        visible.current = entry?.isIntersecting ?? true
      })
      intersectionObserver.observe(container)

      const start = performance.now()

      /* THE CLOCK BREATHES, IT NEVER COUNTS UP FOREVER. u_time used to be
         plain seconds-since-mount, and every term in the shader multiplies
         it into trig phases and noise-space offsets — all of which lose
         float precision as the number grows. On GPUs that quietly demote
         fragment "highp" (most phones, some laptops) the motion falls
         below one representable step after a few minutes and the silk
         visibly STUTTERS — the founder's "after a while it starts
         stuttering". A cosine ping-pong keeps the uploaded clock inside
         [0, CYCLE] forever: the drift eases to a momentary rest and flows
         back, velocity continuous at the turns, and the shader never
         leaves the numeric range its first minutes render smoothly. */
      const CYCLE = 300

      /* ~30fps. The veils take seconds to cross the frame; at 60 the extra
         frames are invisible and simply double the GPU and main-thread cost,
         which on a page carrying three of these canvases is what a visitor
         feels as lag while scrolling. */
      const FRAME_MS = 1000 / 30
      let lastDraw = 0

      const render = (now: number) => {
        rafId = requestAnimationFrame(render)
        if (!visible.current) return
        if (now - lastDraw < FRAME_MS) return
        lastDraw = now

        mouse.x += (targetMouse.x - mouse.x) * 0.045
        mouse.y += (targetMouse.y - mouse.y) * 0.045

        const raw = (now - start) / 1000
        const phase = raw % (2 * CYCLE)
        const elapsed = reducedMotion
          ? 8
          : CYCLE * 0.5 * (1 - Math.cos((Math.PI * phase) / CYCLE))
        gl!.uniform2f(uMouse, mouse.x, mouse.y)
        gl!.uniform1f(uTime, elapsed)
        gl!.drawArrays(gl!.TRIANGLE_STRIP, 0, 4)

        // ONCE, not every frame. This used to call setState on every
        // animation frame of every canvas — three of them on the home page, so
        // ~180 React updates a second forever. React bails out on the unchanged
        // value, but it still runs the update path each time, and that was a
        // real share of a 19fps scroll.
        if (!readyRef.current) {
          readyRef.current = true
          setReady(true)
        }
        if (reducedMotion) cancelAnimationFrame(rafId)
      }
      rafId = requestAnimationFrame(render)

      container.addEventListener("pointermove", handlePointerMove, { passive: true })
      container.addEventListener("pointerleave", handlePointerLeave, { passive: true })

      cleanupGL = () => {
        cancelAnimationFrame(rafId)
        resizeObserver.disconnect()
        intersectionObserver.disconnect()
        gl!.deleteBuffer(buffer)
        gl!.deleteProgram(program)
        gl!.deleteShader(vertexShader)
        gl!.deleteShader(fragmentShader)
      }
    } catch {
      // WebGL unavailable — the CSS aurora behind this layer remains visible.
      return
    }

    return () => {
      container.removeEventListener("pointermove", handlePointerMove)
      container.removeEventListener("pointerleave", handlePointerLeave)
      cleanupGL()
    }
  }, [mounted, settled, theme])

  return (
    <div
      ref={containerRef}
      aria-hidden="true"
      className={cn("pointer-events-none absolute inset-0 overflow-hidden", className)}
    >
      <canvas
        ref={canvasRef}
        className={cn(
          "block h-full w-full transition-opacity duration-1000",
          ready ? "opacity-100" : "opacity-0"
        )}
      />
      {/* soft scrim behind the content column keeps text readable over ribbons */}
      {scrim && !plain ? (
        <div className="bg-background/25 absolute start-1/2 top-1/2 size-[42rem] -translate-y-1/2 rounded-full blur-3xl ltr:-translate-x-1/2 rtl:translate-x-1/2" />
      ) : null}
      {!plain && (
        <>
          {/* soft blend into the page background at the bottom edge */}
          <div className="from-background absolute inset-x-0 bottom-0 h-[65%] bg-gradient-to-t to-transparent" />
          {/* And the TOP edge, for the same reason the bottom has one. The sticky
              header is 64px tall and the hero begins at exactly y=64, so the header
              shows the PAGE while the hero shows the SILK — and the silk's base sits
              a step above the page, which drew a hard line across the full width in
              dark (ΣΔRGB 56 against light's 31). A short fade from the page colour
              dissolves that join without touching the palette: the original values
              are preserved exactly, only the seam they always had is gone. */}
          <div className="from-background absolute inset-x-0 top-0 h-24 bg-gradient-to-b to-transparent" />
        </>
      )}
    </div>
  )
}
