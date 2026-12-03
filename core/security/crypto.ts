import { PBKDF2_ITERATIONS, PIN_ITERATIONS } from '@core/config/app.config';
import { pbkdf2 } from '@noble/hashes/pbkdf2.js';
import { sha256 } from '@noble/hashes/sha2.js';

export interface SecretHash {
  hash: string;
  salt: string;
  iterations: number;
}

const encoder = new TextEncoder();

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

function base64ToBytes(value: string): Uint8Array<ArrayBuffer> {
  const binary = atob(value);
  const buffer = new ArrayBuffer(binary.length);
  const bytes = new Uint8Array(buffer);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return bytes;
}

function randomBytes(length: number): Uint8Array {
  const bytes = new Uint8Array(length);
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < length; i += 1) bytes[i] = Math.floor(Math.random() * 256);
  }
  return bytes;
}

async function derive(
  secret: string,
  saltBase64: string,
  iterations: number,
): Promise<string> {
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const key = await crypto.subtle.importKey(
      'raw',
      encoder.encode(secret),
      'PBKDF2',
      false,
      ['deriveBits'],
    );
    const bits = await crypto.subtle.deriveBits(
      {
        name: 'PBKDF2',
        salt: base64ToBytes(saltBase64),
        iterations,
        hash: 'SHA-256',
      },
      key,
      256,
    );
    return bytesToBase64(new Uint8Array(bits));
  }
  const bits = pbkdf2(sha256, encoder.encode(secret), base64ToBytes(saltBase64), {
    c: iterations,
    dkLen: 32,
  });
  return bytesToBase64(bits);
}

export async function hashSecret(
  secret: string,
  iterations = PBKDF2_ITERATIONS,
): Promise<SecretHash> {
  const salt = bytesToBase64(randomBytes(16));
  const hash = await derive(secret, salt, iterations);
  return { hash, salt, iterations };
}

export async function hashPin(pin: string): Promise<SecretHash> {
  return hashSecret(pin, PIN_ITERATIONS);
}

export function timingSafeEqual(left: string, right: string): boolean {
  if (left.length !== right.length) return false;
  let mismatch = 0;
  for (let index = 0; index < left.length; index += 1) {
    mismatch |= left.charCodeAt(index) ^ right.charCodeAt(index);
  }
  return mismatch === 0;
}

export async function verifySecret(
  secret: string,
  stored: SecretHash,
): Promise<boolean> {
  const candidate = await derive(secret, stored.salt, stored.iterations);
  return timingSafeEqual(candidate, stored.hash);
}

export async function sha256Hex(value: string): Promise<string> {
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const digest = await crypto.subtle.digest('SHA-256', encoder.encode(value));
    return Array.from(new Uint8Array(digest), (byte) =>
      byte.toString(16).padStart(2, '0'),
    ).join('');
  }
  const digest = sha256(encoder.encode(value));
  return Array.from(digest, (byte) => byte.toString(16).padStart(2, '0')).join('');
}
