import { getTranslations } from "next-intl/server"

import { WorkspaceSidebar } from "@/components/workspace/sidebar"

import type { PortalChrome } from "./chrome"
import { portalDestinations } from "./nav"

/**
 * THE PORTAL'S RAIL — which is the WORKSPACE'S rail, wearing a different list.
 *
 * There is no second column here, on purpose. The founder's report was that the
 * portals did not match the workspace, and a lookalike rail rebuilt beside the
 * real one is exactly how two things stop matching a second time: the widths,
 * the active circle, the travelling indicator, the expand toggle and its
 * persisted cookie, the foot cluster, the drawer behaviour and every one of the
 * tuned class strings behind them live in ONE file, and this is a thirty-line
 * call into it. A change to the office's rail is a change to the portal's by
 * construction, rather than by somebody remembering.
 *
 * What differs is data and permission, which is exactly what should differ:
 *
 *   destinations  the portal's own seven or three, labelled from portal.*
 *   navLabel      "Your portal", not "Workspace navigation"
 *   roleLabel     a translated KIND ("Tenant" / "Landlord"), never a staff role
 *   showGuide     off: the tour walks header controls a portal mounts none of
 *   profileHref   null: a portal person has no public.users row to profile
 *   avatarUrl     null: tenants and owners carry no picture column, so the face
 *                 falls to ui/avatar's org-tinted initials plate — the designed
 *                 no-picture state, not a hole
 */
export const PortalSidebar = async ({ chrome }: { chrome: PortalChrome }) => {
  const t = await getTranslations(`portal.${chrome.kind}`)

  return (
    <WorkspaceSidebar
      chrome={{
        orgName: chrome.orgName,
        logoUrl: chrome.logoUrl,
        logoWideUrl: chrome.logoWideUrl,
        userName: chrome.personName,
        avatarUrl: null,
      }}
      destinations={portalDestinations(chrome.kind, t)}
      navLabel={t("nav.label")}
      roleLabel={t("chrome.roleLabel")}
      showGuide={false}
      profileHref={null}
    />
  )
}
