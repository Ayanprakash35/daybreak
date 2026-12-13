// Opens Daybreak with a fingerprint or face. The passkey's "PRF" feature gives a secret that only
// comes out after Touch ID or Face ID; that secret locks a copy of your keys. The locked copy sits
// online, useless to anyone without the passkey, so nothing has to be remembered on the device.
import { b64, seal, open } from './crypt.js';

const enc = new TextEncoder(), LABEL = enc.encode('daybreak unlock v1');
const url64 = buf => b64(buf).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const random = n => crypto.getRandomValues(new Uint8Array(n));
export const supported = () => !!(window.PublicKeyCredential && navigator.credentials?.get);
/** Does this device have a fingerprint or face reader set up? */
export const ready = async () => supported() && await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable().catch(() => false);

const prf = { eval: { first: LABEL } };
async function wrapKey(secret) {
  const k = await crypto.subtle.importKey('raw', secret, 'HKDF', false, ['deriveBits']);
  return b64(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(), info: enc.encode('daybreak passkey wrap') }, k, 256));
}
const friendly = e => new Error(e.name === 'NotAllowedError' ? 'That didn’t go through. Try again.' : e.message);
const UNSUPPORTED = 'This device can’t lock Daybreak with a passkey. It needs iOS or iPadOS 18 or newer, with passkeys saved in iCloud Keychain.';

/** Show the fingerprint prompt. Returns the passkey's id and its secret. */
async function touch(id) {
  let c;
  try { c = await navigator.credentials.get({ publicKey: { challenge: random(32), userVerification: 'required', allowCredentials: id ? [{ type: 'public-key', id }] : [], extensions: { prf } } }); } catch (e) { throw friendly(e); }
  const secret = c.getClientExtensionResults().prf?.results?.first;
  if (!secret) throw new Error(UNSUPPORTED);
  return { id: url64(c.rawId), secret };
}

let made = null; // created, but some devices want a second tap before giving out its secret
export async function create(keys, save) {
  let secret;
  if (!made) {
    let c;
    try {
      c = await navigator.credentials.create({ publicKey: { challenge: random(32), rp: { name: 'Daybreak' }, user: { id: random(16), name: 'Daybreak', displayName: 'Daybreak' },
        pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }], authenticatorSelection: { authenticatorAttachment: 'platform', residentKey: 'required', requireResidentKey: true, userVerification: 'required' }, extensions: { prf } } });
    } catch (e) { throw friendly(e); }
    const r = c.getClientExtensionResults().prf;
    if (r && r.enabled === false) throw new Error(UNSUPPORTED);
    made = c.rawId; secret = r?.results?.first;
  }
  if (!secret) {
    try { secret = (await touch(made)).secret; } catch (e) { if (e.message === UNSUPPORTED) { made = null; throw e; } throw new Error('Nearly there. Tap once more to confirm.'); }
  }
  const id = url64(made), rec = { id, data: await seal(await wrapKey(secret), 'passkey', keys) };
  await save(rec); made = null;
  return rec;
}

/** Unlock: `find` looks up the locked copy for whichever passkey was used. */
export async function unlock(find) {
  const { id, secret } = await touch();
  const data = await find(id);
  try { return { id, keys: await open(await wrapKey(secret), 'passkey', data) }; } catch { throw new Error('That passkey doesn’t open this. Use your passphrase.'); }
}
