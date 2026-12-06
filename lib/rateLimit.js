/**
 * Fixed-window, in-memory rate limiter keyed by client IP.
 * Keeps free-tier usage sane; per instance, so it is a soft limit by design.
 */
export function createRateLimiter({ windowMs = 60 * 1000, max = 20 } = {}) {
  const hits = new Map();

  return function check(clientKey) {
    const now = Date.now();
    const entry = hits.get(clientKey);

    if (!entry || now > entry.resetAt) {
      hits.set(clientKey, { count: 1, resetAt: now + windowMs });
      return { allowed: true, remaining: max - 1, retryAfterSeconds: 0 };
    }

    entry.count += 1;
    if (entry.count > max) {
      return {
        allowed: false,
        remaining: 0,
        retryAfterSeconds: Math.max(1, Math.ceil((entry.resetAt - now) / 1000)),
      };
    }

    return { allowed: true, remaining: max - entry.count, retryAfterSeconds: 0 };
  };
}

export function clientKeyFromRequest(req) {
  const forwarded = req.headers?.['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.length > 0) {
    return forwarded.split(',')[0].trim();
  }
  if (Array.isArray(forwarded) && forwarded.length > 0) {
    return String(forwarded[0]).split(',')[0].trim();
  }
  return req.socket?.remoteAddress || 'unknown';
}
