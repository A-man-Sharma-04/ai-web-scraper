import { useEffect, useState } from 'react';

const EXAMPLE_URL = 'https://en.wikipedia.org/wiki/Web_scraping';
const HISTORY_KEY = 'aiws:history';
const MODES = [
  { id: 'concise', label: 'Concise', hint: '2–3 sentences' },
  { id: 'standard', label: 'Standard', hint: '3–5 sentences' },
  { id: 'detailed', label: 'Detailed', hint: '6–9 sentences' },
  { id: 'bullets', label: 'Bullets', hint: '5–7 points' },
];

function hostnameOf(url) {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
}

function formatDate(value) {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
}

function loadHistory() {
  try {
    const raw = localStorage.getItem(HISTORY_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

export default function App() {
  const [url, setUrl] = useState('');
  const [mode, setMode] = useState('standard');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState(null);
  const [history, setHistory] = useState([]);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    setHistory(loadHistory());
  }, []);

  function persistHistory(entries) {
    setHistory(entries);
    try {
      localStorage.setItem(HISTORY_KEY, JSON.stringify(entries));
    } catch {
      /* storage full or blocked — history is a nicety, not a requirement */
    }
  }

  async function handleSummarize(e, { targetOverride, refresh = false } = {}) {
    e?.preventDefault?.();
    const target = (targetOverride || url).trim();
    if (!target || loading) return;

    setUrl(target);
    setLoading(true);
    setError('');
    setResult(null);
    setCopied(false);
    try {
      const res = await fetch('/api/summarize', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: target, mode, refresh }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || `Request failed with HTTP ${res.status}.`);
      }
      setResult(data);

      // Skip cache hits in history so reopening one doesn't duplicate the entry.
      if (!data.cached) {
        const entry = {
          url: data.url,
          title: data.title,
          mode: data.mode,
          summary: data.summary,
          at: Date.now(),
        };
        const next = [entry, ...history.filter((item) => item.url !== entry.url || item.mode !== entry.mode)].slice(0, 6);
        persistHistory(next);
      }
    } catch (err) {
      setError(err.message || 'Something went wrong. Please try again.');
    } finally {
      setLoading(false);
    }
  }

  async function handleCopy() {
    if (!result) return;
    const text = [result.title, result.summary, result.takeaway && `Takeaway: ${result.takeaway}`]
      .filter(Boolean)
      .join('\n\n');
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      setError('Copy failed — your browser blocked clipboard access.');
    }
  }

  function handleDownload() {
    if (!result) return;
    const md = [
      `# ${result.title}`,
      '',
      `- Source: ${result.url}`,
      result.author ? `- Author: ${result.author}` : '',
      result.publishedTime ? `- Published: ${formatDate(result.publishedTime)}` : '',
      `- Words scraped: ${result.wordCount.toLocaleString()}`,
      `- Mode: ${result.mode} · Model: ${result.model}`,
      '',
      '## Summary',
      '',
      result.summary,
      result.takeaway ? `\n## Takeaway\n\n${result.takeaway}` : '',
      result.keyPoints?.length ? `\n## Key points\n\n${result.keyPoints.map((p) => `- ${p}`).join('\n')}` : '',
      '',
    ]
      .filter((line) => line !== undefined)
      .join('\n');

    const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = `${hostnameOf(result.url)}-summary.md`;
    link.click();
    URL.revokeObjectURL(link.href);
  }

  function clearHistory() {
    persistHistory([]);
  }

  const isBullets = result?.mode === 'bullets';

  return (
    <div className="page">
      <header className="hero">
        <span className="badge">⚡ AI Web Scraper</span>
        <h1>Summarize any web page</h1>
        <p className="subtitle">
          Paste a URL — the backend scrapes the page&rsquo;s main text and a free Groq LLM turns it
          into a summary, takeaway, and key points.
        </p>
      </header>

      <form className="url-form" onSubmit={handleSummarize}>
        <input
          className="url-input"
          type="text"
          placeholder="https://example.com/interesting-article"
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          disabled={loading}
          aria-label="Web page URL"
        />
        <button className="submit-btn" type="submit" disabled={loading || !url.trim()}>
          {loading ? (
            <>
              <span className="spinner" aria-hidden="true" /> Working…
            </>
          ) : (
            'Summarize'
          )}
        </button>
      </form>

      <div className="mode-row" role="group" aria-label="Summary style">
        {MODES.map((item) => (
          <button
            key={item.id}
            type="button"
            className={`mode-chip ${mode === item.id ? 'mode-chip--active' : ''}`}
            onClick={() => setMode(item.id)}
            disabled={loading}
            title={item.hint}
            aria-pressed={mode === item.id}
          >
            {item.label}
          </button>
        ))}
        <button
          type="button"
          className="example-chip"
          onClick={() => setUrl(EXAMPLE_URL)}
          disabled={loading}
        >
          Try an example
        </button>
      </div>

      {loading && (
        <section className="card loading-card" aria-live="polite">
          <div className="loading-head">
            <span className="spinner spinner--lg" aria-hidden="true" />
            <span>Scraping the page and generating a {mode} summary…</span>
          </div>
          <div className="skeleton">
            <div className="skeleton-line w-70" />
            <div className="skeleton-line w-100" />
            <div className="skeleton-line w-90" />
            <div className="skeleton-line w-60" />
          </div>
        </section>
      )}

      {error && (
        <div className="error-banner" role="alert">
          <strong>Something went wrong:</strong> {error}
        </div>
      )}

      {result && (
        <section className="card result-card">
          <div className="result-head">
            <div>
              <h2 className="result-title">{result.title}</h2>
              <div className="result-meta">
                <a href={result.url} target="_blank" rel="noreferrer">
                  {hostnameOf(result.url)}
                </a>
                <span className="dot">•</span>
                <span>{result.wordCount.toLocaleString()} words</span>
                <span className="dot">•</span>
                <span>{result.readingTimeMinutes} min read</span>
                {result.cached && (
                  <>
                    <span className="dot">•</span>
                    <span className="cached-tag">cached</span>
                  </>
                )}
              </div>
            </div>
            {result.image && (
              <img className="result-thumb" src={result.image} alt="" loading="lazy" />
            )}
          </div>

          {(result.author || result.publishedTime) && (
            <div className="byline">
              {result.author && <span>By {result.author}</span>}
              {result.author && result.publishedTime && <span className="dot">•</span>}
              {result.publishedTime && <span>{formatDate(result.publishedTime)}</span>}
            </div>
          )}

          <div className="summary-block">
            <div className="summary-label">
              AI Summary
              <span className="groq-chip">{result.mode}</span>
              <span className="groq-chip groq-chip--model">{result.model}</span>
            </div>
            {isBullets ? (
              <ul className="summary-list">
                {result.summary
                  .split('\n')
                  .map((line) => line.replace(/^[-•*]\s*/, '').trim())
                  .filter(Boolean)
                  .map((line, i) => (
                    <li key={i}>{line}</li>
                  ))}
              </ul>
            ) : (
              <p className="summary-text">{result.summary}</p>
            )}
          </div>

          {result.takeaway && (
            <div className="takeaway">
              <span className="takeaway-label">Key takeaway</span>
              <p>{result.takeaway}</p>
            </div>
          )}

          {result.keyPoints?.length > 0 && (
            <div className="keypoints">
              <span className="takeaway-label">Key points</span>
              <ul>
                {result.keyPoints.map((point, i) => (
                  <li key={i}>{point}</li>
                ))}
              </ul>
            </div>
          )}

          <div className="result-actions">
            <button type="button" className="ghost-btn" onClick={handleCopy}>
              {copied ? '✓ Copied' : 'Copy summary'}
            </button>
            <button type="button" className="ghost-btn" onClick={handleDownload}>
              Download .md
            </button>
            <button
              type="button"
              className="ghost-btn"
              onClick={() => handleSummarize(null, { targetOverride: result.url, refresh: true })}
              disabled={loading}
            >
              Regenerate
            </button>
            <span className="timing">{result.durationMs} ms</span>
          </div>
        </section>
      )}

      {history.length > 0 && !loading && (
        <section className="card history-card">
          <div className="history-head">
            <h3>Recent summaries</h3>
            <button type="button" className="link-btn" onClick={clearHistory}>
              Clear
            </button>
          </div>
          <ul className="history-list">
            {history.map((item) => (
              <li key={`${item.url}-${item.mode}-${item.at}`}>
                <button
                  type="button"
                  className="history-item"
                  onClick={() => handleSummarize(null, { targetOverride: item.url })}
                >
                  <span className="history-title">{item.title}</span>
                  <span className="history-meta">
                    {hostnameOf(item.url)} · {item.mode}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      <footer className="footer">
        Built with React + Vite, Express, Cheerio and Groq ·{' '}
        <a href="https://github.com/A-man-Sharma-04/ai-web-scraper" target="_blank" rel="noreferrer">
          Source code
        </a>
      </footer>
    </div>
  );
}
