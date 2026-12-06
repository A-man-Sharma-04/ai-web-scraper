// Vercel maps /api/health to this file, mirroring the Express route.
export default function handler(_req, res) {
  res.setHeader('Cache-Control', 'no-store');
  return res.status(200).json({ ok: true });
}
