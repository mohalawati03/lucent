# Lucent

One platform. Eight business management systems. Built for Oman, the GCC, and the world — in Arabic and English.

## Structure

```
lucent/
├── apps/
│   └── web/          # Next.js app — corporate website (and later, the SaaS platform)
├── packages/         # Shared packages (database, billing, permissions, ui, ...)
└── .claude/          # Local dev tooling config
```

## Stack

- **Framework**: Next.js (App Router, TypeScript, Turbopack)
- **Styling**: Tailwind CSS v4 + shadcn/ui (Radix, Nova preset, RTL-enabled)
- **i18n**: next-intl — `en` (LTR) and `ar` (RTL) as first-class locales
- **Fonts**: Jost (headings), Inter (body), IBM Plex Sans Arabic (Arabic)
- **Animation**: motion
- **Hosting**: Vercel · **Backend**: Supabase (to be added)

## Development

```bash
pnpm install
pnpm --dir apps/web dev     # http://localhost:3000 → /en or /ar
```

`pnpm build` / `pnpm lint` / `pnpm typecheck` run across the workspace via Turborepo.

## Conventions

- Every UI must work natively in both Arabic (RTL) and English (LTR).
  Use logical CSS properties (`ms-`, `me-`, `ps-`, `pe-`, `start`, `end`) — never `ml-`/`mr-` for directional spacing.
- Brand tokens live in `apps/web/src/app/globals.css` (light = banner, dark = logo).
- Translations live in `apps/web/messages/{en,ar}.json`.
- Database changes (once Supabase is added) must go through committed migrations.
