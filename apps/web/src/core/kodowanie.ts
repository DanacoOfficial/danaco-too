// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
// Kodowanie i skróty pomocnicze (WebCrypto, bez zależności).

export function doBase64(dane: ArrayBuffer | Uint8Array): string {
  const bajty = dane instanceof Uint8Array ? dane : new Uint8Array(dane);
  let tekst = '';
  for (const b of bajty) tekst += String.fromCharCode(b);
  return btoa(tekst);
}

export function zBase64(tekst: string): Uint8Array {
  const surowy = atob(tekst);
  const wynik = new Uint8Array(surowy.length);
  for (let i = 0; i < surowy.length; i++) wynik[i] = surowy.charCodeAt(i);
  return wynik;
}

export function naHex(dane: ArrayBuffer | Uint8Array): string {
  const bajty = dane instanceof Uint8Array ? dane : new Uint8Array(dane);
  return Array.from(bajty, (b) => b.toString(16).padStart(2, '0')).join('');
}

export async function sha256Hex(dane: string | Uint8Array): Promise<string> {
  const bajty = typeof dane === 'string' ? new TextEncoder().encode(dane) : dane;
  return naHex(await crypto.subtle.digest('SHA-256', bajty as BufferSource));
}

/** Jednorazowa wartość 32 znaków [A-Za-z0-9_-] (wzorzec nonce rdzenia: 16–64 znaków). */
export function losowyNonce(): string {
  const bajty = crypto.getRandomValues(new Uint8Array(24));
  return doBase64(bajty).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function losowyId(): string {
  return crypto.randomUUID();
}
