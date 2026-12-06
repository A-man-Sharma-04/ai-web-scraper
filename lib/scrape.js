import * as cheerio from 'cheerio';
import { assertSafeUrl } from './security.js';

const MAX_TEXT_CHARS = 12000;
const FETCH_TIMEOUT_MS = 15000;
const WORDS_PER_MINUTE = 220;

/**
 * Fetches a web page and extracts its main readable text plus metadata.
 * Intentionally simple: plain HTML fetch, no JS rendering or bot-protection bypass.
 */
export async function scrapePage(url) {
  const safeUrl = await assertSafeUrl(url);
  const { html, finalUrl } = await fetchHtml(safeUrl.href);
  const $ = cheerio.load(html);

  const title =
    clean($('title').first().text()) ||
    clean($('meta[property="og:title"]').attr('content')) ||
    clean($('meta[name="twitter:title"]').attr('content')) ||
    safeUrl.hostname;

  const description =
    clean($('meta[name="description"]').attr('content')) ||
    clean($('meta[property="og:description"]').attr('content')) ||
    clean($('meta[name="twitter:description"]').attr('content')) ||
    '';

  const siteName =
    clean($('meta[property="og:site_name"]').attr('content')) ||
    safeUrl.hostname.replace(/^www\./, '');

  const author =
    clean($('meta[name="author"]').attr('content')) ||
    clean($('meta[property="article:author"]').attr('content')) ||
    clean($('[rel="author"]').first().text()) ||
    '';

  const publishedTime =
    clean($('meta[property="article:published_time"]').attr('content')) ||
    clean($('meta[name="date"]').attr('content')) ||
    clean($('time[datetime]').attr('datetime')) ||
    '';

  const image = absoluteUrl(
    clean($('meta[property="og:image"]').attr('content')) ||
      clean($('meta[name="twitter:image"]').attr('content')),
    finalUrl
  );

  const lang = clean($('html').attr('lang')) || '';

  // Prefer the semantic content container; fall back to the body.
  $('script, style, noscript, iframe, svg, nav, header, footer, aside, form, button, [aria-hidden="true"]').remove();

  const container = $('main').length ? $('main') : $('article').length ? $('article') : $('body');

  const text = extractReadableText($, container).slice(0, MAX_TEXT_CHARS);

  if (!text) {
    throw httpError(
      422,
      'No readable text found on that page — it may be rendered entirely with JavaScript.'
    );
  }

  const wordCount = text.split(/\s+/).length;

  return {
    title,
    description,
    siteName,
    author,
    publishedTime,
    image,
    lang,
    url: finalUrl,
    text,
    textLength: text.length,
    wordCount,
    readingTimeMinutes: Math.max(1, Math.round(wordCount / WORDS_PER_MINUTE)),
  };
}

/**
 * Cheerio text() joins block elements without separators, which glues the last
 * word of one paragraph to the first of the next. Collect block-level elements
 * individually and join them with spaces so the model gets clean boundaries.
 */
function extractReadableText($, container) {
  const blocks = container.find('p, li, h1, h2, h3, h4, blockquote, pre, td');
  const parts = blocks
    .map((_, el) => clean($(el).text()))
    .get()
    .filter(Boolean);

  if (parts.length > 0) return parts.join(' ').replace(/\s+/g, ' ').trim();

  // Pages without real block markup (e.g. divs only) — fall back to flat text.
  return clean(container.text());
}

function clean(value) {
  return typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : '';
}

function absoluteUrl(value, base) {
  if (!value) return '';
  try {
    return new URL(value, base).href;
  } catch {
    return '';
  }
}

async function fetchHtml(url) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  let res;
  try {
    res = await fetch(url, {
      signal: controller.signal,
      redirect: 'follow',
      headers: {
        'User-Agent':
          'Mozilla/5.0 (compatible; AIWebScraper/1.0; +https://github.com/A-man-Sharma-04/ai-web-scraper)',
        Accept: 'text/html,application/xhtml+xml',
      },
    });
  } catch (err) {
    const reason = err.name === 'AbortError' ? 'the request timed out' : err.message;
    throw httpError(502, `Could not reach the site (${reason}). Check the URL and try again.`);
  } finally {
    clearTimeout(timer);
  }

  if (!res.ok) {
    throw httpError(502, `The site responded with HTTP ${res.status} ${res.statusText}.`);
  }

  const contentType = res.headers.get('content-type') || '';
  if (contentType && !contentType.includes('html')) {
    throw httpError(422, `That URL does not point to an HTML page (got "${contentType}").`);
  }

  // A redirect can land on a private address; re-check the final URL.
  await assertSafeUrl(res.url || url);

  return { html: await res.text(), finalUrl: res.url || url };
}

function httpError(status, message) {
  return Object.assign(new Error(message), { status });
}
