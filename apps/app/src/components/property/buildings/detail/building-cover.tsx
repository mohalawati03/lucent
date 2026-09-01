import { Building2Icon } from "lucide-react"

import { cn } from "@/lib/utils"

/**
 * THE BUILDING'S COVER — the header band the record opens with (§9).
 *
 * ── the honest empty state, and why every building is in it today ────────────
 *
 * The brief asks for a photo band fed by `public.buildings.image_url`. THAT
 * COLUMN DOES NOT EXIST. `buildings` in 0004_property_core.sql carries name,
 * address, area, governorate, municipality and plot numbers, lat/long, year
 * built and the two unit counters, and no migration since adds an image — the
 * only `image_url` in this schema is on `cheques` (0013). Selecting a column
 * Postgres does not have would 400 the whole page, and inventing a migration is
 * a schema change this pass is not allowed to make. So the band ships as its
 * EMPTY STATE, which is what every building would be wearing on day one anyway,
 * and the photo slot is here, wired and documented, for the day the column
 * lands: pass `imageUrl` and the ground becomes the photograph.
 *
 * An honest empty state is not a grey rectangle apologising for a missing file.
 * A record with no photograph is not a record with a hole in it, so the band
 * says nothing about photographs at all: it is a COVER, in the office's own
 * colour — the brand wash, a faint diagonal rule in the brand's hue, and the
 * building mark — the same way a bound document has a cover before it has a
 * picture on it. Nothing here is a status, nothing here is data, so nothing here
 * can be misread as either; it is `aria-hidden` for exactly that reason, and the
 * building's name, address and facts are read from the identity card below it,
 * where a screen reader meets them once.
 *
 * The tint is the CLIENT's colour and the client's alone (--brand-wash /
 * --brand-ink), never a hex: a maroon office gets a maroon cover, and the
 * neutral palette around it does not move.
 */

/** The faint architectural rule: the brand's own ink at 8%, at 45°, 10px apart.
 *  Mixed rather than set at an opacity so it composites the same on the porcelain
 *  card in light and on the lifted slate at night. */
const RULE = "color-mix(in oklab, var(--brand-ink) 8%, transparent)"

export const BuildingCover = ({
  imageUrl,
  className,
}: {
  /**
   * The building's photograph, when the schema grows one. Until then no caller
   * passes it and every building wears the cover above.
   */
  imageUrl?: string | null
  className?: string
}) => (
  <div
    aria-hidden
    className={cn(
      "relative isolate h-28 w-full overflow-hidden rounded-card bg-brand-wash sm:h-36 lg:h-44",
      className
    )}
    /* The photograph is a CSS background rather than an <img>, and that is the
       right technique rather than a shortcut: this band is decorative — the
       building's name, address and facts are all read from the card below — so
       the picture carries no alt text and belongs to the box, not to the
       document. It also means the empty state and the photographed state are
       the same element with a different ground. */
    style={{
      backgroundImage: imageUrl
        ? `url("${encodeURI(imageUrl)}")`
        : `repeating-linear-gradient(45deg, ${RULE} 0, ${RULE} 1px, transparent 1px, transparent 10px)`,
      backgroundSize: imageUrl ? "cover" : undefined,
      backgroundPosition: imageUrl ? "center" : undefined,
    }}
  >
    {!imageUrl && (
      <>
        {/* The mark, cropped by the band's own edge so the cover reads as a
            detail of something larger rather than as a centred icon in a box. */}
        <Building2Icon
          className="absolute -bottom-8 end-6 size-40 text-brand-ink/10 sm:size-52 lg:size-64"
          strokeWidth={1}
        />
        <div className="absolute bottom-5 start-6 flex size-12 items-center justify-center rounded-circle bg-card sm:size-14">
          <Building2Icon className="size-6 text-brand-ink sm:size-7" strokeWidth={1.5} />
        </div>
      </>
    )}
  </div>
)
