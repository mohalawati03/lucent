/**
 * JSON-LD structured data, rendered through a wrapper's innerHTML rather than
 * as a JSX <script>: React 19 logs "Encountered a script tag while rendering
 * React component" whenever a client re-render re-creates a <script> element,
 * and a locale switch re-renders the whole locale subtree. Markup set via
 * dangerouslySetInnerHTML is inserted inert instead — exactly right for
 * metadata, which crawlers read from the HTML and never execute. The "<"
 * escape keeps any future content from closing the tag early.
 */
export const JsonLd = ({ data }: { data: object }) => (
  <div
    hidden
    dangerouslySetInnerHTML={{
      __html: `<script type="application/ld+json">${JSON.stringify(data).replace(
        /</g,
        "\\u003c"
      )}</script>`,
    }}
  />
)
