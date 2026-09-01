"use client"

import * as React from "react"
import Link from "next/link"
import { useTranslations } from "next-intl"
import { Popover } from "radix-ui"
import {
  ArrowRightIcon,
  BanIcon,
  DownloadIcon,
  EllipsisVerticalIcon,
  FileTextIcon,
  PencilIcon,
  PlusIcon,
  PrinterIcon,
  Trash2Icon,
  TriangleAlertIcon,
} from "lucide-react"
import { toast } from "sonner"

import {
  popoverClampClass,
  popoverMotionClass,
  popoverSurfaceClass,
} from "@/components/shared/overlay"
import { Button, buttonVariants } from "@/components/ui/button"
import { Drawer } from "@/components/ui/drawer"
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Modal } from "@/components/ui/modal"
import { undoToast } from "@/components/ui/sonner"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { Textarea } from "@/components/ui/textarea"
import { Tooltip } from "@/components/ui/tooltip"
import { cn } from "@/lib/utils"

import { Block, GroupLabel, Note, Panel, Rail, Spec } from "./kit"

/**
 * OVERLAYS AND ACTIONS — the button in every variant it has, the modal, the
 * drawer, the menu, the tabs, the tooltip and the toast.
 *
 * Every surface below is now a real primitive rather than a class string, which
 * is the single largest change in this stage. What that buys, and what this
 * section is here to let the founder verify by hand:
 *
 *   - a modal and a drawer that TRAP focus while open and RETURN it to whatever
 *     opened them on close. Open one with the keyboard, press Escape, and the
 *     button you came from is focused again. Every dialog in the app dropped you
 *     at the top of the page before this stage;
 *   - a menu with real menu semantics: arrow keys, Home/End, and type-ahead —
 *     start typing a row's name and the highlight goes there;
 *   - a destructive action that COMMITS and offers undo for ten seconds (§10),
 *     rather than asking "are you sure?".
 *
 * The one surface still assembled by hand is the filter popover, and it is
 * flagged as such: there is no generic Popover primitive, only the shared
 * surface class every floating panel wears.
 */
export const ShowcaseOverlays = () => {
  const t = useTranslations("ui.showcase.overlays")

  const [modal, setModal] = React.useState<"sm" | "default" | "lg" | null>(null)
  const [longModal, setLongModal] = React.useState(false)
  const [bareModal, setBareModal] = React.useState(false)
  const [drawer, setDrawer] = React.useState<"sm" | "default" | "lg" | null>(null)
  const [loading, setLoading] = React.useState(false)
  const [saving, setSaving] = React.useState(false)
  const [sort, setSort] = React.useState("due")
  const [columns, setColumns] = React.useState<string[]>(["tenant", "amount"])

  const toggleColumn = (key: string) =>
    setColumns((prev) =>
      prev.includes(key) ? prev.filter((value) => value !== key) : [...prev, key]
    )

  return (
    <div className="flex flex-col gap-10">
      {/* ── button ──────────────────────────────────────────────────────────── */}
      <Block id="button" title={t("button.title")} note={t("button.description")}>
        <div className="flex flex-col gap-6">
          <Panel className="flex flex-col gap-4">
            <GroupLabel>{t("button.variants")}</GroupLabel>
            <Rail>
              <Spec code='variant="primary"' caption={t("button.primaryUse")}>
                <Button variant="primary">{t("button.save")}</Button>
              </Spec>
              <Spec code='variant="secondary"' caption={t("button.secondaryUse")}>
                <Button variant="secondary">
                  <DownloadIcon aria-hidden />
                  {t("button.export")}
                </Button>
              </Spec>
              <Spec code='variant="ghost"' caption={t("button.ghostUse")}>
                <Button variant="ghost">{t("button.cancel")}</Button>
              </Spec>
              <Spec code='variant="danger"' caption={t("button.dangerUse")}>
                <Button variant="danger">
                  <BanIcon aria-hidden />
                  {t("button.bounce")}
                </Button>
              </Spec>
              <Spec code='variant="link"' caption={t("button.linkUse")}>
                <Button variant="link" asChild>
                  <Link href="#button">{t("button.viewAll")}</Link>
                </Button>
              </Spec>
            </Rail>
            <Note>{t("button.aliasNote")}</Note>
          </Panel>

          <Panel className="flex flex-col gap-4">
            <GroupLabel>{t("button.sizes")}</GroupLabel>
            <Rail>
              <Spec code='size="sm"' caption="28px">
                <Button size="sm">{t("button.save")}</Button>
              </Spec>
              <Spec code='size="default"' caption="32px">
                <Button>{t("button.save")}</Button>
              </Spec>
              <Spec code='size="lg"' caption="36px">
                <Button size="lg">{t("button.save")}</Button>
              </Spec>
              <Spec code='size="xl"' caption="48px">
                <Button size="xl">{t("button.save")}</Button>
              </Spec>
              <Spec code='size="icon"' caption="32px">
                <Button size="icon" aria-label={t("button.add")}>
                  <PlusIcon aria-hidden />
                </Button>
              </Spec>
              <Spec code='size="icon-sm"' caption="28px">
                <Button
                  size="icon-sm"
                  variant="ghost"
                  aria-label={t("button.more")}
                >
                  <EllipsisVerticalIcon aria-hidden />
                </Button>
              </Spec>
            </Rail>
            <Note>{t("button.touchNote")}</Note>
          </Panel>

          <Panel className="flex flex-col gap-4">
            <GroupLabel>{t("states")}</GroupLabel>
            <Rail>
              <Spec code="disabled">
                <Button disabled>{t("button.save")}</Button>
              </Spec>
              <Spec code="disabled variant=secondary">
                <Button variant="secondary" disabled>
                  {t("button.filter")}
                </Button>
              </Spec>
              {/* The `loading` prop, which is the primitive replacing nine
                  hand-written spinners. It KEEPS the label: a button that
                  becomes a bare spinner has thrown away the one thing that says
                  what is happening. */}
              <Spec code="loading" caption={t("button.loadingUse")}>
                <Button
                  loading={loading}
                  onClick={() => {
                    setLoading(true)
                    window.setTimeout(() => setLoading(false), 1500)
                  }}
                >
                  {loading ? t("button.saving") : t("button.press")}
                </Button>
              </Spec>
              <Spec code="loading variant=danger">
                <Button variant="danger" loading>
                  {t("button.bounce")}
                </Button>
              </Spec>
              <Spec code={t("button.trailingIcon")}>
                <Button variant="ghost">
                  {t("button.next")}
                  {/* An arrow is the one icon that has to mirror, and a glyph
                      cannot be flipped by a logical property — so it is turned
                      over by the RTL variant. */}
                  <ArrowRightIcon aria-hidden className="rtl:rotate-180" />
                </Button>
              </Spec>
              <Spec code="asChild + <Link>" caption={t("button.asChildUse")}>
                <Button variant="secondary" asChild>
                  <Link href="#button">
                    <FileTextIcon aria-hidden />
                    {t("button.openStatement")}
                  </Link>
                </Button>
              </Spec>
            </Rail>
            <Note>{t("button.loadingNote")}</Note>
          </Panel>
        </div>
      </Block>

      {/* ── modal ───────────────────────────────────────────────────────────── */}
      <Block id="modal" title={t("modal.title")} note={t("modal.description")}>
        <Panel className="flex flex-col gap-4">
          <GroupLabel>{t("button.sizes")}</GroupLabel>
          <Rail>
            {(["sm", "default", "lg"] as const).map((value) => (
              <Spec
                key={value}
                code={`size="${value}"`}
                caption={t(`modal.sizes.${value}`)}
              >
                <Button variant="secondary" onClick={() => setModal(value)}>
                  {t("modal.open")}
                </Button>
              </Spec>
            ))}
            <Spec code="ModalBody scrolls" caption={t("modal.longCaption")}>
              <Button variant="secondary" onClick={() => setLongModal(true)}>
                {t("modal.open")}
              </Button>
            </Spec>
            <Spec code="no description" caption={t("modal.bareCaption")}>
              <Button variant="secondary" onClick={() => setBareModal(true)}>
                {t("modal.open")}
              </Button>
            </Spec>
          </Rail>
          <div className="grid gap-3 sm:grid-cols-2">
            <Note>{t("modal.focusNote")}</Note>
            <Note>{t("modal.glassNote")}</Note>
          </div>
        </Panel>

        {/* The three widths, one dialog. */}
        <Modal
          open={modal !== null}
          onOpenChange={(open) => !open && setModal(null)}
          size={modal ?? "default"}
          title={t("modal.recordTitle")}
          description={t("modal.recordDescription")}
          bodyClassName="flex flex-col gap-4"
          footer={
            <>
              {/* Children in reading order: the quiet action first, the commit
                  last. On a phone that stacks the commit to the bottom; on a
                  laptop it puts it at the inline end. Correct in both
                  directions with no branch. */}
              <Button variant="ghost" onClick={() => setModal(null)}>
                {t("button.cancel")}
              </Button>
              <Button
                loading={saving}
                onClick={() => {
                  setSaving(true)
                  window.setTimeout(() => {
                    setSaving(false)
                    setModal(null)
                    toast.success(t("modal.done"))
                  }, 900)
                }}
              >
                {t("modal.confirm")}
              </Button>
            </>
          }
        >
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="sc-modal-amount" required>
              {t("modal.amount")}
            </Label>
            <Input
              id="sc-modal-amount"
              defaultValue="1250.000"
              inputMode="decimal"
              className="numeric text-end"
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="sc-modal-reason">{t("modal.reason")}</Label>
            <Textarea id="sc-modal-reason" rows={3} />
          </div>
        </Modal>

        {/* The long one: the title band and the action row stay put while only
            the fields move. */}
        <Modal
          open={longModal}
          onOpenChange={setLongModal}
          size="lg"
          title={t("modal.longTitle")}
          description={t("modal.longDescription")}
          bodyClassName="flex flex-col gap-4"
          footer={
            <>
              <Button variant="ghost" onClick={() => setLongModal(false)}>
                {t("button.cancel")}
              </Button>
              <Button onClick={() => setLongModal(false)}>
                {t("button.save")}
              </Button>
            </>
          }
        >
          {Array.from({ length: 12 }, (_, index) => (
            <div key={index} className="flex flex-col gap-1.5">
              <Label htmlFor={`sc-modal-long-${index}`}>
                {t("modal.fieldLabel", { number: index + 1 })}
              </Label>
              <Input id={`sc-modal-long-${index}`} />
            </div>
          ))}
        </Modal>

        {/* No description, so the primitive drops aria-describedby rather than
            leaving Radix to warn about a link pointing at nothing. */}
        <Modal
          open={bareModal}
          onOpenChange={setBareModal}
          size="sm"
          title={t("modal.bareTitle")}
          footer={
            <>
              <Button variant="ghost" onClick={() => setBareModal(false)}>
                {t("button.cancel")}
              </Button>
              <Button variant="danger" onClick={() => setBareModal(false)}>
                <Trash2Icon aria-hidden />
                {t("modal.bareConfirm")}
              </Button>
            </>
          }
        >
          <p className="text-sm text-muted-foreground">{t("modal.bareBody")}</p>
        </Modal>
      </Block>

      {/* ── drawer ──────────────────────────────────────────────────────────── */}
      <Block id="drawer" title={t("drawer.title")} note={t("drawer.description")}>
        <Panel className="flex flex-col gap-4">
          <Rail>
            {(["sm", "default", "lg"] as const).map((value) => (
              <Spec
                key={value}
                code={`size="${value}"`}
                caption={t(`drawer.sizes.${value}`)}
              >
                <Button variant="secondary" onClick={() => setDrawer(value)}>
                  {t("modal.open")}
                </Button>
              </Spec>
            ))}
          </Rail>
          <Note>{t("drawer.directionNote")}</Note>
        </Panel>

        <Drawer
          open={drawer !== null}
          onOpenChange={(open) => !open && setDrawer(null)}
          size={drawer ?? "default"}
          title={t("drawer.unitTitle")}
          description={t("drawer.unitDescription")}
          bodyClassName="flex flex-col gap-4"
          footer={
            <>
              <Button variant="ghost" onClick={() => setDrawer(null)}>
                {t("button.cancel")}
              </Button>
              <Button onClick={() => setDrawer(null)}>{t("button.save")}</Button>
            </>
          }
        >
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="sc-drawer-rent">{t("drawer.rent")}</Label>
            <Input
              id="sc-drawer-rent"
              defaultValue="450.000"
              inputMode="decimal"
              className="numeric text-end"
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="sc-drawer-note">{t("drawer.note")}</Label>
            <Textarea id="sc-drawer-note" rows={4} />
          </div>
        </Drawer>
      </Block>

      {/* ── dropdown ────────────────────────────────────────────────────────── */}
      <Block
        id="dropdown"
        title={t("dropdown.title")}
        note={t("dropdown.description")}
      >
        <Panel className="flex flex-col gap-4">
          <Rail>
            <Spec code="items + separator" caption={t("dropdown.rowCaption")}>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="secondary">
                    {t("dropdown.rowActions")}
                    <EllipsisVerticalIcon aria-hidden />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent>
                  <DropdownMenuLabel>{t("dropdown.chequeLabel")}</DropdownMenuLabel>
                  <DropdownMenuItem icon={<PencilIcon aria-hidden />}>
                    {t("dropdown.edit")}
                  </DropdownMenuItem>
                  <DropdownMenuItem icon={<FileTextIcon aria-hidden />}>
                    {t("dropdown.statement")}
                  </DropdownMenuItem>
                  {/* A submenu, for the one case a row action has a shape of
                      its own: print at a size. */}
                  <DropdownMenuSub>
                    <DropdownMenuSubTrigger>
                      {t("dropdown.print")}
                    </DropdownMenuSubTrigger>
                    <DropdownMenuSubContent>
                      <DropdownMenuItem icon={<PrinterIcon aria-hidden />}>
                        {t("dropdown.printA4")}
                      </DropdownMenuItem>
                      <DropdownMenuItem icon={<PrinterIcon aria-hidden />}>
                        {t("dropdown.printReceipt")}
                      </DropdownMenuItem>
                    </DropdownMenuSubContent>
                  </DropdownMenuSub>
                  <DropdownMenuItem icon={<DownloadIcon aria-hidden />}>
                    {t("dropdown.download")}
                    <DropdownMenuShortcut>⌘D</DropdownMenuShortcut>
                  </DropdownMenuItem>
                  <DropdownMenuItem disabled icon={<FileTextIcon aria-hidden />}>
                    {t("dropdown.disabled")}
                  </DropdownMenuItem>
                  {/* THE LEDGER RULE as a menu divider — the same hairline, the
                      same 1rem inset, that underlines a page title. */}
                  <DropdownMenuSeparator />
                  <DropdownMenuItem
                    variant="destructive"
                    icon={<Trash2Icon aria-hidden />}
                    onSelect={() =>
                      undoToast(t("dropdown.deleted"), () =>
                        toast.success(t("dropdown.restored"))
                      )
                    }
                  >
                    {t("dropdown.delete")}
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </Spec>

            <Spec code="RadioGroup" caption={t("dropdown.sortCaption")}>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="secondary" size="sm">
                    {t("dropdown.sort")}
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuLabel>{t("dropdown.sortBy")}</DropdownMenuLabel>
                  <DropdownMenuRadioGroup value={sort} onValueChange={setSort}>
                    <DropdownMenuRadioItem value="due">
                      {t("dropdown.sortDue")}
                    </DropdownMenuRadioItem>
                    <DropdownMenuRadioItem value="amount">
                      {t("dropdown.sortAmount")}
                    </DropdownMenuRadioItem>
                    <DropdownMenuRadioItem value="tenant">
                      {t("dropdown.sortTenant")}
                    </DropdownMenuRadioItem>
                  </DropdownMenuRadioGroup>
                </DropdownMenuContent>
              </DropdownMenu>
            </Spec>

            <Spec code="CheckboxItem" caption={t("dropdown.columnsCaption")}>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="secondary" size="sm">
                    {t("dropdown.columns")}
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuLabel>{t("dropdown.columnsShown")}</DropdownMenuLabel>
                  {(
                    [
                      ["tenant", t("dropdown.colTenant")],
                      ["unit", t("dropdown.colUnit")],
                      ["amount", t("dropdown.colAmount")],
                      ["status", t("dropdown.colStatus")],
                    ] as const
                  ).map(([key, label]) => (
                    <DropdownMenuCheckboxItem
                      key={key}
                      checked={columns.includes(key)}
                      onCheckedChange={() => toggleColumn(key)}
                    >
                      {label}
                    </DropdownMenuCheckboxItem>
                  ))}
                </DropdownMenuContent>
              </DropdownMenu>
            </Spec>
          </Rail>
          <Note>{t("dropdown.keyboardNote")}</Note>
          {/* A finding, left visible on purpose: the ⌘D above is jammed against
              its label instead of sitting in the row's end lane. DropdownMenuItem
              wraps ALL of its children in one `min-w-0 truncate` span, so the
              shortcut is nested inside the label rather than being a flex child
              of the row, and its `ms-auto` has nothing to push against. Measured
              at 122px from the row's inline end against the 32px lane the row
              reserves. Not a file this role may change. */}
          <Note tone="warning" icon={<TriangleAlertIcon aria-hidden />}>
            {t("dropdown.shortcutNote")}
          </Note>
        </Panel>
      </Block>

      {/* ── tabs ────────────────────────────────────────────────────────────── */}
      <Block id="tabs" title={t("tabs.title")} note={t("tabs.description")}>
        <div className="flex flex-col gap-6">
          <Panel>
            <Tabs defaultValue="overview">
              <TabsList aria-label={t("tabs.label")}>
                <TabsTrigger value="overview">{t("tabs.overview")}</TabsTrigger>
                <TabsTrigger value="units">{t("tabs.units")}</TabsTrigger>
                <TabsTrigger value="payments">{t("tabs.payments")}</TabsTrigger>
                <TabsTrigger value="documents">{t("tabs.documents")}</TabsTrigger>
                <TabsTrigger value="activity" disabled>
                  {t("tabs.activity")}
                </TabsTrigger>
              </TabsList>
              <TabsContent value="overview">
                <p className="text-sm text-muted-foreground">
                  {t("tabs.overviewBody")}
                </p>
              </TabsContent>
              <TabsContent value="units">
                <p className="text-sm text-muted-foreground">
                  {t("tabs.unitsBody")}
                </p>
              </TabsContent>
              <TabsContent value="payments">
                <p className="text-sm text-muted-foreground">
                  {t("tabs.paymentsBody")}
                </p>
              </TabsContent>
              <TabsContent value="documents">
                <p className="text-sm text-muted-foreground">
                  {t("tabs.documentsBody")}
                </p>
              </TabsContent>
            </Tabs>
          </Panel>

          {/* The overflow case, which is the requirement most tab strips get
              wrong: the strip SCROLLS on its inline axis and never wraps, and
              it opens scrolled to the active tab. */}
          <div className="flex flex-col gap-3">
            <GroupLabel>{t("tabs.overflowTitle")}</GroupLabel>
            <div className="max-w-72 rounded-md border border-dashed border-input p-3">
              <Tabs defaultValue="payments">
                <TabsList aria-label={t("tabs.narrowLabel")}>
                  <TabsTrigger value="overview">{t("tabs.overview")}</TabsTrigger>
                  <TabsTrigger value="units">{t("tabs.units")}</TabsTrigger>
                  <TabsTrigger value="payments">{t("tabs.payments")}</TabsTrigger>
                  <TabsTrigger value="documents">
                    {t("tabs.documents")}
                  </TabsTrigger>
                  <TabsTrigger value="activity">{t("tabs.activity")}</TabsTrigger>
                </TabsList>
                <TabsContent value="payments">
                  <p className="text-sm text-muted-foreground">
                    {t("tabs.overflowBody")}
                  </p>
                </TabsContent>
              </Tabs>
            </div>
            <Note>{t("tabs.overflowNote")}</Note>
          </div>
        </div>
      </Block>

      {/* ── tooltip ─────────────────────────────────────────────────────────── */}
      <Block id="tooltip" title={t("tooltip.title")} note={t("tooltip.description")}>
        <Panel className="flex flex-col gap-4">
          <Rail>
            <Spec code='side="top"' caption={t("tooltip.topCaption")}>
              <Tooltip content={t("tooltip.fullName")}>
                <Button variant="secondary" size="sm">
                  {t("tooltip.truncated")}
                </Button>
              </Tooltip>
            </Spec>
            <Spec code='side="bottom"' caption={t("tooltip.bottomCaption")}>
              <Tooltip content={t("tooltip.timestamp")} side="bottom">
                <Button variant="ghost" size="sm">
                  {t("tooltip.relative")}
                </Button>
              </Tooltip>
            </Spec>
            <Spec code="icon-only control" caption={t("tooltip.iconCaption")}>
              <Tooltip content={t("dropdown.statement")}>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label={t("dropdown.statement")}
                >
                  <FileTextIcon aria-hidden />
                </Button>
              </Tooltip>
            </Spec>
          </Rail>
          <div className="grid gap-3 sm:grid-cols-2">
            <Note>{t("tooltip.ruleNote")}</Note>
            <Note>{t("tooltip.solidNote")}</Note>
          </div>
        </Panel>
      </Block>

      {/* ── popover ─────────────────────────────────────────────────────────── */}
      <Block
        id="popover"
        title={t("popover.title")}
        note={t("popover.description")}
      >
        <Panel className="flex flex-col gap-4">
          <Rail>
            <Spec code="popoverSurfaceClass" caption={t("popover.filterCaption")}>
              <Popover.Root>
                <Popover.Trigger
                  className={cn(buttonVariants({ variant: "secondary", size: "sm" }))}
                >
                  {t("popover.filter")}
                </Popover.Trigger>
                <Popover.Portal>
                  {/* Permitted glass, place 3 of 3: a popover surface. The same
                      95% + blur-md the menu and the select panel wear, because
                      a row inside can carry a count and a number must never sit
                      behind a heavy blur. */}
                  <Popover.Content
                    align="start"
                    sideOffset={6}
                    className={cn(
                      popoverSurfaceClass,
                      popoverClampClass,
                      /* popoverSurfaceClass is the SKIN only; the motion is a
                         second string. Without it this panel was the one
                         popover in the workspace that neither settled in nor
                         played out — and a showcase that demonstrates the
                         surface without its motion teaches the wrong square. */
                      popoverMotionClass,
                      "flex w-64 flex-col gap-3 p-3"
                    )}
                  >
                    <p className="label-caps text-muted-foreground">
                      {t("popover.filterTitle")}
                    </p>
                    <hr className="ledger-rule" />
                    <div className="flex flex-col gap-1.5">
                      <Label htmlFor="sc-pop-min">{t("popover.minimum")}</Label>
                      <Input
                        id="sc-pop-min"
                        inputSize="sm"
                        defaultValue="500.000"
                        className="numeric text-end"
                      />
                    </div>
                    <div className="flex justify-end">
                      <Button size="sm">{t("popover.apply")}</Button>
                    </div>
                  </Popover.Content>
                </Popover.Portal>
              </Popover.Root>
            </Spec>
          </Rail>
          <Note tone="warning" icon={<TriangleAlertIcon aria-hidden />}>
            {t("popover.gap")}
          </Note>
        </Panel>
      </Block>

      {/* ── toast ───────────────────────────────────────────────────────────── */}
      <Block id="toast" title={t("toast.title")} note={t("toast.description")}>
        <Panel className="flex flex-col gap-4">
          <GroupLabel>{t("toast.undoTitle")}</GroupLabel>
          <Rail>
            {/* The app's destructive pattern, and the reason this file is
                load-bearing rather than decorative: the toast IS the safety
                net (§10). */}
            <Spec code="undoToast()" caption={t("toast.undoCaption")}>
              <Button
                variant="secondary"
                onClick={() =>
                  undoToast(t("toast.deleted"), () =>
                    toast.success(t("toast.restored"))
                  )
                }
              >
                <Trash2Icon aria-hidden />
                {t("toast.deleteTenant")}
              </Button>
            </Spec>
          </Rail>
          <hr className="ledger-rule" />
          <GroupLabel>{t("states")}</GroupLabel>
          <Rail>
            <Spec code="toast.success()">
              <Button
                variant="secondary"
                size="sm"
                onClick={() => toast.success(t("toast.success"))}
              >
                {t("toast.fire")}
              </Button>
            </Spec>
            <Spec code="toast.error()">
              <Button
                variant="secondary"
                size="sm"
                onClick={() => toast.error(t("toast.error"))}
              >
                {t("toast.fire")}
              </Button>
            </Spec>
            <Spec code="toast.warning()">
              <Button
                variant="secondary"
                size="sm"
                onClick={() => toast.warning(t("toast.warning"))}
              >
                {t("toast.fire")}
              </Button>
            </Spec>
            <Spec code="toast.info()">
              <Button
                variant="secondary"
                size="sm"
                onClick={() => toast.info(t("toast.info"))}
              >
                {t("toast.fire")}
              </Button>
            </Spec>
            <Spec code="toast.promise()" caption={t("toast.loadingCaption")}>
              <Button
                variant="secondary"
                size="sm"
                onClick={() =>
                  toast.promise(
                    new Promise((resolve) => window.setTimeout(resolve, 1400)),
                    {
                      loading: t("toast.loading"),
                      success: t("toast.success"),
                      error: t("toast.error"),
                    }
                  )
                }
              >
                {t("toast.fire")}
              </Button>
            </Spec>
          </Rail>
          <div className="grid gap-3 sm:grid-cols-2">
            <Note>{t("toast.iconNote")}</Note>
            <Note>{t("toast.note")}</Note>
          </div>
        </Panel>
      </Block>

      {/* ── the glass inventory ─────────────────────────────────────────────── */}
      <Block id="glass" title={t("glass.title")} note={t("glass.description")}>
        <Panel className="flex flex-col gap-3">
          <ol className="flex flex-col gap-3">
            {(["bar", "backdrop", "popover"] as const).map((key, index) => (
              <li key={key} className="flex flex-col gap-1">
                <div className="flex items-baseline gap-2">
                  <span className="numeric text-sm font-medium text-muted-foreground">
                    {index + 1}
                  </span>
                  <span className="text-sm font-medium">
                    {t(`glass.${key}.title`)}
                  </span>
                </div>
                <p className="ps-6 text-sm text-muted-foreground">
                  {t(`glass.${key}.body`)}
                </p>
                {index < 2 && <hr className="ledger-rule mt-2" />}
              </li>
            ))}
          </ol>
          <Note>{t("glass.nowhereElse")}</Note>
        </Panel>
      </Block>
    </div>
  )
}
