import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * AES-256-GCM for stored logins. The connection id is bound as additional data, so a
 * ciphertext copied to another row does not decrypt.
 */
export class Vault {
  #key: Buffer;
  constructor(hex: string) {
    if (!/^[0-9a-f]{64}$/i.test(hex)) throw new Error('LONGSHELF_SECRET must be 64 hex characters.');
    this.#key = Buffer.from(hex, 'hex');
  }

  static load(dataDir: string, secret?: string): Vault {
    if (secret) return new Vault(secret);
    const file = join(dataDir, 'secret.key');
    if (!existsSync(file)) {
      mkdirSync(dataDir, { recursive: true });
      writeFileSync(file, randomBytes(32).toString('hex'), { mode: 0o600, flag: 'wx' });
    }
    return new Vault(readFileSync(file, 'utf8').trim());
  }

  seal(value: unknown, context: string): string {
    const iv = randomBytes(12);
    const c = createCipheriv('aes-256-gcm', this.#key, iv).setAAD(Buffer.from(context));
    const body = Buffer.concat([c.update(JSON.stringify(value), 'utf8'), c.final()]);
    return `v1.${Buffer.concat([iv, c.getAuthTag(), body]).toString('base64')}`;
  }

  open<T>(sealed: string, context: string): T {
    const raw = Buffer.from(sealed.slice(3), 'base64');
    const d = createDecipheriv('aes-256-gcm', this.#key, raw.subarray(0, 12)).setAAD(Buffer.from(context)).setAuthTag(raw.subarray(12, 28));
    return JSON.parse(Buffer.concat([d.update(raw.subarray(28)), d.final()]).toString('utf8'));
  }
}
