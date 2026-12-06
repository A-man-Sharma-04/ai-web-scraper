import test from 'node:test';
import assert from 'node:assert/strict';
import { SUMMARY_MODES, DEFAULT_MODE, summarizeText } from '../lib/groq.js';

test('exposes the expected summary modes and default', () => {
  assert.deepEqual(Object.keys(SUMMARY_MODES).sort(), ['bullets', 'concise', 'detailed', 'standard']);
  assert.equal(DEFAULT_MODE, 'standard');
});

test('throws a clear configuration error when the API key is missing', async () => {
  const previous = process.env.GROQ_API_KEY;
  delete process.env.GROQ_API_KEY;
  try {
    await assert.rejects(() => summarizeText('some page text'), {
      status: 500,
      message: /GROQ_API_KEY is not configured/,
    });
  } finally {
    if (previous !== undefined) process.env.GROQ_API_KEY = previous;
  }
});

test('summarizeText parses structured JSON from the model', async () => {
  const previousKey = process.env.GROQ_API_KEY;
  const realFetch = globalThis.fetch;
  process.env.GROQ_API_KEY = 'test-key';
  globalThis.fetch = async () => ({
    ok: true,
    json: async () => ({
      model: 'openai/gpt-oss-120b',
      choices: [
        {
          message: {
            content: JSON.stringify({
              summary: 'This page explains web scraping.',
              takeaway: 'Scraping is widely used for data collection.',
              keyPoints: ['Point one', 'Point two', 'Point three', 'Point four', 'Point five'],
            }),
          },
        },
      ],
    }),
  });

  try {
    const ai = await summarizeText('page text', { title: 'T', mode: 'concise' });
    assert.equal(ai.summary, 'This page explains web scraping.');
    assert.equal(ai.takeaway, 'Scraping is widely used for data collection.');
    assert.equal(ai.keyPoints.length, 4, 'key points should be capped at 4');
    assert.equal(ai.mode, 'concise');
    assert.equal(ai.model, 'openai/gpt-oss-120b');
  } finally {
    globalThis.fetch = realFetch;
    if (previousKey === undefined) delete process.env.GROQ_API_KEY;
    else process.env.GROQ_API_KEY = previousKey;
  }
});

test('summarizeText falls back to raw text when the model returns prose', async () => {
  const previousKey = process.env.GROQ_API_KEY;
  const realFetch = globalThis.fetch;
  process.env.GROQ_API_KEY = 'test-key';
  globalThis.fetch = async () => ({
    ok: true,
    json: async () => ({
      choices: [{ message: { content: 'A plain prose summary with no JSON at all.' } }],
    }),
  });

  try {
    const ai = await summarizeText('page text', { title: 'T' });
    assert.equal(ai.summary, 'A plain prose summary with no JSON at all.');
    assert.deepEqual(ai.keyPoints, []);
  } finally {
    globalThis.fetch = realFetch;
    if (previousKey === undefined) delete process.env.GROQ_API_KEY;
    else process.env.GROQ_API_KEY = previousKey;
  }
});

test('summarizeText splits bullet summaries that arrive on a single line', async () => {
  const previousKey = process.env.GROQ_API_KEY;
  const realFetch = globalThis.fetch;
  process.env.GROQ_API_KEY = 'test-key';
  globalThis.fetch = async () => ({
    ok: true,
    json: async () => ({
      choices: [
        {
          message: {
            content: JSON.stringify({
              summary: '- First point - Second point - Third point',
              takeaway: '',
              keyPoints: [],
            }),
          },
        },
      ],
    }),
  });

  try {
    const ai = await summarizeText('page text', { title: 'T', mode: 'bullets' });
    assert.deepEqual(ai.summary.split('\n'), ['- First point', '- Second point', '- Third point']);
  } finally {
    globalThis.fetch = realFetch;
    if (previousKey === undefined) delete process.env.GROQ_API_KEY;
    else process.env.GROQ_API_KEY = previousKey;
  }
});

test('summarizeText surfaces Groq API errors with the upstream detail', async () => {
  const previousKey = process.env.GROQ_API_KEY;
  const realFetch = globalThis.fetch;
  process.env.GROQ_API_KEY = 'test-key';
  globalThis.fetch = async () => ({
    ok: false,
    status: 429,
    text: async () => '{"error":{"message":"rate limit exceeded"}}',
  });

  try {
    await assert.rejects(() => summarizeText('page text'), {
      status: 502,
      message: /HTTP 429.*rate limit exceeded/,
    });
  } finally {
    globalThis.fetch = realFetch;
    if (previousKey === undefined) delete process.env.GROQ_API_KEY;
    else process.env.GROQ_API_KEY = previousKey;
  }
});
