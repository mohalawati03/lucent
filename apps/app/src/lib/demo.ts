/**
 * THE READ-ONLY DEMO (founder note 3).
 *
 * The marketing site's /demo opens the REAL workspace — real pages, real
 * queries, the real demo organisation — signed in as one shared persona
 * (demo@lucent.om) whose JWT carries app_metadata.demo = true. What keeps a
 * thousand anonymous visitors from redecorating that organisation is this
 * module: the one server-client factory (lib/supabase/server.ts) asks the two
 * questions below and, for a demo session, hands back a client whose write
 * verbs refuse.
 *
 * WHY THE JWT AND NOT THE COOKIE'S USER OBJECT. @supabase/ssr stores the whole
 * session in the cookie, user object included, and a browser can edit its own
 * cookies. Editing the USER object costs nothing; editing the ACCESS TOKEN
 * breaks its signature and Postgres refuses it. So the claim that decides
 * read-only is read out of the access token itself — the token the database
 * will actually honour — and a cookie doctored to hide the claim still
 * presents a token that either carries it (blocked here) or fails verification
 * (blocked there). The decode is local string work, no verification and no
 * network: verifying is the database's job, and a FORGED demo claim only locks
 * the forger out of writes, which is nothing worth forging.
 *
 * WHY A PROXY AND NOT A FORK OF EVERY ACTION. server.ts is imported by every
 * server component, action and route handler in the product; teaching each
 * write path about the demo would be a hundred edits and one forgotten one.
 * The Proxy wraps ONLY demo sessions — an ordinary request gets the raw client
 * back untouched, so the ordinary path pays nothing — and blocks at the verbs:
 * the query builder's insert/update/upsert/delete, storage's uploads, moves
 * and removals, and auth.updateUser (the shared persona's password and email
 * are nobody's to change). auth.signOut stays open — leaving the demo must
 * always work — and every read passes straight through, because a demo that
 * cannot show the product is not a demo.
 *
 * rpc passes through deliberately: much of the read surface arrives through it
 * (the cheque bank list, the portal payee resolver, the dashboard refresh),
 * and the write-shaped database functions behind rpc carry their own
 * authorisation checks in SQL, where the demo persona's modest role — not this
 * wrapper — is what answers them.
 */

type MaybeDemoUser = { app_metadata?: Record<string, unknown> | null } | null | undefined

/** Whether a (verified) auth user is the shared demo persona. */
export const isDemoSession = (user: MaybeDemoUser): boolean =>
  user?.app_metadata?.demo === true

/** A JWT's claims, decoded locally — no verification (see the note above). */
const tokenClaims = (accessToken: string | null | undefined): MaybeDemoUser => {
  if (!accessToken) return null
  const payload = accessToken.split(".")[1]
  if (!payload) return null
  try {
    return JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as MaybeDemoUser
  } catch {
    return null
  }
}

/**
 * Whether an access token carries the demo claim. A Supabase JWT's payload is
 * the user's claims, app_metadata included, so the decoded payload is exactly
 * the shape isDemoSession reads. Node-only (Buffer): this module is reached
 * from server components, actions and route handlers, never from the edge
 * proxy or the browser. Anything malformed simply is not a demo token.
 */
export const hasDemoClaim = (accessToken: string | null | undefined): boolean =>
  isDemoSession(tokenClaims(accessToken))

/**
 * Whether an access token belongs to a persona inside a visitor's PRIVATE
 * demo copy (0046). Unlike the shared read-only persona above, a sandbox
 * persona may change anything in its copy — the copy is theirs and is thrown
 * away with their tab — so its client keeps every data verb. What it may not
 * touch is the AUTH ACCOUNT behind the persona: see wrapDemoSandbox below.
 * A forged claim here buys nothing: the database only honours a signed token,
 * and a signed sandbox token can only reach its own copy.
 */
export const hasSandboxClaim = (accessToken: string | null | undefined): boolean => {
  const value = tokenClaims(accessToken)?.app_metadata?.demo_sandbox
  return typeof value === "string" && value.length > 0
}

/** The one refusal, thrown FROM the blocked verb so the failing call site is
    named in the stack rather than some cleanup frame far away. */
const refuse = (): never => {
  throw new Error("demo read-only")
}

/** The sandbox's refusal: the data is theirs, the account behind it is not. */
const refuseAccount = (): never => {
  throw new Error("not available in the demo")
}

/* The verbs, per surface. Table writes are the four the query builder exposes;
   file writes include the signed-upload mints, because a signed URL is an
   upload with the paperwork done early; bucket writes are the storage client's
   own admin verbs, blocked for completeness even though the anon key could not
   perform them anyway. */
const TABLE_WRITES = new Set(["insert", "update", "upsert", "delete"])
const FILE_WRITES = new Set([
  "upload",
  "uploadToSignedUrl",
  "createSignedUploadUrl",
  "update",
  "move",
  "copy",
  "remove",
])
const BUCKET_WRITES = new Set(["createBucket", "updateBucket", "emptyBucket", "deleteBucket"])
const AUTH_WRITES = new Set(["updateUser"])

type AnyRecord = Record<PropertyKey, unknown>

/** Read a member off the real object, binding functions to the TARGET, never
    the proxy: supabase-js methods reach internal state through `this`, and a
    proxy-bound call would hand them a `this` with none of it. */
const member = (target: object, prop: PropertyKey): unknown => {
  const value = (target as AnyRecord)[prop]
  return typeof value === "function"
    ? (value as (...args: unknown[]) => unknown).bind(target)
    : value
}

/** The blocked verbs answer with `refuse`; everything else is the object's own. */
const refusing = <T extends object>(target: T, blocked: Set<string>): T =>
  new Proxy(target, {
    get: (obj, prop) =>
      typeof prop === "string" && blocked.has(prop) ? refuse : member(obj, prop),
  })

/**
 * Wrap a request-scoped Supabase client so every write verb refuses while
 * every read — and auth.signOut — passes through untouched. `new Proxy(t)` is
 * typed as `t`, so the caller's client type survives without a cast: nothing
 * downstream can tell the difference until it tries to write, which is the
 * point. Blocking sits at the builder's mouth: from() returns the object that
 * OWNS insert/update/upsert/delete, and the filter builders a select() hands
 * back carry no write verbs of their own, so reads chain on the raw builder at
 * full speed with no proxy riding along.
 */
/* The account verbs a sandbox persona must never reach. updateUser would let
   a visitor point the persona's email at a real inbox (and have Supabase mail
   it); the mfa verbs would enrol a factor on an account that dies with the
   tab and lock the persona out of its own copy on the next sign-in. Reading
   the assurance level and the factor list stays open — pages ask. */
const MFA_WRITES = new Set(["enroll", "unenroll", "challenge", "verify", "challengeAndVerify"])

/**
 * Wrap a sandbox persona's client: every table and storage verb passes
 * through untouched (the copy is the visitor's to change), and only the auth
 * account's own write verbs refuse. The same Proxy shape as the read-only
 * wrapper below, so the caller's client type survives unchanged.
 */
export const wrapDemoSandbox = <Client extends object>(client: Client): Client =>
  new Proxy(client, {
    get(obj, prop) {
      if (prop === "auth") {
        const auth = (obj as AnyRecord).auth as object
        return new Proxy(auth, {
          get(authObj, authProp) {
            if (authProp === "updateUser") return refuseAccount
            if (authProp === "mfa") {
              const mfa = (authObj as AnyRecord).mfa as object
              return new Proxy(mfa, {
                get: (mfaObj, mfaProp) =>
                  typeof mfaProp === "string" && MFA_WRITES.has(mfaProp)
                    ? refuseAccount
                    : member(mfaObj, mfaProp),
              })
            }
            return member(authObj, authProp)
          },
        })
      }
      return member(obj, prop)
    },
  })

export const wrapDemoReadOnly = <Client extends object>(client: Client): Client =>
  new Proxy(client, {
    get(obj, prop) {
      if (prop === "from") {
        const from = member(obj, prop) as (...args: unknown[]) => object
        return (...args: unknown[]) => refusing(from(...args), TABLE_WRITES)
      }
      if (prop === "storage") {
        /* storage is a getter minting a client per access, so the proxy is
           minted beside it: bucket admin verbs refuse at this level, and each
           bucket's file API refuses its own write verbs one level down. */
        const storage = (obj as AnyRecord).storage as object
        return new Proxy(storage, {
          get(store, storageProp) {
            if (typeof storageProp === "string" && BUCKET_WRITES.has(storageProp)) return refuse
            if (storageProp === "from") {
              const fromBucket = member(store, storageProp) as (...args: unknown[]) => object
              return (...args: unknown[]) => refusing(fromBucket(...args), FILE_WRITES)
            }
            return member(store, storageProp)
          },
        })
      }
      if (prop === "auth") return refusing((obj as AnyRecord).auth as object, AUTH_WRITES)
      return member(obj, prop)
    },
  })
