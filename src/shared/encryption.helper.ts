import * as crypto from 'node:crypto';

const ALGORITHM = 'aes-256-gcm';
const IV_LENGTH = 16;
const SALT_LENGTH = 64;
const KEY_LENGTH = 32;

/** Derives a 256-bit key from the configured passphrase with a per-value salt. */
const deriveKey = (passphrase: string, salt: Buffer): Buffer =>
  crypto.pbkdf2Sync(passphrase, salt, 100_000, KEY_LENGTH, 'sha512');

/** AES-256-GCM. Output: salt:iv:authTag:data (base64 parts). */
export function encryptSecret(text: string, passphrase: string): string {
  if (!text) throw new Error('Text to encrypt cannot be empty');
  const salt = crypto.randomBytes(SALT_LENGTH);
  const iv = crypto.randomBytes(IV_LENGTH);
  const cipher = crypto.createCipheriv(
    ALGORITHM,
    deriveKey(passphrase, salt),
    iv,
  );
  const data = Buffer.concat([cipher.update(text, 'utf8'), cipher.final()]);
  return [salt, iv, cipher.getAuthTag(), data]
    .map((part) => part.toString('base64'))
    .join(':');
}

export function decryptSecret(encrypted: string, passphrase: string): string {
  const parts = encrypted.split(':');
  if (parts.length !== 4) throw new Error('Invalid encrypted text format');
  const [salt, iv, tag, data] = parts.map((part) =>
    Buffer.from(part, 'base64'),
  );
  const decipher = crypto.createDecipheriv(
    ALGORITHM,
    deriveKey(passphrase, salt),
    iv,
  );
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(data), decipher.final()]).toString(
    'utf8',
  );
}
