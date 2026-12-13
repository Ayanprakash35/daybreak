// Stand-ins for the few things the shared code expects from Node. esbuild swaps these in for the website.
const sample = new URLSearchParams(location.search).has('sample');
export const process = { platform: 'web', env: { DAYBREAK_DEMO: sample ? '1' : '' }, loadEnvFile() {} };

export const Buffer = {
  from(s, enc) {
    const bytes = enc === 'base64' || enc === 'base64url' ? Uint8Array.from(atob(String(s).replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0)) : new TextEncoder().encode(s);
    return { length: bytes.length, toString: () => new TextDecoder().decode(bytes) };
  },
};

// These answer browsers directly; everything else goes through the relay at /get.
export const DIRECT = ['api.open-meteo.com', 'geocoding-api.open-meteo.com', 'api.wikimedia.org', 'gmail.googleapis.com', 'www.googleapis.com', 'graph.microsoft.com', 'login.microsoftonline.com', 'api.anthropic.com', 'api.openai.com', 'openrouter.ai', 'api.groq.com', 'api.deepseek.com'];
const real = globalThis.fetch.bind(globalThis);
export function fetch(input, init = {}) {
  const url = new URL(input?.url || input, location.href);
  if (url.origin === location.origin) return real(input, init);
  if (DIRECT.includes(url.hostname)) {
    const headers = new Headers(init.headers); headers.delete('User-Agent'); // browsers send their own
    return real(input, { ...init, headers });
  }
  return real(`/get?u=${encodeURIComponent(url.href)}`, { signal: init.signal }); // the relay only ever gets the address
}
