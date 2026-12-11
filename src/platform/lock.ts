import { BiometricAuth } from '@aparajita/capacitor-biometric-auth';
import { isNative } from './runtime';

const ITERATIONS = 210_000;

const b64 = (buf: ArrayBuffer | Uint8Array): string => btoa(String.fromCharCode(...new Uint8Array(buf)));
const unb64 = (s: string): Uint8Array<ArrayBuffer> => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

async function derive(pin: string, salt: Uint8Array<ArrayBuffer>): Promise<string> {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(pin), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: ITERATIONS }, key, 256);
  return b64(bits);
}

/** Salted PBKDF2 hash of the PIN. Only the salt and hash are stored, never the PIN. */
export async function hashPin(pin: string): Promise<{ salt: string; hash: string }> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  return { salt: b64(salt), hash: await derive(pin, salt) };
}

export async function verifyPin(pin: string, salt: string, hash: string): Promise<boolean> {
  const h = await derive(pin, unb64(salt));
  if (h.length !== hash.length) return false;
  let diff = 0;
  for (let i = 0; i < h.length; i++) diff |= h.charCodeAt(i) ^ hash.charCodeAt(i);
  return diff === 0;
}

export const PIN_PATTERN = /^\d{4,8}$/;

export async function deviceAuthAvailable(): Promise<boolean> {
  if (!isNative()) return false;
  try {
    const r = await BiometricAuth.checkBiometry();
    return r.isAvailable || r.deviceIsSecure;
  } catch {
    return false;
  }
}

/** Android biometric / device PIN / pattern prompt. */
export async function authenticateDevice(): Promise<boolean> {
  try {
    await BiometricAuth.authenticate({
      reason: 'Unlock Paisa Pilot',
      androidTitle: 'Unlock Paisa Pilot',
      allowDeviceCredential: true,
    });
    return true;
  } catch {
    return false;
  }
}
