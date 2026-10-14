import { fromBase64, utf8 } from '../../src/lib/bytes.ts';

export async function verifyEd25519(publicKeyB64: string, message: string, signatureB64: string): Promise<boolean> {
  const key = await crypto.subtle.importKey('raw', fromBase64(publicKeyB64), { name: 'Ed25519' }, false, ['verify']);
  return crypto.subtle.verify('Ed25519', key, fromBase64(signatureB64), utf8(message));
}

/** Atrapa WebSocket sterowana z testu. */
export class FakeWebSocket {
  static instances: FakeWebSocket[] = [];
  url: string;
  sent: string[] = [];
  onopen: (() => void) | null = null;
  onmessage: ((e: { data: string }) => void) | null = null;
  onclose: ((e: { code: number }) => void) | null = null;
  onerror: (() => void) | null = null;
  closedWith: number | undefined;

  constructor(url: string) {
    this.url = url;
    FakeWebSocket.instances.push(this);
    queueMicrotask(() => this.onopen?.());
  }
  send(data: string): void { this.sent.push(data); }
  close(code = 1000): void { this.closedWith = code; }
  serverSend(obj: unknown): void { this.onmessage?.({ data: JSON.stringify(obj) }); }
  serverClose(code: number): void { this.onclose?.({ code }); }
}

export const tick = (ms = 5) => new Promise((r) => setTimeout(r, ms));
