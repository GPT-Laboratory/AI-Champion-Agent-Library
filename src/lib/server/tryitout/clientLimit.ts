// src/lib/server/tryitout/clientLimit.ts
// Server-only. Sliding-window cap on how many NEW anonymous sessions one client may start
// (WR-07): with auth off a session costs nothing to mint, so without this a cookie-less client
// could fill the container cap with one request each.
// Given a session key, a session counts once per window: a session that was admitted before passes again without a
// new count, so one visitor's page views and runs never use up the cap meant for new sessions (without a container
// lease, e.g. with the engine down or for jobs answered from the saved example, every call of a session asks again).

export interface ClientLimiter {
  /**
   * Records one admission for the client; false when the client is over its cap. With `sessionKey`, a session
   * already admitted within the window is let through again without counting.
   */
  tryAdmit(clientKey: string, sessionKey?: string): boolean
}

const MAX_TRACKED_CLIENTS = 10_000

export function createClientLimiter(opts: {
  max: number // 0 = unlimited
  windowMs: number
  now?: () => number
}): ClientLimiter {
  const now = opts.now ?? Date.now
  const hits = new Map<string, number[]>()
  // client + session -> time of its admission (one count per session per window).
  const admitted = new Map<string, number>()
  return {
    tryAdmit(clientKey, sessionKey) {
      if (opts.max <= 0) return true
      const t = now()
      const sessionId = sessionKey === undefined ? null : `${clientKey}\u0000${sessionKey}`
      if (sessionId !== null) {
        const at = admitted.get(sessionId)
        if (at !== undefined && t - at < opts.windowMs) return true
      }
      const recent = (hits.get(clientKey) ?? []).filter((x) => t - x < opts.windowMs)
      if (recent.length >= opts.max) {
        hits.set(clientKey, recent)
        return false
      }
      recent.push(t)
      if (sessionId !== null) {
        admitted.delete(sessionId)
        admitted.set(sessionId, t)
        if (admitted.size > MAX_TRACKED_CLIENTS) {
          const oldest = admitted.keys().next().value
          if (oldest !== undefined) admitted.delete(oldest)
        }
      }
      // Re-insert so Map order tracks recency; drop the oldest client when the table is full.
      hits.delete(clientKey)
      hits.set(clientKey, recent)
      if (hits.size > MAX_TRACKED_CLIENTS) {
        const oldest = hits.keys().next().value
        if (oldest !== undefined) hits.delete(oldest)
      }
      return true
    },
  }
}
