import { NotificationBell } from "@/components/notifications/notification-bell"

/**
 * THE NOTIFICATION CIRCLE — the second of the Figma's two white circles, and a
 * SKIN over the workspace's existing notification centre, not a second one.
 * Everything inside is untouched: the same server read under the caller's own
 * session, the same panel, the same mark-read actions, the same RLS.
 *
 * ── why this is a wrapper and not an edit ───────────────────────────────────
 *
 * `components/notifications/notification-center.tsx` belongs to another agent
 * in this redesign, and its trigger takes no `className`. Rather than fork the
 * centre or reach into a file that is not mine, the shell re-skins the trigger
 * from the outside with scoped descendant rules. Each of them beats the utility
 * it overrides on specificity (`.wrapper button` is 0,1,1 against a plain
 * utility's 0,1,0), so the result is stable — but it IS an override, and the
 * durable fix is a `className` slot on the centre's trigger. Flagged in the
 * report.
 *
 * Every class below is written out literally rather than composed from the
 * shared HEADER_CIRCLE constant: Tailwind generates from the source TEXT, and a
 * class name assembled at runtime is a class name that does not exist.
 *
 * ── the dot ─────────────────────────────────────────────────────────────────
 *
 * The Figma marks unread with a plain #FF1212 dot, and that is what this is.
 * The centre's own bubble carries the unread COUNT in digits, and #FF1212
 * cannot legally carry text — white on it measures 3.93:1 and the near-black
 * 4.17:1, both under the 4.5 floor — so the digits are hidden and the bubble
 * becomes the dot the founder drew. Nothing is lost: the exact count is still
 * the button's accessible name (`bellLabel` interpolates it), so a screen
 * reader hears "Notifications, 3 unread" as it always did, and the unread rows
 * are individually marked inside the panel. As a non-text indicator the dot
 * needs 3:1 and measures 3.93:1 on the white circle.
 */
/* Every override below uses the CHILD combinator, never a descendant one.
   NotificationCenter renders its trigger AND its panel inside one wrapper, so
   a `[&_button]` rule reaches the panel's rows too — which turned each row
   into a 56px box and each row's text span into a 12px red dot with
   transparent ink. `[&>div>button]` matches the trigger and nothing else. */
export const HeaderBell = () => (
  <div
    className={[
      // The circle: the design's 70px from lg up, 56 on a tablet, 44 on a phone.
      "[&>div>button]:flex [&>div>button]:size-11 [&>div>button]:shrink-0 [&>div>button]:items-center [&>div>button]:justify-center",
      "sm:[&>div>button]:size-14 lg:[&>div>button]:size-[4.375rem]",
      "[&>div>button]:rounded-full [&>div>button]:border-0 [&>div>button]:bg-card [&>div>button]:text-foreground",
      "[&>div>button]:transition-colors [&>div>button]:duration-150 motion-reduce:[&>div>button]:transition-none",
      "[&>div>button]:hover:bg-brand-wash [&>div>button]:hover:text-brand-ink",
      "[&>div>button]:focus-visible:ring-2 [&>div>button]:focus-visible:ring-ring",
      // The design's 36px glyph in place of the centre's 16px one, 24 below lg.
      "[&>div>button_svg]:size-6 lg:[&>div>button_svg]:size-9",
      // One swing as the panel opens (founder, note 20). The centre's trigger
      // carries aria-expanded rather than a Radix data-state, so that is the
      // hook; the keyframes live in globals.css, and reduced motion stills it.
      "[&>div>button[aria-expanded=true]>svg]:animate-[bell-swing_450ms_ease-in-out]",
      "motion-reduce:[&>div>button[aria-expanded=true]>svg]:animate-none",
      // The count bubble becomes the design's dot: 12px, #FF1212, ringed in the
      // surface it sits on, its digits made invisible rather than removed (the
      // markup is not mine to change, and the aria-label still carries them).
      "[&>div>button>span]:size-3 [&>div>button>span]:min-w-0 [&>div>button>span]:overflow-hidden",
      "[&>div>button>span]:bg-alert [&>div>button>span]:p-0 [&>div>button>span]:text-transparent",
      "[&>div>button>span]:top-1.5 [&>div>button>span]:end-1.5 [&>div>button>span]:ring-2 [&>div>button>span]:ring-card",
    ].join(" ")}
  >
    <NotificationBell />
  </div>
)
