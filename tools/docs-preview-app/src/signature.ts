export async function verify(raw: string, signature: string | null, secret: string, kind: 'github' | 'vercel'): Promise<boolean> {
  if (!secret || !signature) return false;
  const hex = kind === 'github' ? signature.replace(/^sha256=/, '') : signature;
  if (kind === 'github' && !signature.startsWith('sha256=')) return false;
  if (!new RegExp(`^[a-f0-9]{${kind === 'github' ? 64 : 40}}$`).test(hex)) return false;
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret),
    { name: 'HMAC', hash: kind === 'github' ? 'SHA-256' : 'SHA-1' }, false, ['verify']);
  return crypto.subtle.verify('HMAC', key, Uint8Array.from(hex.match(/../g)!, h => parseInt(h, 16)), new TextEncoder().encode(raw));
}
