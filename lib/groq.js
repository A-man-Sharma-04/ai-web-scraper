const GROQ_API_URL = 'https://api.groq.com/openai/v1/chat/completions';
const DEFAULT_MODEL = 'openai/gpt-oss-120b';

export const SUMMARY_MODES = {
  concise: {
    label: 'Concise',
    instruction: 'Write a tight 2-3 sentence summary covering only the essential point.',
  },
  standard: {
    label: 'Standard',
    instruction: 'Write a clear 3-5 sentence summary of the page.',
  },
  detailed: {
    label: 'Detailed',
    instruction:
      'Write a thorough 6-9 sentence summary covering the main argument, supporting details, and conclusions.',
  },
  bullets: {
    label: 'Bullets',
    instruction:
      'Summarize the page as 5-7 short bullet points, each one sentence starting with "- ".',
  },
};

export const DEFAULT_MODE = 'standard';
const MAX_KEY_POINTS = 4;

const SYSTEM_PROMPT = `You are a precise web page summarizer. Use only facts present in the provided content — never invent details.
Return the summary in the requested style, plus the single most important takeaway and up to ${MAX_KEY_POINTS} key points.`;

function buildPrompt({ text, title, mode }) {
  const style = SUMMARY_MODES[mode] || SUMMARY_MODES[DEFAULT_MODE];
  return `Summarize the web page below.

Style: ${style.instruction}

Return valid JSON only, matching exactly this shape:
{
  "summary": "the summary text",
  "takeaway": "one sentence capturing the single most important point",
  "keyPoints": ["short point", "short point"]
}

Page title: ${title || 'unknown'}

Page content:
${text}`;
}

/**
 * Calls the Groq chat completions API (free tier) to summarize extracted page text.
 * Model is configurable via the GROQ_MODEL env var; summary style via `mode`.
 */
export async function summarizeText(text, { title, mode = DEFAULT_MODE } = {}) {
  const apiKey = process.env.GROQ_API_KEY;
  if (!apiKey || apiKey === 'your_groq_api_key_here') {
    throw httpError(
      500,
      'GROQ_API_KEY is not configured. Add your free key from console.groq.com to the .env file (see README).'
    );
  }
  const model = process.env.GROQ_MODEL || DEFAULT_MODEL;
  const resolvedMode = SUMMARY_MODES[mode] ? mode : DEFAULT_MODE;

  // gpt-oss models spend completion budget on hidden reasoning tokens — keep the
  // effort low so the token cap still leaves room for the actual answer.
  const payload = {
    model,
    temperature: 0.3,
    max_tokens: 1200,
    messages: [
      { role: 'system', content: SYSTEM_PROMPT },
      { role: 'user', content: buildPrompt({ text, title, mode: resolvedMode }) },
    ],
  };
  if (model.includes('gpt-oss')) payload.reasoning_effort = 'low';
  if (model.includes('qwen')) payload.response_format = { type: 'json_object' };

  let res;
  try {
    res = await fetch(GROQ_API_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify(payload),
    });
  } catch (err) {
    throw httpError(502, `Could not reach the Groq API: ${err.message}`);
  }

  if (!res.ok) {
    const body = await res.text().catch(() => '');
    const detail = body ? ` — ${body.slice(0, 300)}` : '';
    throw httpError(res.status === 401 ? 500 : 502, `Groq API error (HTTP ${res.status})${detail}`);
  }

  const data = await res.json();
  const raw = data.choices?.[0]?.message?.content?.trim();
  if (!raw) {
    throw httpError(502, 'Groq returned an empty summary. Try again.');
  }

  return { ...parseModelOutput(raw, resolvedMode), model: data.model || model, mode: resolvedMode };
}

/**
 * Models occasionally wrap JSON in prose or code fences, and bullet mode
 * legitimately wants "- " lines. Parse defensively, falling back to raw text.
 */
function parseModelOutput(raw, mode) {
  const json = extractJson(raw);

  if (json && typeof json.summary === 'string' && json.summary.trim()) {
    const summary = json.summary.trim();
    return {
      summary: mode === 'bullets' ? normalizeBulletLines(summary) : summary,
      takeaway: typeof json.takeaway === 'string' ? json.takeaway.trim() : '',
      keyPoints: normalizeKeyPoints(json.keyPoints),
    };
  }

  const cleaned = stripCodeFences(raw);
  const lines = cleaned.split('\n').filter((line) => line.trim());
  return {
    summary: cleaned,
    takeaway: '',
    // Bullet mode's summary IS the list — don't truncate or duplicate it.
    // Prose fallbacks only yield key points when the model actually listed several lines.
    keyPoints: mode === 'bullets' || lines.length < 2 ? [] : linesToPoints(cleaned),
  };
}

function extractJson(raw) {
  const start = raw.indexOf('{');
  const end = raw.lastIndexOf('}');
  if (start === -1 || end <= start) return null;
  try {
    return JSON.parse(raw.slice(start, end + 1));
  } catch {
    return null;
  }
}

function stripCodeFences(raw) {
  return raw.replace(/^```(?:json|markdown)?\s*/i, '').replace(/```$/, '').trim();
}

/**
 * Bullet mode often comes back as one line ("- a - b - c") instead of real
 * newlines, which would render as a single giant list item in the UI.
 * Split on markers and re-emit one bullet per line.
 */
function normalizeBulletLines(summary) {
  const lines = summary
    .split('\n')
    .flatMap((line) => line.split(/(?:^|\s)[-•*]\s+/))
    .map((line) => line.trim())
    .filter(Boolean);
  const bullets = lines.length > 0 ? lines : [summary.trim()];
  return bullets.map((line) => `- ${line}`).join('\n');
}

function normalizeKeyPoints(value) {
  if (!Array.isArray(value)) return [];
  return value
    .map((point) => (typeof point === 'string' ? point.replace(/^[-•*]\s*/, '').trim() : ''))
    .filter(Boolean)
    .slice(0, MAX_KEY_POINTS);
}

function linesToPoints(text) {
  return text
    .split('\n')
    .map((line) => line.replace(/^[-•*]\s*/, '').trim())
    .filter((line) => line.length > 0)
    .slice(0, MAX_KEY_POINTS);
}

function httpError(status, message) {
  return Object.assign(new Error(message), { status });
}
