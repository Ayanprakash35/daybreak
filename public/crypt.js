// End-to-end encryption shared by the Mac (Node) and the phone (browser).
// passphrase -> PBKDF2 -> one master key -> HKDF -> an encryption key (never leaves your
// devices) and a separate sign-in token (the server only ever stores its hash).
const enc = new TextEncoder(), dec = new TextDecoder(), S = crypto.subtle;
export const ROUNDS = 600000;

export function b64(buf) {
  const u = new Uint8Array(buf); let s = '';
  for (let i = 0; i < u.length; i += 32768) s += String.fromCharCode(...u.subarray(i, i + 32768));
  return btoa(s);
}
export const unb64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
export const randomB64 = n => b64(crypto.getRandomValues(new Uint8Array(n)));
export const hash = async s => b64(await S.digest('SHA-256', enc.encode(s)));

export async function deriveKeys(passphrase, salt) {
  const base = await S.importKey('raw', enc.encode(passphrase.normalize('NFKC')), 'PBKDF2', false, ['deriveBits']);
  const master = await S.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: unb64(salt), iterations: ROUNDS }, base, 256);
  const hk = await S.importKey('raw', master, 'HKDF', false, ['deriveBits']);
  const part = info => S.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(), info: enc.encode(info) }, hk, 256);
  return { key: b64(await part('daybreak encrypt')), token: b64(await part('daybreak sign in')) };
}

const aes = key => S.importKey('raw', unb64(key), 'AES-GCM', false, ['encrypt', 'decrypt']);
const pipe = async (bytes, stream) => new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(stream)).arrayBuffer());

/** `name` is bound into the seal, so one stored item can't be passed off as another. */
export async function sealBytes(key, name, bytes) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const body = new Uint8Array(await S.encrypt({ name: 'AES-GCM', iv, additionalData: enc.encode(name) }, await aes(key), bytes));
  const out = new Uint8Array(12 + body.length); out.set(iv); out.set(body, 12);
  return b64(out);
}
export async function openBytes(key, name, text) {
  const u = unb64(text);
  return new Uint8Array(await S.decrypt({ name: 'AES-GCM', iv: u.subarray(0, 12), additionalData: enc.encode(name) }, await aes(key), u.subarray(12)));
}
export const seal = async (key, name, value) => sealBytes(key, name, await pipe(enc.encode(JSON.stringify(value)), new CompressionStream('gzip')));
export const open = async (key, name, text) => JSON.parse(dec.decode(await pipe(await openBytes(key, name, text), new DecompressionStream('gzip'))));

/** The name a masthead photo is stored under. */
export const photoName = url => 'photo-' + url.split('/').pop().toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 50);
