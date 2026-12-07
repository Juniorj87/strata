/**
 * Server-side proxy for the AsePad indexer.
 *
 * api.asepad.fun sits behind a bot rule that answers 403 to requests carrying a
 * browser's client-hint headers (sec-ch-ua, sec-fetch-*, priority, ...). The
 * browser cannot avoid sending those, so /api/candles and /api/trades never
 * reached the origin and the chart fell back to a flat spot baseline. Fetching
 * from the edge with a plain request avoids that fingerprint.
 */
const ALLOWED = new Set(['pools', 'tokens', 'candles', 'trades']);
const UPSTREAM = 'https://api.asepad.fun';

function json(body, status, cache) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': cache,
    },
  });
}

export async function proxyAsePad(request, resource) {
  if (!ALLOWED.has(resource)) return json({ error: 'not found' }, 404, 'no-store');

  const search = new URL(request.url).search;
  try {
    const upstream = await fetch(`${UPSTREAM}/api/${resource}${search}`, {
      headers: { accept: 'application/json' },
      signal: AbortSignal.timeout(10000),
    });
    const body = await upstream.text();
    return new Response(body, {
      status: upstream.status,
      headers: {
        'content-type': upstream.headers.get('content-type') || 'application/json; charset=utf-8',
        'cache-control': upstream.ok
          ? 'public, max-age=10, s-maxage=15, stale-while-revalidate=45'
          : 'no-store',
      },
    });
  } catch {
    return json({ error: 'upstream unavailable' }, 502, 'no-store');
  }
}
