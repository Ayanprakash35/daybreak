// AI services that accept requests straight from a browser, so a key never passes through this website.
export const AI = {
  '': { name: 'No AI', note: 'Simple rules sort your mail, and headlines appear as published.' },
  claude: { name: 'Claude (Anthropic)', base: 'https://api.anthropic.com/v1', keys: 'https://platform.claude.com/settings/keys' },
  openai: { name: 'OpenAI', base: 'https://api.openai.com/v1', keys: 'https://platform.openai.com/api-keys' },
  openrouter: { name: 'OpenRouter', base: 'https://openrouter.ai/api/v1', keys: 'https://openrouter.ai/settings/keys' },
  groq: { name: 'Groq', base: 'https://api.groq.com/openai/v1', keys: 'https://console.groq.com/keys' },
  deepseek: { name: 'DeepSeek', base: 'https://api.deepseek.com', keys: 'https://platform.deepseek.com/api_keys' },
};
/** The models this key can use. Also tells us whether the key works. */
export async function models(id, key) {
  const p = AI[id], headers = id === 'claude' ? { 'x-api-key': key, 'anthropic-version': '2023-06-01', 'anthropic-dangerous-direct-browser-access': 'true' } : { Authorization: `Bearer ${key}` };
  const ask = async path => { const r = await fetch(p.base + path, { headers, signal: AbortSignal.timeout(15000) }).catch(() => { throw new Error(`Couldn’t reach ${p.name}`); }); if (!r.ok) throw new Error([401, 403].includes(r.status) ? `${p.name} didn’t accept that key` : `${p.name} answered with error ${r.status}`); return r.json(); };
  if (id === 'openrouter') await ask('/key'); // its model list is public, so check the key separately
  const list = (await ask('/models' + (id === 'claude' ? '?limit=100' : ''))).data || [];
  return list.map(m => m.id).filter(m => !/whisper|tts|embed|dall-e|image|audio|moderation|transcribe|realtime|sora|guard/i.test(m)).sort();
}
