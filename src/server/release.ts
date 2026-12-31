import { createPrivateKey, createPublicKey, sign, verify, type KeyObject } from 'node:crypto';
import { z } from 'zod';

/** What a release contains. This text is signed, so everything the app trusts about an update is in it. */
const manifestSchema = z.strictObject({
  version: z.string().regex(/^\d{1,5}\.\d{1,5}\.\d{1,5}$/),
  file: z.string().regex(/^[\w-][\w.-]*\.zip$/),
  size: z.number().int().positive().max(1_000_000_000),
  sha256: z.string().regex(/^[0-9a-f]{64}$/),
  notes: z.string().max(50_000),
});
export type Release = z.infer<typeof manifestSchema>;

export function signRelease(release: Release, privateKey: KeyObject): { manifest: string; signature: string } {
  const manifest = `${JSON.stringify(manifestSchema.parse(release), null, 2)}\n`;
  return { manifest, signature: `${sign(null, Buffer.from(manifest), privateKey).toString('base64')}\n` };
}

/** Throws unless the holder of the signing key signed exactly this text. */
export function readRelease(manifest: string, signature: string, publicKeyPem: string): Release {
  const key = createPublicKey(publicKeyPem);
  if (key.asymmetricKeyType !== 'ed25519' || !verify(null, Buffer.from(manifest), key, Buffer.from(signature.trim(), 'base64'))) {
    throw new Error('The update is not signed by the Longshelf developer, so it was not used.');
  }
  return manifestSchema.parse(JSON.parse(manifest));
}

export const publicKeyOf = (privateKey: KeyObject | string) => createPublicKey(typeof privateKey === 'string' ? createPrivateKey(privateKey) : privateKey).export({ type: 'spki', format: 'pem' }) as string;

export function isNewer(a: string, b: string): boolean {
  const [x, y] = [a, b].map((v) => v.split('.').map(Number));
  for (let i = 0; i < 3; i++) if (x![i] !== y![i]) return (x![i] ?? 0) > (y![i] ?? 0);
  return false;
}
