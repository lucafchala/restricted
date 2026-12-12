// O código certo é o mesmo que o index.html calcula (_code(_tgt), cálculo v2):
// o enigma é resolvível pela página, então não há o que esconder aqui além do
// que ela já mostra. Mantenha as duas cópias iguais. Um segredo CTF_CODE no
// Worker, se existir, tem prioridade (para trocar o código sem mexer na página).
const PFX = 'RSTR26';
const TGT = 20885760; // new Date('1989-11-09').getTime() / 30000
function codigoV2(ep: number): string {
  const raw = PFX + ep;
  let h = 5381;
  for (let i = 0; i < raw.length; i++) h = (((h << 5) + h) ^ raw.charCodeAt(i)) | 0;
  return ((h >>> 0).toString(36).toUpperCase() + '000000').slice(0, 6);
}

const CORS: HeadersInit = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
};

interface Env {
  KV: KVNamespace;
  CTF_CODE?: string;
}

interface LeaderboardEntry {
  username: string;
  ts: string;
  social?: string;
}

/** Comparação em tempo constante (o tamanho, 6, não é segredo). */
function iguais(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...CORS, 'Content-Type': 'application/json' },
  });
}

async function checkRateLimit(
  kv: KVNamespace,
  ip: string,
  key: string,
  limit: number,
  windowSecs: number,
): Promise<boolean> {
  const window = Math.floor(Date.now() / (windowSecs * 1000));
  const kvKey = `ratelimit:${key}:${ip}:${window}`;
  const count = parseInt((await kv.get(kvKey)) ?? '0', 10);
  if (count >= limit) return false;
  await kv.put(kvKey, String(count + 1), { expirationTtl: windowSecs });
  return true;
}


/**
 * O "social" sai na página como texto ou como link. Link só https:, montado de
 * novo pelo URL (sem aspas, espaço ou esquema estranho); o resto vira texto
 * curto, sem caractere de controle.
 */
function limpaSocial(v: unknown): string | undefined {
  if (typeof v !== 'string') return undefined;
  const t = v.trim().slice(0, 64);
  if (!t) return undefined;
  if (/^https?:/i.test(t)) {
    try {
      const u = new URL(t);
      if (u.protocol !== 'https:' || u.username || u.password) return undefined;
      const href = u.href;
      return href.length <= 96 ? href : undefined;
    } catch { return undefined; }
  }
  return t.replace(/[\u0000-\u001f\u007f"<>]/g, '') || undefined;
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    if (request.method === 'OPTIONS') {
      return new Response(null, { headers: CORS });
    }

    const url = new URL(request.url);

    if (request.method === 'GET' && url.searchParams.get('action') === 'list') {
      try {
        const entries = (await env.KV.get('entries', 'json') as LeaderboardEntry[]) || [];
        return json(entries);
      } catch {
        return json([]);
      }
    }

    if (request.method === 'POST') {
      const ip = request.headers.get('CF-Connecting-IP') ?? 'unknown';
      const allowed = await checkRateLimit(env.KV, ip, 'submit', 5, 3600);
      if (!allowed) {
        return json({ ok: false, error: 'Too many requests. Try again later.' }, 429);
      }

      try {
        const body = await request.json() as Partial<LeaderboardEntry & { code: string }>;
        const { username, code, social } = body;

        if (!username || typeof username !== 'string') {
          return json({ ok: false, error: 'Username required.' });
        }
        const valido = ((env.CTF_CODE || '').trim() || codigoV2(TGT)).toUpperCase();
        if (typeof code !== 'string' || !iguais(code.trim().toUpperCase(), valido)) {
          return json({ ok: false, error: 'Invalid code.' });
        }

        const trimmed = username.trim().slice(0, 32);
        if (!trimmed) return json({ ok: false, error: 'Username required.' });

        const entries = (await env.KV.get('entries', 'json') as LeaderboardEntry[]) || [];
        if (entries.some(e => e.username.toLowerCase() === trimmed.toLowerCase())) {
          return json({ ok: false, error: 'Username already taken.' });
        }

        // A data é sempre a do servidor: a do cliente deixava qualquer um se
        // pôr no topo com uma data antiga, ou gravar um texto qualquer no campo.
        const entry: LeaderboardEntry = { username: trimmed, ts: new Date().toISOString() };
        const soc = limpaSocial(social);
        if (soc) entry.social = soc;
        entries.push(entry);
        await env.KV.put('entries', JSON.stringify(entries));
        return json({ ok: true });
      } catch {
        return json({ ok: false, error: 'Server error.' }, 500);
      }
    }

    return new Response('Not found', { status: 404, headers: CORS });
  },
};
