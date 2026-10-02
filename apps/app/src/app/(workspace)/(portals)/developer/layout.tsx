import { requirePortalDeveloper } from "@/lib/auth"

/**
 * The developer portal's guard (0062), and nothing else: the shared portal
 * shell draws the rail and header. requirePortalDeveloper() resolves the
 * session to one of THIS office's developers or sends the caller away. The
 * security boundary is the database's four developer doors, not this file.
 */
export default async function DeveloperPortalLayout({ children }: { children: React.ReactNode }) {
  await requirePortalDeveloper()
  return children
}
