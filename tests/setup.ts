import 'fake-indexeddb/auto';
import { webcrypto } from 'node:crypto';

if (!globalThis.crypto) {
  Object.defineProperty(globalThis, 'crypto', {
    value: webcrypto,
    configurable: true,
  });
}

if (typeof globalThis.btoa === 'undefined') {
  Object.defineProperty(globalThis, 'btoa', {
    value: (value: string) => Buffer.from(value, 'binary').toString('base64'),
    configurable: true,
  });
  Object.defineProperty(globalThis, 'atob', {
    value: (value: string) => Buffer.from(value, 'base64').toString('binary'),
    configurable: true,
  });
}
