"use client"

import * as React from "react"
import { Popover, Select as SelectPrimitive } from "radix-ui"
import { Command } from "cmdk"
import { useTranslations } from "next-intl"
import { CheckIcon, ChevronDownIcon, ChevronUpIcon, SearchIcon } from "lucide-react"

import { cn } from "@/lib/utils"
import { popoverMotionClass } from "@/components/shared/overlay"
import { inputVariants } from "@/components/ui/input"
import { CONTROL_PANEL, CONTROL_TRIGGER } from "@/components/ui/control"

/**
 * The styled select POPOVER (Phase 6 #9) — the DEFAULT select of the workspace.
 *
 * The office's note was blunt: every dropdown it opened was a grey
 * operating-system box that owed nothing to the client's brand, showed no hover
 * state, and gave no mark against the choice already made. So this is the
 * control a reader meets, wherever a select is a CHOICE the reader makes:
 * the dashboard's period and building, the roster's role, the organisation's
 * language and ledger currency.
 *
 * It posts in a form. Radix mounts a visually-hidden native <select> carrying
 * `name` beside the trigger whenever the control is inside a form, so a server
 * action reads the same FormData key it always did — nothing about a submit
 * path changes when a call site switches over, only what the reader sees. The
 * one requirement it adds is that the caller be a client component and hold the
 * value (a form field that used `defaultValue` keeps one `useState`).
 *
 * `ui/select.tsx` (the native element) remains for the two cases this cannot
 * serve: a select rendered from a SERVER component, and a long machine list
 * (the CSV column mapper) where the operating system's own picker really is the
 * better instrument. Those are named at their call sites, not left silently.
 *
 * What it gives that the native control cannot:
 *
 *   - A visible hover/keyboard-highlight in the client's brand wash with the
 *     measured brand ink on it (the same pair the active nav item wears), so
 *     moving through the list is unmistakable.
 *   - A tick on the chosen row, so the current value is legible in the list and
 *     not only in the closed trigger.
 *   - RTL that is actually correct: Radix reads direction from context, and the
 *     app mounts DirectionProvider at the root, so the panel anchors and the
 *     arrow keys run the right way in Arabic with no branch here. Every inset
 *     below is logical (ps/pe/start/end), so this file has zero rtl: overrides.
 *   - Full keyboard behaviour for free (type-ahead, Home/End, Escape, roving
 *     focus) — Radix's, not a hand-rolled listbox's.
 *
 * Both palettes come from the tokens; the 44px coarse-pointer floor is the same
 * convention the rest of the app uses; the open/close motion is the shared
 * enter/exit utilities, which the global reduced-motion kill-switch zeroes.
 *
 * OWNERSHIP: this primitive is shared. Call sites COMPOSE it and pass at most a
 * width; nothing outside this file restyles the panel or the rows, so the menus
 * in the workspace cannot drift apart one call site at a time.
 *
 * ── The searchable variant (P1) ───────────────────────────────────────────────
 * `<SelectMenu searchable>` — or `<Combobox>` directly — is the same closed
 * control over a filterable list, for the lists that grow with the DATA rather
 * than with the product: buildings, owners, units, tenants. Forty buildings in a
 * Radix Select means type-ahead on the first letter and a lot of scrolling; the
 * same forty behind one search field is two keystrokes. Below roughly a dozen
 * fixed options (a role, a period, a currency) the plain SelectMenu is better —
 * a search field over five rows is ceremony, and the office's note was that this
 * product must never make a person operate machinery to answer a simple
 * question.
 *
 * The two share ONE trigger class (`selectTriggerClass`), so the closed control
 * is pixel-identical whichever implementation is behind it and a call site can
 * add `searchable` later without the form moving.
 *
 * ── The dress (founder notes 12 and 15) ──────────────────────────────────────
 * The closed control's DEFAULT skin is the dashboard filters' pill — the
 * "Last 12 months" / "All buildings" dress out of `ui/control.ts` — because the
 * founder kept meeting selects that had each invented their own box. The pill is
 * the default rather than a variant: a call site gets it by doing nothing, and a
 * dense form that genuinely needs the input geometry opts out through
 * `className`, which lands last and wins.
 */

export type SelectMenuOption = {
  value: string
  label: string
  /** A quiet second line — a count, a code, a date range. Optional. */
  hint?: string
  disabled?: boolean
}

export type SelectMenuGroup = {
  label: string
  options: SelectMenuOption[]
}

/* ── styled parts ─────────────────────────────────────────────────────────── */

const SelectMenuRoot = SelectPrimitive.Root
const SelectMenuValue = SelectPrimitive.Value
const SelectMenuGroupRoot = SelectPrimitive.Group

/**
 * The closed control, as a class string, because TWO implementations wear it —
 * the Radix Select trigger below and the Combobox's button. Written once so the
 * plain and the searchable select cannot drift into two different-looking
 * controls.
 *
 * Sized from `inputVariants` so a select and a text input standing beside it in
 * a filter row are the same height without either restating it — including the
 * coarse-pointer bump and the iOS zoom guard.
 *
 * `w-auto` is the common override in a filter row; the default stays full width
 * so a form column behaves.
 */
const selectTriggerClass = cn(
  inputVariants(),
  /* THE DRESS: the dashboard filters' pill, imported from control.ts so this
     trigger and the "Last 12 months" menu can never drift apart. It sits AFTER
     inputVariants — so the pill's height, radius, surface and 2xs type replace
     the input's — and BEFORE the caller's className, so a dense layout can
     still opt back into the input dress (`h-8 rounded-md border border-border
     px-2.5`) without this file growing a size prop. */
  CONTROL_TRIGGER,
  /* The dress says `w-auto` because a filter pill hugs its label; a form
     column needs the opposite. Width is LAYOUT, not the dress, so full width
     stays the default here and filter rows keep passing `w-auto` as they
     always did. */
  "w-full",
  /* The group is what lets the caret read the trigger's open state. It has to
     come from here: Radix's Select.Icon renders a plain span with no data-state
     of its own, so the `data-[state=open]:rotate-180` this file used to put
     directly on the chevron never matched anything and the caret has been
     sitting still since the control shipped. */
  "group/select-trigger",
  "flex cursor-pointer items-center justify-between gap-2 text-start whitespace-nowrap",
  /* The value is the only flexible child (the caret is shrink-0), so it is
     the one that must be allowed to shrink and clip. Without this a long
     building name would push the control past its max-width instead of
     truncating inside it, which is what the native <select> did for free. */
  "[&>span]:min-w-0 [&>span]:truncate",
  /* With the pill's border-0 the two border states here are dormant; they wake
     only for a caller that opts back into the bordered input dress. The open
     RING is alive in both dresses, so an open pill still visibly answers. */
  "hover:border-ring/60 data-[state=open]:border-ring data-[state=open]:ring-2 data-[state=open]:ring-ring/30",
  "data-[placeholder]:text-muted-foreground"
)

/**
 * THE QUIET DRESS — the organisation form's default-language field, its ledger
 * currency, and the display-currency preview beside them (founder notes 42,
 * 32a and 32b). Written here rather than restated at three call sites, because
 * that is exactly how the three drifted apart the last time.
 *
 * It says three things:
 *
 *   1. `bg-transparent` — the fill IS the card behind it and can never drift a
 *      shade off it, which is what note 42 asked for over the raised pill;
 *   2. `border border-border` — the one hairline that says "control". This is
 *      the border the founder picked out of the default-language field and
 *      asked for everywhere (note 32b), and it is the same token the fields,
 *      the textareas, the date pickers and the import controls now carry;
 *   3. NO HOVER COLOUR AT ALL (note 32a). The instruction was blunt: the
 *      background must be identical on hover, only the caret and the text may
 *      respond. So CONTROL_TRIGGER's 82/18 tint AND the trigger's
 *      `hover:border-ring/60` are both cancelled.
 *
 * The cancellation carries the `!` marker rather than trusting utility order:
 * an arbitrary-value `hover:bg-[color-mix(…)]` is generated after a static
 * `hover:bg-transparent`, so without it the tint would win the cascade even
 * once tailwind-merge has deduplicated the class list.
 *
 * The caret still turns over when the panel opens, and the open ring still
 * fires — those are the responses the founder left standing.
 */
export const QUIET_SELECT_TRIGGER =
  "border border-border bg-transparent hover:border-border! hover:bg-transparent!"

const SelectMenuTrigger = ({
  className,
  children,
  ...props
}: React.ComponentProps<typeof SelectPrimitive.Trigger>) => (
  <SelectPrimitive.Trigger
    data-slot="select-menu-trigger"
    className={cn(selectTriggerClass, className)}
    {...props}
  >
    {children}
    <SelectPrimitive.Icon asChild>
      {/* The caret turns over while the panel is open — the same grammar as the
          quick-add "+", so every disclosure in the app reads the same way. */}
      <ChevronDownIcon
        className="size-4 shrink-0 text-muted-foreground transition-transform duration-200 group-data-[state=open]/select-trigger:rotate-180 motion-reduce:transition-none"
        aria-hidden
      />
    </SelectPrimitive.Icon>
  </SelectPrimitive.Trigger>
)

const scrollButtonClass =
  "flex h-6 cursor-default items-center justify-center text-muted-foreground"

/**
 * The panel. `position="popper"` (not the native-alike "item-aligned") so the
 * menu is anchored to the trigger and can be measured: the two CSS variables
 * below are Radix's, and they are what keep a long list inside the viewport on
 * a laptop and inside the visual viewport on a phone.
 */
const SelectMenuContent = ({
  className,
  children,
  position = "popper",
  sideOffset = 6,
  align = "start",
  ...props
}: React.ComponentProps<typeof SelectPrimitive.Content>) => (
  <SelectPrimitive.Portal>
    <SelectPrimitive.Content
      data-slot="select-menu-content"
      position={position}
      sideOffset={sideOffset}
      align={align}
      className={cn(
        /* Radius, hairline, shadow and the fade+zoom entrance come from
           CONTROL_PANEL — the one panel dress every pill trigger opens
           (control.ts), so this menu and a hand-rolled filter popover cannot
           drift into two different objects. */
        CONTROL_PANEL,
        /* A popover is one of the three surfaces where glass is allowed, so the
           panel takes a whisper of it: 95% of the popover token with a blur
           behind. At that opacity the page beneath is a suggestion of depth and
           nothing more, which matters because a row can carry a `hint` that is a
           NUMBER, and a figure a reader has to be certain of never sits on a
           transparency. */
        "no-print z-50 overflow-hidden bg-popover/95 p-1 backdrop-blur-md",
        /* THE CLOSE, which CONTROL_PANEL only half-wrote: its closed half was
           `animate-out fade-out-0` with no `zoom-out-95`, so the panel faded
           without shrinking back into the trigger it grew from. Radix Select
           wraps this content in Presence, so the node is held in the tree
           until the exit finishes — the classes were the only thing missing. */
        popoverMotionClass,
        "max-h-[min(20rem,var(--radix-select-content-available-height))] min-w-[max(9rem,var(--radix-select-trigger-width))]",
        className
      )}
      {...props}
    >
      <SelectPrimitive.ScrollUpButton className={scrollButtonClass}>
        <ChevronUpIcon className="size-3.5" aria-hidden />
      </SelectPrimitive.ScrollUpButton>
      <SelectPrimitive.Viewport className="p-0.5">{children}</SelectPrimitive.Viewport>
      <SelectPrimitive.ScrollDownButton className={scrollButtonClass}>
        <ChevronDownIcon className="size-3.5" aria-hidden />
      </SelectPrimitive.ScrollDownButton>
    </SelectPrimitive.Content>
  </SelectPrimitive.Portal>
)

const SelectMenuLabel = ({
  className,
  ...props
}: React.ComponentProps<typeof SelectPrimitive.Label>) => (
  <SelectPrimitive.Label
    className={cn("label-caps px-2 pt-1.5 pb-1 text-muted-foreground", className)}
    {...props}
  />
)

/**
 * One row's geometry and type, shared by the Radix rows and the Combobox rows.
 * `pe-7` reserves the tick's lane on the logical end so a label never shifts
 * when the choice moves — the row is the same width chosen or not.
 */
const selectItemClass =
  "relative flex cursor-pointer items-center gap-2 rounded-md py-1.5 ps-2 pe-7 text-sm outline-none select-none pointer-coarse:min-h-11"

/**
 * The HIGHLIGHT is written twice because the two libraries name the state
 * differently and one of them names it on every row: Radix stamps
 * `data-highlighted` only on the active row, while cmdk stamps
 * `data-selected="true"|"false"` and `data-disabled="true"|"false"` on ALL of
 * them — so a bare `data-[disabled]:opacity-50` shared between them would dim
 * every row in the searchable list. Same appearance, two vocabularies, kept
 * apart on purpose.
 *
 * The brand wash and its measured ink: contrast.ts fits the ink until it clears
 * 4.5:1 on the wash made of it, so a pale client brand is still readable here
 * and a dark one does not go black-on-black. Keyboard and mouse share one state,
 * which is what makes arrowing through the list feel like hovering it.
 */
const selectItemStateClass =
  "data-[highlighted]:bg-brand-wash data-[highlighted]:text-brand-ink data-[state=checked]:font-medium data-[disabled]:pointer-events-none data-[disabled]:opacity-50"

const comboboxItemStateClass =
  "data-[selected=true]:bg-brand-wash data-[selected=true]:text-brand-ink data-[disabled=true]:pointer-events-none data-[disabled=true]:opacity-50"

const SelectMenuItem = ({
  className,
  children,
  hint,
  ...props
}: React.ComponentProps<typeof SelectPrimitive.Item> & {
  /** A quiet trailing note (a count, a code). OUTSIDE ItemText on purpose, so
   *  the closed trigger mirrors the label alone and does not grow a number. */
  hint?: string
}) => (
  <SelectPrimitive.Item
    data-slot="select-menu-item"
    className={cn(selectItemClass, selectItemStateClass, className)}
    {...props}
  >
    <SelectPrimitive.ItemText>{children}</SelectPrimitive.ItemText>
    {hint && (
      <span className="numeric ms-auto text-xs text-muted-foreground">{hint}</span>
    )}
    <SelectPrimitive.ItemIndicator className="absolute end-2 flex items-center">
      <CheckIcon className="size-4 text-brand-ink" aria-hidden />
    </SelectPrimitive.ItemIndicator>
  </SelectPrimitive.Item>
)

const SelectMenuSeparator = ({
  className,
  ...props
}: React.ComponentProps<typeof SelectPrimitive.Separator>) => (
  <SelectPrimitive.Separator
    className={cn("-mx-0.5 my-1 h-px bg-border", className)}
    {...props}
  />
)

/* ── the composed control ─────────────────────────────────────────────────── */

type SelectMenuProps = {
  value: string
  onValueChange: (value: string) => void
  /** A flat list, or grouped sections with headings. Pass one, not both. */
  options?: SelectMenuOption[]
  groups?: SelectMenuGroup[]
  placeholder?: string
  /** Required when no visible <label> points at the trigger — a filter row. */
  "aria-label"?: string
  id?: string
  name?: string
  disabled?: boolean
  className?: string
  contentClassName?: string
  align?: "start" | "center" | "end"
  /** Adds a search field over the list. For lists that grow with the data
   *  (buildings, owners, units), not for a fixed handful of choices. */
  searchable?: boolean
  /** Searchable only. Defaults to the shared `ui.form.search` string. */
  searchPlaceholder?: string
  /** Searchable only. Defaults to the shared `ui.form.noResults` string. */
  emptyLabel?: string
}

/**
 * The one-liner most call sites want: a value, a setter and a list. Anything
 * more unusual (a custom trigger, a sticky footer action) composes the parts
 * above instead of growing a prop here.
 */
const SelectMenu = ({
  value,
  onValueChange,
  options,
  groups,
  placeholder,
  disabled,
  className,
  contentClassName,
  align = "start",
  id,
  name,
  searchable,
  searchPlaceholder,
  emptyLabel,
  ...rest
}: SelectMenuProps) =>
  searchable ? (
    <Combobox
      value={value}
      onValueChange={onValueChange}
      options={options}
      groups={groups}
      placeholder={placeholder}
      disabled={disabled}
      className={className}
      contentClassName={contentClassName}
      align={align}
      id={id}
      name={name}
      searchPlaceholder={searchPlaceholder}
      emptyLabel={emptyLabel}
      aria-label={rest["aria-label"]}
    />
  ) : (
  <SelectMenuRoot value={value} onValueChange={onValueChange} disabled={disabled} name={name}>
    <SelectMenuTrigger id={id} aria-label={rest["aria-label"]} className={className}>
      <SelectMenuValue placeholder={placeholder} />
    </SelectMenuTrigger>
    <SelectMenuContent align={align} className={contentClassName}>
      {groups
        ? groups.map((group) => (
            <SelectMenuGroupRoot key={group.label}>
              <SelectMenuLabel>{group.label}</SelectMenuLabel>
              {group.options.map((option) => (
                <SelectMenuItem
                  key={option.value}
                  value={option.value}
                  disabled={option.disabled}
                  hint={option.hint}
                >
                  {option.label}
                </SelectMenuItem>
              ))}
            </SelectMenuGroupRoot>
          ))
        : (options ?? []).map((option) => (
            <SelectMenuItem
              key={option.value}
              value={option.value}
              disabled={option.disabled}
              hint={option.hint}
            >
              {option.label}
            </SelectMenuItem>
          ))}
    </SelectMenuContent>
  </SelectMenuRoot>
  )

/* ── the searchable control ───────────────────────────────────────────────── */

/**
 * The same closed control over a list you can type into. A Radix Popover rather
 * than a Radix Select, because a Select's listbox cannot legally contain a text
 * input; cmdk supplies the filtering and the roving focus, and it is already in
 * the bundle for the command palette, so this costs nothing new.
 *
 * FORM POSTING. Radix Select mounts its own hidden native select; a Popover does
 * not, so the ISO-plain hidden input below is what keeps `name` working. A server
 * action reads the same FormData key it always did.
 *
 * FILTERING is over the LABEL (plus any `hint`), never the value: values here are
 * UUIDs, and matching them would mean typing "a" lights up half the buildings in
 * the office. Two options with the same label will therefore both match — which
 * is correct behaviour for a reader who cannot tell them apart either.
 */
const Combobox = ({
  value,
  onValueChange,
  options,
  groups,
  placeholder,
  searchPlaceholder,
  emptyLabel,
  disabled,
  className,
  contentClassName,
  align = "start",
  id,
  name,
  ...rest
}: Omit<SelectMenuProps, "searchable">) => {
  const t = useTranslations("ui.form")
  const [open, setOpen] = React.useState(false)

  const sections: SelectMenuGroup[] = React.useMemo(
    () => groups ?? [{ label: "", options: options ?? [] }],
    [groups, options]
  )
  const selected = React.useMemo(
    () =>
      sections
        .flatMap((section) => section.options)
        .find((option) => option.value === value),
    [sections, value]
  )

  const choose = (option: SelectMenuOption) => {
    onValueChange(option.value)
    setOpen(false)
  }

  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger
        id={id}
        disabled={disabled}
        aria-label={rest["aria-label"]}
        data-slot="combobox-trigger"
        /* data-placeholder mirrors what Radix Select stamps on its own trigger,
           so `selectTriggerClass` greys an empty value here for free. */
        data-placeholder={selected ? undefined : ""}
        className={cn(selectTriggerClass, className)}
      >
        <span>{selected?.label ?? placeholder ?? ""}</span>
        <ChevronDownIcon
          className="size-4 shrink-0 text-muted-foreground transition-transform duration-200 group-data-[state=open]/select-trigger:rotate-180 motion-reduce:transition-none"
          aria-hidden
        />
      </Popover.Trigger>
      {name && <input type="hidden" name={name} value={value} />}
      <Popover.Portal>
        <Popover.Content
          data-slot="combobox-content"
          align={align}
          sideOffset={6}
          className={cn(
            // Same dress as the plain select panel: CONTROL_PANEL for radius,
            // shadow and entrance, the same whisper of glass laid over it.
            CONTROL_PANEL,
            "no-print z-50 overflow-hidden bg-popover/95 p-0 backdrop-blur-md",
            // The same both-directions motion the plain panel takes: the
            // combobox closed on a bare fade because CONTROL_PANEL carries no
            // zoom-out. Radix Popover keeps the node mounted for the exit.
            popoverMotionClass,
            "max-h-[min(22rem,var(--radix-popover-content-available-height))] w-[max(14rem,var(--radix-popover-trigger-width))]",
            contentClassName
          )}
        >
          <Command label={rest["aria-label"] ?? placeholder ?? t("search")}>
            {/* The ledger rule under the search field: the same hairline that
                underlines a table's header band, doing the same job here. */}
            <div className="ledger-edge flex items-center gap-2 px-2.5">
              <SearchIcon aria-hidden className="size-4 shrink-0 text-muted-foreground" />
              <Command.Input
                placeholder={searchPlaceholder ?? t("search")}
                className="h-9 w-full min-w-0 bg-transparent text-sm outline-none placeholder:text-muted-foreground pointer-coarse:h-11"
              />
            </div>
            <Command.List className="max-h-64 overflow-y-auto overscroll-contain p-1">
              <Command.Empty className="px-2.5 py-6 text-center text-sm text-muted-foreground">
                {emptyLabel ?? t("noResults")}
              </Command.Empty>
              {sections.map((section) => (
                <Command.Group
                  key={section.label}
                  heading={section.label || undefined}
                  className="[&_[cmdk-group-heading]]:label-caps [&_[cmdk-group-heading]]:px-2 [&_[cmdk-group-heading]]:pt-1.5 [&_[cmdk-group-heading]]:pb-1 [&_[cmdk-group-heading]]:text-muted-foreground"
                >
                  {section.options.map((option) => (
                    <Command.Item
                      key={option.value}
                      value={option.label}
                      keywords={option.hint ? [option.hint] : undefined}
                      disabled={option.disabled}
                      onSelect={() => choose(option)}
                      data-slot="combobox-item"
                      className={cn(selectItemClass, comboboxItemStateClass, {
                        "font-medium": option.value === value,
                      })}
                    >
                      <span className="min-w-0 truncate">{option.label}</span>
                      {option.hint && (
                        <span className="numeric ms-auto text-xs text-muted-foreground">
                          {option.hint}
                        </span>
                      )}
                      {option.value === value && (
                        <span className="absolute end-2 flex items-center">
                          <CheckIcon className="size-4 text-brand-ink" aria-hidden />
                        </span>
                      )}
                    </Command.Item>
                  ))}
                </Command.Group>
              ))}
            </Command.List>
          </Command>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  )
}

export {
  SelectMenu,
  Combobox,
  SelectMenuRoot,
  SelectMenuTrigger,
  SelectMenuValue,
  SelectMenuContent,
  SelectMenuItem,
  SelectMenuLabel,
  SelectMenuSeparator,
  SelectMenuGroupRoot,
  selectTriggerClass,
}
