const endpoint = 'https://pagespeedonline.googleapis.com/pagespeedonline/v5/runPagespeed';

export function targetUrl(value) {
  if (typeof value !== 'string' || !/^https?:\/\//i.test(value) ||
      /[\x00-\x20\x7f\\]/.test(value) || !URL.canParse(value)) {
    throw new Error('Invalid HTTP(S) URL');
  }
  const url = new URL(value);
  if (url.username || url.password) throw new Error('Credentials in URL');
  return url.href;
}

export async function apiRequest(value, device = 'mobile') {
  const request = new URL(endpoint);
  request.searchParams.set('url', targetUrl(value));
  request.searchParams.set('strategy', device);
  const key = process.env.PSI_API_KEY?.trim();
  let response;
  try {
    response = await fetch(request, {
      headers: key ? { 'x-goog-api-key': key } : {},
      redirect: 'error',
      signal: AbortSignal.timeout(120_000),
    });
  } catch {
    throw new Error('PageSpeed connection failed or timed out');
  }
  if (!response.ok) {
    await response.body?.cancel().catch(() => {});
    throw new Error('PageSpeed HTTP ' + response.status);
  }
  try {
    return await response.json();
  } catch {
    throw new Error('Invalid PageSpeed response');
  }
}
