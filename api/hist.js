// Função serverless da Vercel: histórico compartilhado do Preço do Cacau.
// Guarda os dados em um Redis (Upstash) ligado ao projeto pela Vercel.
const U = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
const TK = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
const H = 'cacau:hist';
const SEEDED = 'cacau:seeded';

async function redis(...cmd) {
  const r = await fetch(U, {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + TK, 'Content-Type': 'application/json' },
    body: JSON.stringify(cmd),
  });
  const j = await r.json();
  if (j.error) throw new Error(j.error);
  return j.result;
}

const SEED = [[17, 5177, 5.7797], [18, 5002, 5.8818], [19, 5201, 5.9349], [20, 5270, 5.9491],
  [23, 5299, 5.9306], [24, 5413, 5.9066], [25, 5434, 5.8213]];

async function seedIfNeeded() {
  if ((await redis('SETNX', SEEDED, '1')) !== 1) return;
  for (const [d, ny, fx] of SEED) {
    const b = (ny * fx) / 1000;
    const body = { t: Date.UTC(2026, 10, d, 18, 30), ny, fx, b, a: b * 0.8, c: b * 0.7, p1: 80, p2: 70, src: 'fechamento' };
    await redis('HSET', H, 's-2026' + '11' + String(d).padStart(2, '0'), JSON.stringify(body));
  }
}

const num = (v) => typeof v === 'number' && isFinite(v);

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  if (!U || !TK) return res.status(500).json({ error: 'Banco de dados não conectado.' });
  try {
    if (req.method === 'GET') {
      let flat = await redis('HGETALL', H);
      if (!flat || !flat.length) {
        await seedIfNeeded();
        flat = await redis('HGETALL', H);
      }
      const items = [];
      for (let i = 0; i < (flat || []).length; i += 2) {
        try { items.push({ id: flat[i], body: JSON.parse(flat[i + 1]) }); } catch (e) {}
      }
      return res.status(200).json({ items });
    }
    if (req.method === 'POST') {
      const need = process.env.ACCESS_KEY;
      if (need && req.headers['x-key'] !== need) return res.status(401).json({ error: 'auth' });
      const { op, id, body } = req.body || {};
      if (typeof id !== 'string' || !/^[\w-]{1,40}$/.test(id)) return res.status(400).json({ error: 'id' });
      if (op === 'DELETE') {
        await redis('HDEL', H, id);
        return res.status(200).json({ ok: true });
      }
      if (op === 'PUT') {
        if (!body || !num(body.t) || !num(body.ny) || !num(body.fx)) return res.status(400).json({ error: 'body' });
        const clean = {};
        for (const k of ['t', 'ny', 'fx', 'b', 'a', 'c', 'p1', 'p2']) if (num(body[k])) clean[k] = body[k];
        clean.src = body.src === 'fechamento' ? 'fechamento' : 'parcial';
        await redis('HSET', H, id, JSON.stringify(clean));
        return res.status(200).json({ ok: true });
      }
      return res.status(400).json({ error: 'op' });
    }
    return res.status(405).json({ error: 'method' });
  } catch (e) {
    return res.status(500).json({ error: 'server' });
  }
};
