import { NextResponse } from "next/server"

/**
 * The page an unconfigured deployment answers with.
 *
 * It is plain HTML built here rather than a route, because the proxy runs before
 * routing and cannot render a React page. It names only variable NAMES, which are
 * already in .env.example in the repo, never a value, so it is safe to serve in
 * production too: a misconfigured deploy that says nothing is worse than one that
 * says what it needs.
 */
export function setupRequiredResponse(missing: string[]): NextResponse {
  const rows = missing.map((name) => `<li><code>${escapeHtml(name)}</code></li>`).join("")

  const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Lucent: configuration needed</title>
  <style>
    :root { color-scheme: light dark }
    body {
      margin: 0; min-height: 100vh; display: grid; place-items: center;
      padding: 2rem 1.5rem;
      font: 16px/1.6 ui-sans-serif, system-ui, sans-serif;
      background: #f6f7f9; color: #1b2030;
    }
    main { max-width: 34rem }
    h1 { font-size: 1.35rem; font-weight: 600; margin: 0 0 .75rem }
    p { margin: 0 0 1rem; color: #4a5163 }
    ul, ol { margin: 0 0 1rem; padding-inline-start: 1.35rem }
    li { margin-bottom: .35rem }
    code {
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: .875em;
      background: #e9ecf1; padding: .1em .4em; border-radius: .25rem;
    }
    .card { background: #fff; border: 1px solid #e2e6ec; border-radius: .75rem; padding: 1.75rem }
    .muted { font-size: .875rem; color: #6b7385; margin-bottom: 0 }
    @media (prefers-color-scheme: dark) {
      body { background: #12151c; color: #e8ebf0 }
      p { color: #a8b0c0 } .muted { color: #8891a3 }
      code { background: #232833 }
      .card { background: #171b24; border-color: #262c38 }
    }
  </style>
</head>
<body>
  <main class="card">
    <h1>Lucent needs its database connection</h1>
    <p>The workspace could not start because these environment variables are not set:</p>
    <ul>${rows}</ul>
    <p>Add them to <code>apps/app/.env.local</code> and this page will reload itself:</p>
    <ol>
      <li>Create a project at <code>supabase.com</code></li>
      <li>Settings &rarr; API: copy the project URL, the anon key and the service-role key</li>
      <li>Apply <code>supabase/migrations/0001</code> through <code>0007</code>, in order</li>
      <li>Seed the demo organisation: <code>cd packages/db &amp;&amp; npx tsx src/seed/run.ts</code></li>
    </ol>
    <p class="muted">Nothing is wrong with the build. Every page here resolves an organisation
    from the database before it renders, so there is no page to show until one exists.</p>
  </main>
</body>
</html>`

  return new NextResponse(html, {
    status: 503,
    headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" },
  })
}

const escapeHtml = (value: string): string =>
  value.replace(/[&<>"']/g, (c) =>
    c === "&" ? "&amp;" : c === "<" ? "&lt;" : c === ">" ? "&gt;" : c === '"' ? "&quot;" : "&#39;"
  )
