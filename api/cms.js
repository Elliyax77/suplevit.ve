const CMS_KEY = 'suplevit:cms:v1';

function getAdminPassword() {
  return process.env.ADMIN_PASSWORD || 'suplevit2026';
}

function getStorageAdapter() {
  const redisUrl = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
  const redisToken = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
  if (redisUrl && redisToken) {
    return {
      name: 'redis',
      async read() {
        const res = await fetch(`${redisUrl.replace(/\/$/, '')}/get/${encodeURIComponent(CMS_KEY)}`, {
          headers: { Authorization: `Bearer ${redisToken}` },
        });
        if (!res.ok) throw new Error(`Redis GET ${res.status}`);
        const json = await res.json();
        if (!json.result) return null;
        let val = json.result;
        while (typeof val === 'string') {
          val = JSON.parse(val);
        }
        return val;
      },
      async write(payload) {
        const res = await fetch(`${redisUrl.replace(/\/$/, '')}/set/${encodeURIComponent(CMS_KEY)}`, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${redisToken}`,
            'Content-Type': 'text/plain; charset=utf-8',
          },
          body: JSON.stringify(payload),
        });
        if (!res.ok) throw new Error(`Redis SET ${res.status}`);
      },
      async clear() {
        const res = await fetch(`${redisUrl.replace(/\/$/, '')}/del/${encodeURIComponent(CMS_KEY)}`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${redisToken}` },
        });
        if (!res.ok) throw new Error(`Redis DEL ${res.status}`);
      },
    };
  }

  const supabaseUrl = process.env.SUPABASE_URL;
  const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (supabaseUrl && supabaseKey) {
    const base = `${supabaseUrl.replace(/\/$/, '')}/rest/v1/suplevit_cms`;
    const headers = {
      apikey: supabaseKey,
      Authorization: `Bearer ${supabaseKey}`,
      'Content-Type': 'application/json',
    };
    return {
      name: 'supabase',
      async read() {
        const res = await fetch(`${base}?id=eq.main&select=payload`, { headers });
        if (!res.ok) throw new Error(`Supabase GET ${res.status}`);
        const rows = await res.json();
        return rows[0]?.payload || null;
      },
      async write(payload) {
        const res = await fetch(`${base}?on_conflict=id`, {
          method: 'POST',
          headers: { ...headers, Prefer: 'resolution=merge-duplicates,return=minimal' },
          body: JSON.stringify({ id: 'main', payload }),
        });
        if (!res.ok) throw new Error(`Supabase UPSERT ${res.status}`);
      },
      async clear() {
        const res = await fetch(`${base}?id=eq.main`, { method: 'DELETE', headers });
        if (!res.ok) throw new Error(`Supabase DELETE ${res.status}`);
      },
    };
  }

  const githubToken = process.env.GITHUB_TOKEN;
  if (githubToken) {
    const repo = process.env.GITHUB_REPO || 'Elliyax77/suplevit.ve';
    const branch = process.env.GITHUB_BRANCH || 'main';
    const filePath = process.env.GITHUB_CMS_PATH || 'cms-data.json';
    const apiBase = `https://api.github.com/repos/${repo}/contents/${filePath}`;
    const headers = {
      Authorization: `Bearer ${githubToken}`,
      Accept: 'application/vnd.github+json',
      'User-Agent': 'suplevit-cms-backend',
    };

    const getExisting = async () => {
      const res = await fetch(`${apiBase}?ref=${encodeURIComponent(branch)}`, { headers });
      if (res.status === 404) return null;
      if (!res.ok) throw new Error(`GitHub GET ${res.status}`);
      return res.json();
    };

    return {
      name: 'github',
      async read() {
        const file = await getExisting();
        if (!file?.content) return null;
        const raw = Buffer.from(file.content.replace(/\n/g, ''), 'base64').toString('utf8');
        return JSON.parse(raw);
      },
      async write(payload) {
        const existing = await getExisting();
        const content = Buffer.from(JSON.stringify(payload, null, 2), 'utf8').toString('base64');
        const res = await fetch(apiBase, {
          method: 'PUT',
          headers: { ...headers, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            message: 'chore(cms): update store catalog from dashboard',
            content,
            branch,
            ...(existing?.sha ? { sha: existing.sha } : {}),
          }),
        });
        if (!res.ok) throw new Error(`GitHub PUT ${res.status}`);
      },
      async clear() {
        const existing = await getExisting();
        if (!existing?.sha) return;
        const res = await fetch(apiBase, {
          method: 'DELETE',
          headers: { ...headers, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            message: 'chore(cms): reset store catalog to defaults',
            sha: existing.sha,
            branch,
          }),
        });
        if (!res.ok) throw new Error(`GitHub DELETE ${res.status}`);
      },
    };
  }

  return null;
}

async function readJsonBody(req) {
  if (req.body && typeof req.body === 'object') return req.body;
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  if (chunks.length === 0) return {};
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store, max-age=0');
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, DELETE, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, x-admin-password');

  if (req.method === 'OPTIONS') {
    return res.status(204).end();
  }

  const storage = getStorageAdapter();

  if (req.method === 'GET') {
    if (!storage) {
      return res.status(200).json({ configured: false, data: null });
    }
    try {
      const data = await storage.read();
      return res.status(200).json({ configured: true, backend: storage.name, data });
    } catch (err) {
      console.error('CMS GET error:', err);
      return res.status(500).json({ error: 'READ_FAILED', message: err.message });
    }
  }

  const sentPassword = req.headers['x-admin-password'];
  if (sentPassword !== getAdminPassword()) {
    return res.status(401).json({ error: 'UNAUTHORIZED', message: 'Clave administrativa inválida.' });
  }

  if (!storage) {
    return res.status(503).json({
      error: 'BACKEND_NOT_CONFIGURED',
      message: 'Falta configurar almacenamiento persistente en Vercel (KV_REST_API_URL/TOKEN, SUPABASE_URL/SERVICE_ROLE_KEY o GITHUB_TOKEN).',
    });
  }

  if (req.method === 'POST') {
    try {
      const body = await readJsonBody(req);
      if (!body || !Array.isArray(body.categories)) {
        return res.status(400).json({ error: 'INVALID_PAYLOAD', message: 'Payload inválido.' });
      }
      const payload = {
        restaurant: body.restaurant || {},
        theme: body.theme || {},
        categories: body.categories,
        updatedAt: new Date().toISOString(),
      };
      await storage.write(payload);
      return res.status(200).json({ ok: true, backend: storage.name, updatedAt: payload.updatedAt });
    } catch (err) {
      console.error('CMS POST error:', err);
      return res.status(500).json({ error: 'WRITE_FAILED', message: err.message });
    }
  }

  if (req.method === 'DELETE') {
    try {
      await storage.clear();
      return res.status(200).json({ ok: true });
    } catch (err) {
      console.error('CMS DELETE error:', err);
      return res.status(500).json({ error: 'DELETE_FAILED', message: err.message });
    }
  }

  return res.status(405).json({ error: 'METHOD_NOT_ALLOWED' });
}
