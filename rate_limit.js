// Small in-memory limiter for the credential endpoints. One process, one map:
// good enough for the single-instance demo deployment, and it resets on
// restart, which is the right trade-off here. A shared store would be needed
// only if the API ever runs on more than one instance.
const WINDOW_MS = 15 * 60 * 1000;

function createLimiter({ windowMs = WINDOW_MS } = {}) {
  const hits = new Map();
  const now = () => Date.now();

  return {
    // Returns { allowed: true } or { allowed: false, retryAfter } in seconds.
    check(key, limit) {
      const entry = hits.get(key);
      if (!entry) return { allowed: true };
      if (now() - entry.first > windowMs) { hits.delete(key); return { allowed: true }; }
      if (entry.count >= limit) {
        const retryAfter = Math.max(1, Math.ceil((windowMs - (now() - entry.first)) / 1000));
        return { allowed: false, retryAfter };
      }
      return { allowed: true };
    },
    hit(key) {
      const entry = hits.get(key);
      if (!entry || now() - entry.first > windowMs) { hits.set(key, { count: 1, first: now() }); return; }
      entry.count += 1;
    },
    reset(key) { hits.delete(key); },
    clear() { hits.clear(); },
  };
}

// Limits are deliberately generous: a person mistyping a password a few times
// never reaches them, a script guessing thousands does.
const LOGIN_PER_KEY = 10; // per ip+email in the window
const LOGIN_PER_IP = 50; // per ip across all emails in the window
const REGISTER_PER_IP = 20; // per ip in the window

module.exports = { createLimiter, LOGIN_PER_KEY, LOGIN_PER_IP, REGISTER_PER_IP, WINDOW_MS };
