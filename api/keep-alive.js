export const config = {
  runtime: 'edge',
};

const FETCH_TIMEOUT_MS = 8000;

export default async function handler(request) {
  const headers = {
    'Content-Type': 'application/json',
    'Cache-Control': 'no-store, no-cache, must-revalidate',
  };

  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return new Response(JSON.stringify({ ok: false, error: 'Method not allowed' }), {
      status: 405,
      headers,
    });
  }

  const cronSecret = process.env.CRON_SECRET;
  if (cronSecret) {
    const authHeader = request.headers.get('authorization');
    if (authHeader !== `Bearer ${cronSecret}`) {
      return new Response(JSON.stringify({ ok: false, error: 'Unauthorized' }), {
        status: 401,
        headers,
      });
    }
  }

  const supabaseUrl = process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL;
  const supabaseKey = process.env.VITE_SUPABASE_ANON_KEY || process.env.SUPABASE_ANON_KEY;
  const timestamp = new Date().toISOString();

  if (!supabaseUrl || !supabaseKey) {
    return new Response(
      JSON.stringify({ ok: false, error: 'Supabase environment variables not configured', timestamp }),
      { status: 500, headers }
    );
  }

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);

  try {
    const res = await fetch(`${supabaseUrl}/rest/v1/estabelecimentos?select=id&limit=1`, {
      method: 'GET',
      headers: {
        apikey: supabaseKey,
        Authorization: `Bearer ${supabaseKey}`,
      },
      signal: controller.signal,
    });

    if (!res.ok) {
      return new Response(
        JSON.stringify({
          ok: false,
          supabaseStatus: res.status,
          error: 'Supabase returned a non-OK status',
          timestamp,
        }),
        { status: 503, headers }
      );
    }

    return new Response(
      JSON.stringify({ ok: true, supabaseStatus: res.status, timestamp }),
      { status: 200, headers }
    );
  } catch (err) {
    console.error('[keep-alive] Supabase ping failed:', err);
    return new Response(
      JSON.stringify({
        ok: false,
        error: err instanceof Error && err.name === 'AbortError' ? 'Supabase timeout' : 'Supabase unreachable',
        timestamp,
      }),
      { status: 503, headers }
    );
  } finally {
    clearTimeout(timeoutId);
  }
}
