// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           apps/windows/dev/mock-core.mjs
// Responsibility:   Implements mock-core.
// Dependencies:     none
// Author:           Danaco Official
// Version:          1.0.0, 2026-12-05
// License:          see the LICENSE file or https://www.danaco-group.pl
// Atrapa rdzenia w kształcie prawdziwego API (/api/…, WS /ws z wyzwaniem) — BEZ weryfikacji podpisów. Tylko do prób lokalnych.
// Uruchomienie: node dev/mock-core.mjs [port]   (domyślnie 18491). Wymaga Node ≥ 22 (WebSocket serwerowy przez moduł `ws` niepotrzebny: własna ramka).
import http from 'node:http';
import crypto from 'node:crypto';
import { CHALLENGE_TTL_S } from './config.mjs';

const PORT = Number(process.argv[2] ?? 18491);
const GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
const now = () => new Date().toISOString();
const envelope = (type, payload, status = 'ok', extra = {}) => ({ type, id: crypto.randomUUID(), sessionId: 'system', payload, status, timestamp: now(), ...extra });
const conversations = [{ conversationId: 'r-1', title: 'Koszty agentów', createdAt: now(), updatedAt: now() }];
const messages = { 'r-1': [
  { messageId: 'm1', seq: 1, role: 'user', text: 'Pokaż koszty agentów z dzisiaj', status: 'complete', createdAt: now() },
  { messageId: 'm2', seq: 2, role: 'assistant', text: 'Dzisiaj uruchomiono 4 agentów. Łączny koszt: 12,40 zł z budżetu 40 zł.', status: 'complete', createdAt: now() },
] };
const sockets = new Set();
let seq = 0;

function json(res, code, obj) {
  const t = JSON.stringify(obj);
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': Buffer.byteLength(t) });
  res.end(t);
}
const read = (req) => new Promise((ok) => { let b = ''; req.on('data', (c) => (b += c)); req.on('end', () => ok(b ? JSON.parse(b) : {})); });

function frame(text) {
  const d = Buffer.from(text);
  const h = d.length < 126 ? Buffer.from([0x81, d.length]) : Buffer.from([0x81, 126, d.length >> 8, d.length & 255]);
  return Buffer.concat([h, d]);
}
function broadcast(kind, payload) { const k = envelope(kind, payload, 'ok', { seq: ++seq }); for (const s of sockets) s.write(frame(JSON.stringify(k))); }

async function answer(conversation, text) {
  const fragments = ['Dzień ', 'dobry, ', 'oto ', 'odpowiedź ', 'na: ', text.slice(0, 40)];
  for (const [i, f] of fragments.entries()) { await new Promise((r) => setTimeout(r, 250)); broadcast('chat.chunk', { conversationId: conversation, index: i, text: f }); }
  broadcast('chat.end', { conversationId: conversation, reason: 'complete', chunks: fragments.length });
  // odpowiedź także w historii (pomocnik bez WS odczytuje ją z GET …/messages)
  (messages[conversation] ??= []).push({ messageId: crypto.randomUUID(), seq: 10, role: 'assistant', text: fragments.join(''), status: 'complete', createdAt: now() });
}

const raw = (req) => new Promise((ok) => { const k = []; req.on('data', (c) => k.push(c)); req.on('end', () => ok(Buffer.concat(k))); });

/** WAV PCM 16-bit mono: krótki ton (atrapa syntezy mowy; prawdziwy rdzeń zwraca Ogg/Opus). */
function wav(seconds = 1.2, frequency = 24_000) {
  const n = Math.round(seconds * frequency);
  const d = Buffer.alloc(44 + n * 2);
  d.write('RIFF', 0); d.writeUInt32LE(36 + n * 2, 4); d.write('WAVEfmt ', 8); d.writeUInt32LE(16, 16); d.writeUInt16LE(1, 20); d.writeUInt16LE(1, 22);
  d.writeUInt32LE(frequency, 24); d.writeUInt32LE(frequency * 2, 28); d.writeUInt16LE(2, 32); d.writeUInt16LE(16, 34); d.write('data', 36); d.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) d.writeInt16LE(Math.round(6000 * Math.sin((2 * Math.PI * 330 * i) / frequency)), 44 + i * 2);
  return d;
}
/** Dziennik żądań głosu (sprawdzany w próbie na maszynie Windows): GET /__voice. */
const voiceRequests = [];

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://' + (req.headers.host ?? 'mock'));
  const p = url.pathname;
  if (p === '/api/health') return json(res, 200, { status: 'ok', version: '0.2.0', sha: 'mock' });
  if (p === '/__voice') return json(res, 200, { items: voiceRequests });
  if (p === '/api/voice/recognize' && req.method === 'POST') {
    const audio = await raw(req);
    voiceRequests.push({ route: 'voice.stt', codec: url.searchParams.get('codec'), frequency: url.searchParams.get('frequency'), kind: req.headers['content-type'], bytes: audio.length, signature: Boolean(req.headers['x-too-signature']), start: audio.subarray(0, 4).toString('hex') });
    if (audio.length === 0) return json(res, 400, { code: 'E_BAD_REQUEST', message: 'Puste nagranie.', status: 'error' });
    return json(res, 200, { text: 'Jaka jest pogoda w Warszawie?', language: 'pl-PL', segments: 1, confidence: 0.92 });
  }
  if (p === '/api/voice/synthesize' && req.method === 'POST') {
    const c = await read(req);
    voiceRequests.push({ route: 'voice.tts', chars: String(c.text ?? '').length, text: String(c.text ?? '').slice(0, 80) });
    const d = wav();
    return json(res, 200, { audio: d.toString('base64'), mimeType: 'audio/wav', bytes: d.length });
  }
  if (p === '/api/devices/registration' && req.method === 'POST') {
    const c = await read(req);
    if (c.pairingCode === 'ZLYKOD0000' || !c.pairingCode) return json(res, 403, { code: 'E_PAIRING_CODE_INVALID', message: 'Kod rejestracji jest nieprawidłowy lub został już użyty.', status: 'error' });
    return json(res, 201, { deviceId: crypto.randomUUID(), level: 'full', contractVersion: '0.2.0' });
  }
  if (p === '/api/conversations' && req.method === 'GET') return json(res, 200, { items: conversations });
  if (p === '/api/conversations' && req.method === 'POST') {
    const c = await read(req);
    const r = { conversationId: `r-${conversations.length + 1}`, title: c.title ?? 'Rozmowa', createdAt: now(), updatedAt: now() };
    conversations.unshift(r); messages[r.conversationId] = [];
    return json(res, 201, r);
  }
  let m = /^\/api\/conversations\/([^/]+)\/messages$/.exec(p);
  if (m && req.method === 'GET') return json(res, 200, { conversationId: m[1], items: messages[m[1]] ?? [], hasMore: false });
  if (m && req.method === 'POST') {
    const c = await read(req);
    (messages[m[1]] ??= []).push({ messageId: crypto.randomUUID(), seq: 9, role: 'user', text: c.text, status: 'complete', createdAt: now() });
    json(res, 202, { conversationId: m[1], messageId: crypto.randomUUID(), duplicate: false });
    return void answer(m[1], c.text);
  }
  if (p === '/api/decisions') return json(res, 200, { items: [{ id: 'k-1', kind: 'plan', title: 'Wybór bazy dla modułu pamięci', summary: 'PostgreSQL z pgvector albo osobny magazyn wektorów.', state: 'pending', irreversible: false, firstSeenAt: now() }] });
  if (p === '/api/autonomy' && req.method === 'GET') return json(res, 200, { defaultLevel: 1, items: [{ category: 'mail', level: 1, lockedMaxLevel: 2, description: 'Odpowiedzi na wiadomości' }] });
  if (p.startsWith('/api/autonomy/')) return json(res, 200, { category: decodeURIComponent(p.split('/').pop()), level: (await read(req)).level, lockedMaxLevel: 2, description: '' });
  json(res, 404, { code: 'E_NOT_FOUND', message: 'Nie znaleziono żądanego zasobu.', status: 'error' });
});

server.on('upgrade', (req, socket) => {
  if (req.url !== '/ws') return socket.destroy();
  const accept = crypto.createHash('sha1').update(req.headers['sec-websocket-key'] + GUID).digest('base64');
  socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`);
  socket.write(frame(JSON.stringify(envelope('auth.challenge', { nonce: crypto.randomBytes(18).toString('base64url'), expiresInSeconds: CHALLENGE_TTL_S }))));
  let authenticated = false;
  socket.on('data', (buf) => {
    if ((buf[0] & 0x0f) === 8) return socket.end();
    if (!authenticated) {
      authenticated = true; sockets.add(socket);
      socket.write(frame(JSON.stringify(envelope('stream.ready', { deviceId: 'mock', contractVersion: '0.2.0', lastSeq: seq, resumed: false }))));
    }
  });
  socket.on('close', () => sockets.delete(socket));
  socket.on('error', () => sockets.delete(socket));
});
setInterval(() => { for (const s of sockets) s.write(frame(JSON.stringify(envelope('system.heartbeat', { time: now() })))); }, 10_000);
server.listen(PORT, '0.0.0.0', () => console.log(`mock-core (kształt prawdziwego API, bez podpisów) na :${PORT}`));

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
