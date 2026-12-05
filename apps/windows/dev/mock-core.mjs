// Atrapa rdzenia w kształcie prawdziwego API (/api/…, WS /ws z wyzwaniem) — BEZ weryfikacji podpisów. Tylko do prób lokalnych.
// Uruchomienie: node dev/mock-core.mjs [port]   (domyślnie 18491). Wymaga Node ≥ 22 (WebSocket serwerowy przez moduł `ws` niepotrzebny: własna ramka).
import http from 'node:http';
import crypto from 'node:crypto';

const PORT = Number(process.argv[2] ?? 18491);
const GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
const now = () => new Date().toISOString();
const koperta = (type, payload, status = 'ok', extra = {}) => ({ type, id: crypto.randomUUID(), sessionId: 'system', payload, status, timestamp: now(), ...extra });
const rozmowy = [{ conversationId: 'r-1', title: 'Koszty agentów', createdAt: now(), updatedAt: now() }];
const wiadomosci = { 'r-1': [
  { messageId: 'm1', seq: 1, role: 'user', text: 'Pokaż koszty agentów z dzisiaj', status: 'complete', createdAt: now() },
  { messageId: 'm2', seq: 2, role: 'assistant', text: 'Dzisiaj uruchomiono 4 agentów. Łączny koszt: 12,40 zł z budżetu 40 zł.', status: 'complete', createdAt: now() },
] };
const gniazda = new Set();
let seq = 0;

function json(res, kod, obj) {
  const t = JSON.stringify(obj);
  res.writeHead(kod, { 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': Buffer.byteLength(t) });
  res.end(t);
}
const czytaj = (req) => new Promise((ok) => { let b = ''; req.on('data', (c) => (b += c)); req.on('end', () => ok(b ? JSON.parse(b) : {})); });

function ramka(tekst) {
  const d = Buffer.from(tekst);
  const h = d.length < 126 ? Buffer.from([0x81, d.length]) : Buffer.from([0x81, 126, d.length >> 8, d.length & 255]);
  return Buffer.concat([h, d]);
}
function rozsylaj(typ, payload) { const k = koperta(typ, payload, 'ok', { seq: ++seq }); for (const s of gniazda) s.write(ramka(JSON.stringify(k))); }

async function odpowiedz(rozmowa, tekst) {
  const fragmenty = ['Dzień ', 'dobry, ', 'oto ', 'odpowiedź ', 'na: ', tekst.slice(0, 40)];
  for (const [i, f] of fragmenty.entries()) { await new Promise((r) => setTimeout(r, 250)); rozsylaj('chat.chunk', { conversationId: rozmowa, index: i, text: f }); }
  rozsylaj('chat.end', { conversationId: rozmowa, reason: 'complete', chunks: fragmenty.length });
  // odpowiedź także w historii (pomocnik bez WS odczytuje ją z GET …/messages)
  (wiadomosci[rozmowa] ??= []).push({ messageId: crypto.randomUUID(), seq: 10, role: 'assistant', text: fragmenty.join(''), status: 'complete', createdAt: now() });
}

const surowe = (req) => new Promise((ok) => { const k = []; req.on('data', (c) => k.push(c)); req.on('end', () => ok(Buffer.concat(k))); });

/** WAV PCM 16-bit mono: krótki ton (atrapa syntezy mowy; prawdziwy rdzeń zwraca Ogg/Opus). */
function wav(sekundy = 1.2, czestotliwosc = 24_000) {
  const n = Math.round(sekundy * czestotliwosc);
  const d = Buffer.alloc(44 + n * 2);
  d.write('RIFF', 0); d.writeUInt32LE(36 + n * 2, 4); d.write('WAVEfmt ', 8); d.writeUInt32LE(16, 16); d.writeUInt16LE(1, 20); d.writeUInt16LE(1, 22);
  d.writeUInt32LE(czestotliwosc, 24); d.writeUInt32LE(czestotliwosc * 2, 28); d.writeUInt16LE(2, 32); d.writeUInt16LE(16, 34); d.write('data', 36); d.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) d.writeInt16LE(Math.round(6000 * Math.sin((2 * Math.PI * 330 * i) / czestotliwosc)), 44 + i * 2);
  return d;
}
/** Dziennik żądań głosu (sprawdzany w próbie na maszynie Windows): GET /__glos. */
const zadaniaGlosu = [];

const serwer = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  const p = url.pathname;
  if (p === '/api/health') return json(res, 200, { status: 'ok', version: '0.2.0', sha: 'mock' });
  if (p === '/__glos') return json(res, 200, { items: zadaniaGlosu });
  if (p === '/api/voice/recognize' && req.method === 'POST') {
    const audio = await surowe(req);
    zadaniaGlosu.push({ trasa: 'voice.stt', kodek: url.searchParams.get('codec'), czestotliwosc: url.searchParams.get('frequency'), typ: req.headers['content-type'], bajty: audio.length, podpis: Boolean(req.headers['x-too-signature']), poczatek: audio.subarray(0, 4).toString('hex') });
    if (audio.length === 0) return json(res, 400, { code: 'E_BAD_REQUEST', message: 'Puste nagranie.', status: 'error' });
    return json(res, 200, { text: 'Jaka jest pogoda w Warszawie?', language: 'pl-PL', segments: 1, confidence: 0.92 });
  }
  if (p === '/api/voice/synthesize' && req.method === 'POST') {
    const c = await czytaj(req);
    zadaniaGlosu.push({ trasa: 'voice.tts', znaki: String(c.text ?? '').length, tekst: String(c.text ?? '').slice(0, 80) });
    const d = wav();
    return json(res, 200, { audio: d.toString('base64'), mimeType: 'audio/wav', bytes: d.length });
  }
  if (p === '/api/devices/registration' && req.method === 'POST') {
    const c = await czytaj(req);
    if (c.pairingCode === 'ZLYKOD0000' || !c.pairingCode) return json(res, 403, { code: 'E_PAIRING_CODE_INVALID', message: 'Kod rejestracji jest nieprawidłowy lub został już użyty.', status: 'error' });
    return json(res, 201, { deviceId: crypto.randomUUID(), level: 'full', contractVersion: '0.2.0' });
  }
  if (p === '/api/conversations' && req.method === 'GET') return json(res, 200, { items: rozmowy });
  if (p === '/api/conversations' && req.method === 'POST') {
    const c = await czytaj(req);
    const r = { conversationId: `r-${rozmowy.length + 1}`, title: c.title ?? 'Rozmowa', createdAt: now(), updatedAt: now() };
    rozmowy.unshift(r); wiadomosci[r.conversationId] = [];
    return json(res, 201, r);
  }
  let m = /^\/api\/conversations\/([^/]+)\/messages$/.exec(p);
  if (m && req.method === 'GET') return json(res, 200, { conversationId: m[1], items: wiadomosci[m[1]] ?? [], hasMore: false });
  if (m && req.method === 'POST') {
    const c = await czytaj(req);
    (wiadomosci[m[1]] ??= []).push({ messageId: crypto.randomUUID(), seq: 9, role: 'user', text: c.text, status: 'complete', createdAt: now() });
    json(res, 202, { conversationId: m[1], messageId: crypto.randomUUID(), duplicate: false });
    return void odpowiedz(m[1], c.text);
  }
  if (p === '/api/decisions') return json(res, 200, { items: [{ id: 'k-1', kind: 'plan', title: 'Wybór bazy dla modułu pamięci', summary: 'PostgreSQL z pgvector albo osobny magazyn wektorów.', state: 'pending', irreversible: false, firstSeenAt: now() }] });
  if (p === '/api/autonomy' && req.method === 'GET') return json(res, 200, { defaultLevel: 1, items: [{ category: 'poczta', level: 1, lockedMaxLevel: 2, description: 'Odpowiedzi na wiadomości' }] });
  if (p.startsWith('/api/autonomy/')) return json(res, 200, { category: decodeURIComponent(p.split('/').pop()), level: (await czytaj(req)).level, lockedMaxLevel: 2, description: '' });
  json(res, 404, { code: 'E_NOT_FOUND', message: 'Nie znaleziono żądanego zasobu.', status: 'error' });
});

serwer.on('upgrade', (req, socket) => {
  if (req.url !== '/ws') return socket.destroy();
  const akc = crypto.createHash('sha1').update(req.headers['sec-websocket-key'] + GUID).digest('base64');
  socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${akc}\r\n\r\n`);
  socket.write(ramka(JSON.stringify(koperta('auth.challenge', { nonce: crypto.randomBytes(18).toString('base64url'), expiresInSeconds: 30 }))));
  let uwierzytelniony = false;
  socket.on('data', (buf) => {
    if ((buf[0] & 0x0f) === 8) return socket.end();
    if (!uwierzytelniony) {
      uwierzytelniony = true; gniazda.add(socket);
      socket.write(ramka(JSON.stringify(koperta('stream.ready', { deviceId: 'mock', contractVersion: '0.2.0', lastSeq: seq, resumed: false }))));
    }
  });
  socket.on('close', () => gniazda.delete(socket));
  socket.on('error', () => gniazda.delete(socket));
});
setInterval(() => { for (const s of gniazda) s.write(ramka(JSON.stringify(koperta('system.heartbeat', { time: now() })))); }, 10_000);
serwer.listen(PORT, '0.0.0.0', () => console.log(`mock-core (kształt prawdziwego API, bez podpisów) na :${PORT}`));
