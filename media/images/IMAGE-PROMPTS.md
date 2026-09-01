# Lucent — Website Image Prompts

Drop the finished files into THIS folder (`media/images/`) using the exact filenames below.
Claude will pick them up from here, optimize them, and wire them into the site with bilingual
alt text.

| # | File to deliver               | Slot                              | Size (px)   | Aspect |
|---|-------------------------------|-----------------------------------|-------------|--------|
| 1 | `flagship-property-preview.png` | Home — flagship section         | 1600×1200   | 4:3    |
| 2 | `founder-portrait.jpg`        | About — founder letter            | 1200×1500   | 4:5    |
| 3 | `gallery-sketches.jpg`        | About — gallery frame 1           | 1200×1500   | 4:5    |
| 4 | `gallery-muscat-coast.jpg`    | About — gallery frame 2           | 1200×1500   | 4:5    |
| 5 | `gallery-bilingual-desk.jpg`  | About — gallery frame 3           | 1200×1500   | 4:5    |

Generate at the largest size the tool allows, downscale to target. Never upscale.

---

## Brand rules — bake into EVERY generation

- Palette: Lumen `#2c5fae`, Wool `#faf8f4`, Charcoal `#1c2229`, Ice `#5f89ad`,
  Snow `#fefdfb`, Rime `#c8d9e6`, and Comet `#a9c8da`.
- Wool is a small warm accent only (roughly 10–15% maximum), because the page itself is
  already Wool. Let Snow, Rime, Comet, Charcoal, and restrained Lumen carry the images.
- Never use orange, gold, amber, sunset red, or warm brown.
- Mood: calm, premium, unhurried, editorial. Generous negative space. Nothing busy.
- Light: soft, diffuse, slightly hazy. No harsh shadows, no dramatic contrast, no HDR look.
- Style: photographic realism with a medium-format editorial look.

Negative prompt for all:

```
Wool-dominant or beige-dominant scene, warm tones, orange, golden hour,
sunset colors, saturated colors, HDR, dramatic contrast, clutter,
unrequested people's faces, text overlay, watermark, logo
```

---

## 1. `flagship-property-preview.png` — Home flagship section

- 4:3 landscape, export 1600×1200 (generate 2048×1536 if possible)
- Sits beside/under the overlapping glass copy panel on the home page
- Replaces `flagship-school-preview.jpg` (the site serves the old school image until this file is delivered; the flagship is now Property & Rentals)

```
A modern laptop clearly facing left on a cool Rime-and-Comet glass desk, photographed so
the keyboard and screen plane point toward the left side of frame and the hinge recedes
toward the right, displaying a calm property-management dashboard
interface with a list of rental units and occupancy cards, soft ice-blue and white UI with
an Arabic-and-English layout, photographed at a
slight angle in soft diffuse morning light from a large window, layered pale-blue walls,
Charcoal structure, Snow highlights, restrained Lumen accents, only a trace of Wool, airy
minimal workspace, shallow depth of field, editorial product photography, cool
color grade, no visible brand names, no readable text on screen
```

NOTE: this slot ultimately deserves a REAL screenshot of the actual Property & Rentals
system once it exists. Use the generated image only as an interim stand-in.

## 2. `founder-portrait.jpg` — About, founder letter

- 4:5 vertical, export 1200×1500

STRONG RECOMMENDATION: use a real photograph of the founder. An AI-generated face beside a
personally signed letter undermines the letter.

Brief for the real shoot:

```
Vertical portrait, waist-up, seated at a clean desk or standing by a bright window, soft
diffuse daylight, silk-white or pale gray background, plain dark or muted clothing, calm
confident expression, cool color grade matching a white-and-ice-blue website, no props,
shallow depth of field.
```

If a temporary AI stand-in is truly needed, generate it faceless:

```
A person seen from behind at a minimal white desk, looking toward a bright window with soft
white light, sketchbook and laptop on the desk, silk-white room with pale ice-blue accents,
calm editorial photography, cool color grade, vertical composition
```

## 3. `gallery-sketches.jpg` — About gallery, "Sketches and wireframes on paper"

- 4:5 vertical, export 1200×1500

```
Overhead view of hand-drawn app wireframes and interface sketches on white paper, a fine
pencil and a cool-gray fineliner resting on the pages, traces of Arabic and English
annotations, clean white desk, soft diffuse daylight, silk-white and pale blue-gray tones,
minimal editorial flat-lay photography, shallow depth of field at the edges, calm and precise
mood, cool color grade
```

## 4. `gallery-muscat-coast.jpg` — About gallery, "Muscat coastline light"

- 4:5 vertical, export 1200×1500

```
The Muscat coastline in early morning haze, pale rocky Hajar mountains meeting a calm
silver-blue sea, white low-rise buildings of Muttrah in the far distance, soft veiled light,
gentle mist, silk-white sky, cool blue-gray water, minimal vertical composition with generous
sky, serene editorial landscape photography, cool color grade, no boats, no people
```

## 5. `gallery-bilingual-desk.jpg` — About gallery, "Bilingual working desk"

- 4:5 vertical, export 1200×1500

```
A minimal white desk with an open notebook showing handwritten Arabic on one page and English
on the facing page, a keyboard partially visible, a small glass of water, soft window light
from the side, silk-white and pale ice-blue palette, calm editorial still-life photography,
vertical composition, shallow depth of field, cool color grade
```

(A glass of water on purpose. Coffee or tea would add warm browns that break the palette.)
