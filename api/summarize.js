import { summarizeHandler, modesHandler } from '../lib/handler.js';

// Vercel serverless function — same logic as the Express route.
export const config = { maxDuration: 30 };

export default function handler(req, res) {
  if (req.url?.includes('/modes')) return modesHandler(req, res);
  return summarizeHandler(req, res);
}
