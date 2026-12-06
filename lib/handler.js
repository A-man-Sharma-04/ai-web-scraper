import { scrapePage } from './scrape.js';
import { summarizeText, SUMMARY_MODES, DEFAULT_MODE } from './groq.js';
import { createCache } from './cache.js';
import { createRateLimiter, clientKeyFromRequest } from './rateLimit.js';

const cache = createCache({ maxEntries: 100, ttlMs: 30 * 60 * 1000 });
const rateLimiter = createRateLimiter({
  windowMs: 60 * 1000,
  max: Number(process.env.RATE_LIMIT_PER_MINUTE) || 20,
});

export const AVAILABLE_MODES = Object.entries(SUMMARY_MODES).map(([id, { label }]) => ({ id, label }));

/**
 * Shared POST /api/summarize handler, used by both:
 *   - the Express server (server/index.js) for local development
 *   - the Vercel serverless function (api/summarize.js) for production
 *
 * Works with any req/res pair that supports req.body (object or JSON string),
 * res.setHeader(), res.status() and res.json().
 */
export async function summarizeHandler(req, res) {
  try {
    if (req.method !== 'POST') {
      res.setHeader('Allow', 'POST');
      return res.status(405).json({ error: 'Method not allowed. Use POST.' });
    }

    const limit = rateLimiter(clientKeyFromRequest(req));
    if (!limit.allowed) {
      res.setHeader('Retry-After', String(limit.retryAfterSeconds));
      return res.status(429).json({
        error: `Too many requests. Please wait ${limit.retryAfterSeconds}s and try again.`,
      });
    }

    const body = typeof req.body === 'string' ? parseJson(req.body) : req.body || {};
    const url = (body.url || '').trim();
    const mode = SUMMARY_MODES[body.mode] ? body.mode : DEFAULT_MODE;
    const useCache = body.cache !== false;
    const forceRefresh = body.refresh === true;

    if (!url) {
      return res
        .status(400)
        .json({ error: 'Missing URL. Send JSON like { "url": "https://example.com" }.' });
    }

    let parsed;
    try {
      parsed = new URL(url);
    } catch {
      return res
        .status(400)
        .json({ error: `"${url}" is not a valid URL. Include the http:// or https:// part.` });
    }
    if (!/^https?:$/.test(parsed.protocol)) {
      return res.status(400).json({ error: 'Only http:// and https:// URLs are supported.' });
    }

    const cacheKey = `${parsed.href}::${mode}`;
    if (useCache && !forceRefresh) {
      const cached = cache.get(cacheKey);
      if (cached) {
        return res.status(200).json({ ...cached, cached: true });
      }
    }

    const startedAt = Date.now();
    const page = await scrapePage(parsed.href);
    const ai = await summarizeText(page.text, { title: page.title, mode });
    const durationMs = Date.now() - startedAt;

    const payload = {
      url: page.url,
      title: page.title,
      description: page.description,
      siteName: page.siteName,
      author: page.author,
      publishedTime: page.publishedTime,
      image: page.image,
      lang: page.lang,
      wordCount: page.wordCount,
      readingTimeMinutes: page.readingTimeMinutes,
      mode: ai.mode,
      model: ai.model,
      summary: ai.summary,
      takeaway: ai.takeaway,
      keyPoints: ai.keyPoints,
      durationMs,
      cached: false,
    };

    if (useCache) cache.set(cacheKey, payload);

    return res.status(200).json(payload);
  } catch (err) {
    console.error('[summarize] request failed:', err.message);
    return res
      .status(err.status || 500)
      .json({ error: err.message || 'Something went wrong while summarizing the page.' });
  }
}

/** GET /api/modes — lets the UI render modes without hardcoding them. */
export function modesHandler(_req, res) {
  return res.status(200).json({ default: DEFAULT_MODE, modes: AVAILABLE_MODES });
}

function parseJson(str) {
  try {
    return JSON.parse(str);
  } catch {
    return {};
  }
}
