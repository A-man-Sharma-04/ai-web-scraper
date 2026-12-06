import { modesHandler } from '../lib/handler.js';

// Vercel maps /api/modes to this file. Kept separate from api/summarize.js
// because Vercel routes by filename, not by path inspection.
export default modesHandler;
