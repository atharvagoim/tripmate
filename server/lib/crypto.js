// Encryption at rest for private data (DMs, emails, booking details).
//
// AES-256-GCM with a random 12-byte IV per value, so the same text encrypts differently every time,
// and the auth tag means tampered data is rejected. Stored as "enc1:<base64 iv|tag|ciphertext>".
// The key is DATA_KEY in .env (32 random bytes, base64). Lose it and encrypted data can't be read,
// so back it up somewhere safe. It never leaves the server.
//
// Emails also need to be looked up (login, invites). Encrypted values can't be searched, so we store
// a "blind index" next to them: an HMAC of the normalised email under a separate derived key.
import crypto from 'crypto';

const PREFIX = 'enc1:';
let keys = null;

function getKeys() {
  if (keys) return keys;
  const raw = process.env.DATA_KEY ? Buffer.from(process.env.DATA_KEY, 'base64') : null;
  if (!raw || raw.length !== 32) {
    throw new Error('DATA_KEY is missing or not 32 bytes (base64). Add one to .env: node -e "console.log(require(\'crypto\').randomBytes(32).toString(\'base64\'))"');
  }
  // Separate sub-keys so the encryption key is never used directly for lookups
  const derive = (info) => Buffer.from(crypto.hkdfSync('sha256', raw, Buffer.alloc(0), Buffer.from(info), 32));
  keys = { enc: derive('tripmate:encrypt:v1'), index: derive('tripmate:index:v1') };
  return keys;
}

export const checkDataKey = () => getKeys();
export const isEncrypted = (v) => typeof v === 'string' && v.startsWith(PREFIX);

export function encrypt(plain) {
  if (plain === null || plain === undefined || plain === '' || isEncrypted(plain)) return plain;
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', getKeys().enc, iv);
  const ct = Buffer.concat([cipher.update(String(plain), 'utf8'), cipher.final()]);
  return PREFIX + Buffer.concat([iv, cipher.getAuthTag(), ct]).toString('base64');
}

// Plain (older, not yet migrated) values pass straight through, so reads never break
export function decrypt(value) {
  if (!isEncrypted(value)) return value;
  try {
    const buf = Buffer.from(value.slice(PREFIX.length), 'base64');
    const decipher = crypto.createDecipheriv('aes-256-gcm', getKeys().enc, buf.subarray(0, 12));
    decipher.setAuthTag(buf.subarray(12, 28));
    return Buffer.concat([decipher.update(buf.subarray(28)), decipher.final()]).toString('utf8');
  } catch {
    console.warn('Could not decrypt a value (wrong DATA_KEY or damaged data)');
    return '';
  }
}

export const normEmail = (e) => String(e || '').trim().toLowerCase();
// Same email -> same index, so it can be looked up; the index reveals nothing without the key
export const emailIndex = (e) => crypto.createHmac('sha256', getKeys().index).update(normEmail(e)).digest('hex');
