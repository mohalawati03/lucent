/** One office cannot push an unbounded file through one request (§13). */
export const MAX_IMPORT_ROWS = 5000

/** Rows per commit round-trip, so each stays well under the §13 ceiling. */
export const COMMIT_CHUNK = 200
