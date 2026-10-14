// Serwer testowy klienta webowego: statyczny dist/ + atrapa tras rdzenia (/api/…) z prawdziwą weryfikacją podpisów Ed25519
// (ADR-12). Punkt zdrowia /api/zdrowie jest przekazywany do atrapy rdzenia tests/integration/mocks/mock_core.py.
// Użycie: node serwer-atrapy.mjs --dist ../../dist --port 4599 [--mock-core 18491]
import { createPublicKey, verify, createHash } from 'node:crypto';
import { spawn } from 'node:child_process';
import { createReadStream, existsSync, statSync } from 'node:fs';
import http from 'node:http';
import { dirname, extname, join, normalize, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const TU = dirname(fileURLToPath(import.meta.url));
const argumenty = Object.fromEntries(process.argv.slice(2).reduce((a, v, i, t) => (v.startsWith('--') ? [...a, [v.slice(2), t[i + 1]]] : a), []));
const DIST = resolve(TU, argumenty['dist'] ?? '../../dist');
const PORT = Number(argumenty['port'] ?? 4599);
const PORT_MOCK = Number(argumenty['mock-core'] ?? 18491);
const KOD_PAROWANIA = 'ABCDE23456';
const PREFIKS_SPKI = Buffer.from('302a300506032b6570032100', 'hex');

const stan = {
  urzadzenia: new Map(), // deviceId -> klucz publiczny (Buffer)
  kodWykorzystany: false,
  nonce: new Set(),
  rozmowy: [],
  wiadomosci: new Map(),
  subskrybenci: new Set(),
  historiaZdarzen: [],
  seq: 0,
  autonomia: [
    { category: '*', level: 1, lockedMaxLevel: 3, description: 'Poziom domyślny' },
    { category: 'osobiste', level: 1, lockedMaxLevel: 3, description: 'Wiadomości osobiste' },
    { category: 'praca', level: 1, lockedMaxLevel: 2, description: 'Wiadomości służbowe' },
    { category: 'finanse', level: 0, lockedMaxLevel: 0, description: 'Finanse (zablokowane w kodzie)' },
  ],
  decyzje: [
    { id: 'admin-09ee9d16:7', kind: 'plan', title: 'Wybór bazy dla modułu pamięci', summary: 'PostgreSQL z pgvector albo osobny silnik wektorowy.', state: 'pending', pointNr: 4, irreversible: false, account: 'admin', place: 'danaco-too', sessionTitle: 'Plan Danaco Too', firstSeenAt: new Date().toISOString() },
    { id: 'admin-09ee9d16:3', kind: 'limit', title: 'Limit kosztów agenta budowa-android', summary: 'Wstrzymanie po przekroczeniu 8 zł.', state: 'resolved', irreversible: false, account: 'admin', place: 'danaco-too', sessionTitle: 'Plan Danaco Too', firstSeenAt: new Date(Date.now() - 86400000).toISOString() },
  ],
  zlecenia: [
    { id: 'z1', state: 'running', title: 'Budowa klienta Android', role: 'wykonawca', costUsd: 1.2 },
    { id: 'z2', state: 'awaiting_decision', title: 'Wybór bazy', role: 'planowanie', costUsd: 0.3 },
  ],
};

function wyslijJson(odp, kod, obiekt) {
  const tekst = JSON.stringify(obiekt);
  odp.writeHead(kod, { 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': Buffer.byteLength(tekst) });
  odp.end(tekst);
}
function blad(odp, kod, status, komunikat) {
  wyslijJson(odp, status, { code: kod, message: komunikat, status: 'error' });
}
function koperta(typ, ladunek, sesja = 'system') {
  stan.seq += 1;
  return { type: typ, id: crypto.randomUUID(), sessionId: sesja, payload: ladunek, status: 'ok', timestamp: new Date().toISOString(), seq: stan.seq };
}
function rozglos(k) {
  stan.historiaZdarzen.push(k);
  for (const odp of stan.subskrybenci) odp.write(`id: ${k.seq}\nevent: ${k.type}\ndata: ${JSON.stringify(k)}\n\n`);
}
function weryfikuj(kluczSurowy, tekst, podpisB64) {
  try {
    const klucz = createPublicKey({ key: Buffer.concat([PREFIKS_SPKI, kluczSurowy]), format: 'der', type: 'spki' });
    return verify(null, Buffer.from(tekst), klucz, Buffer.from(podpisB64, 'base64'));
  } catch {
    return false;
  }
}
function tekstZadania(metoda, cel, cialo, czas, nonce, id) {
  return ['DANACO-TOO-V1', metoda.toUpperCase(), cel, createHash('sha256').update(cialo).digest('hex'), String(czas), nonce, id].join('\n');
}
function czytajCialo(zad) {
  return new Promise((rozwiaz) => {
    const czesci = [];
    zad.on('data', (c) => czesci.push(c));
    zad.on('end', () => rozwiaz(Buffer.concat(czesci)));
  });
}
function sprawdzNaglowki(zad, cialo, deviceIdWymuszony, kluczSurowy) {
  const h = zad.headers;
  const czas = Number(h['x-too-timestamp']);
  const nonce = String(h['x-too-nonce'] ?? '');
  const podpis = String(h['x-too-signature'] ?? '');
  const deviceId = deviceIdWymuszony ?? String(h['x-too-device'] ?? '');
  if (!czas || !/^[A-Za-z0-9_-]{16,64}$/.test(nonce) || !podpis) return { kod: 'E_UNAUTHORIZED', status: 401 };
  if (Math.abs(Date.now() / 1000 - czas) > 120) return { kod: 'E_UNAUTHORIZED', status: 401 };
  const klucz = kluczSurowy ?? stan.urzadzenia.get(deviceId);
  if (!klucz) return { kod: 'E_UNAUTHORIZED', status: 401 };
  if (!weryfikuj(klucz, tekstZadania(zad.method, zad.url, cialo, czas, nonce, deviceId), podpis)) return { kod: 'E_UNAUTHORIZED', status: 401 };
  if (stan.nonce.has(deviceId + nonce)) return { kod: 'E_REPLAY', status: 409 };
  stan.nonce.add(deviceId + nonce);
  return { ok: true, deviceId };
}

async function odpowiedzNaWiadomosc(rozmowaId, tekst) {
  const slowa = `Rozumiem: „${tekst}”. To odpowiedź atrapy rdzenia, przesyłana strumieniem fragment po fragmencie.`.split(' ');
  let i = 0;
  for (const s of slowa) {
    await new Promise((r) => setTimeout(r, 40));
    rozglos(koperta('chat.chunk', { conversationId: rozmowaId, index: i, text: (i ? ' ' : '') + s }, rozmowaId));
    i += 1;
  }
  stan.wiadomosci.get(rozmowaId).push({ messageId: crypto.randomUUID(), seq: stan.wiadomosci.get(rozmowaId).length + 1, role: 'assistant', text: slowa.join(' '), status: 'complete', createdAt: new Date().toISOString() });
  rozglos(koperta('chat.end', { conversationId: rozmowaId, reason: 'complete', chunks: i }, rozmowaId));
}

async function obsluzApi(zad, odp) {
  const url = new URL(zad.url, 'http://x');
  const sciezka = url.pathname;
  const cialo = await czytajCialo(zad);
  if (sciezka === '/api/zdrowie') return przekaz(zad, odp);
  if (sciezka === '/api/urzadzenia/rejestracja' && zad.method === 'POST') {
    let dane;
    try { dane = JSON.parse(cialo.toString() || '{}'); } catch { return blad(odp, 'E_BAD_REQUEST', 400, 'Ciało żądania nie jest poprawnym JSON.'); }
    const klucz = Buffer.from(String(dane.publicKey ?? ''), 'base64');
    if (klucz.length !== 32) return blad(odp, 'E_BAD_REQUEST', 400, 'Klucz publiczny musi być kluczem Ed25519 (32 bajty, Base64).');
    const w = sprawdzNaglowki(zad, cialo, 'register', klucz);
    if (!w.ok) return blad(odp, w.kod, w.status, 'Podpis rejestracji jest nieprawidłowy.');
    if (dane.pairingCode !== KOD_PAROWANIA || stan.kodWykorzystany) return blad(odp, 'E_PAIRING_CODE_INVALID', 403, 'Kod rejestracji jest nieprawidłowy lub został już użyty.');
    stan.kodWykorzystany = true;
    const deviceId = crypto.randomUUID();
    stan.urzadzenia.set(deviceId, klucz);
    return wyslijJson(odp, 201, { deviceId, level: 'browser', contractVersion: '0.2.0' });
  }
  const w = sprawdzNaglowki(zad, cialo);
  if (!w.ok) return blad(odp, w.kod, w.status, w.kod === 'E_REPLAY' ? 'Powtórzony identyfikator lub nonce; żądanie odrzucone.' : 'Brak ważnego podpisu urządzenia albo urządzenie nie jest zarejestrowane.');
  const dane = cialo.length ? JSON.parse(cialo.toString()) : {};

  if (sciezka === '/api/zdarzenia') {
    odp.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', 'X-Accel-Buffering': 'no' });
    const ostatnie = zad.headers['last-event-id'] === undefined ? null : Number(zad.headers['last-event-id']);
    odp.write(`event: stream.ready\ndata: ${JSON.stringify({ type: 'stream.ready', id: crypto.randomUUID(), sessionId: 'system', payload: { deviceId: w.deviceId, contractVersion: '0.2.0', lastSeq: stan.seq, resumed: ostatnie !== null }, status: 'ok', timestamp: new Date().toISOString() })}\n\n`);
    if (ostatnie !== null) for (const k of stan.historiaZdarzen.filter((x) => x.seq > ostatnie)) odp.write(`id: ${k.seq}\nevent: ${k.type}\ndata: ${JSON.stringify(k)}\n\n`);
    stan.subskrybenci.add(odp);
    const serce = setInterval(() => odp.write(': heartbeat\n\n'), 10000);
    zad.on('close', () => { clearInterval(serce); stan.subskrybenci.delete(odp); });
    return;
  }
  if (sciezka === '/api/stan') return wyslijJson(odp, 200, { lastSeq: stan.seq, pendingDecisions: stan.decyzje.filter((d) => d.state === 'pending').length, pendingJobs: 1, activeAgents: 1, conversations: stan.rozmowy.length });
  if (sciezka === '/api/rozmowy' && zad.method === 'POST') {
    const r = { conversationId: crypto.randomUUID(), title: dane.title, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() };
    stan.rozmowy.unshift(r);
    stan.wiadomosci.set(r.conversationId, []);
    return wyslijJson(odp, 201, r);
  }
  if (sciezka === '/api/rozmowy' && zad.method === 'GET') return wyslijJson(odp, 200, { items: stan.rozmowy });
  const m = /^\/api\/rozmowy\/([^/]+)\/wiadomosci$/.exec(sciezka);
  if (m) {
    const id = decodeURIComponent(m[1]);
    if (!stan.wiadomosci.has(id)) return blad(odp, 'E_NOT_FOUND', 404, 'Nie znaleziono żądanego zasobu.');
    if (zad.method === 'GET') return wyslijJson(odp, 200, { conversationId: id, items: stan.wiadomosci.get(id), hasMore: false });
    const lista = stan.wiadomosci.get(id);
    const duplikat = lista.some((x) => x.clientId && x.clientId === dane.clientId);
    if (!duplikat) {
      lista.push({ messageId: crypto.randomUUID(), clientId: dane.clientId, seq: lista.length + 1, role: 'user', text: dane.text, status: 'complete', createdAt: new Date().toISOString() });
      void odpowiedzNaWiadomosc(id, dane.text);
    }
    return wyslijJson(odp, 202, { conversationId: id, messageId: 'm', duplicate: duplikat });
  }
  if (sciezka === '/api/decyzje' && zad.method === 'GET') {
    const f = url.searchParams.get('stan');
    return wyslijJson(odp, 200, { items: stan.decyzje.filter((d) => !f || d.state === f) });
  }
  if (sciezka === '/api/decyzje/odswiez') return wyslijJson(odp, 200, { items: stan.decyzje });
  const p = /^\/api\/decyzje\/([^/]+)\/pokaz-w-sesji$/.exec(sciezka);
  if (p) return wyslijJson(odp, 200, { id: decodeURIComponent(p[1]), account: 'admin', sessionId: '09ee9d16', place: 'danaco-too', pointNr: 4, instruction: 'nadzor-akceptuj 4' });
  if (sciezka === '/api/zlecenia') return wyslijJson(odp, 200, { items: stan.zlecenia });
  if (sciezka === '/api/autonomia' && zad.method === 'GET') {
    const d = stan.autonomia.find((a) => a.category === '*');
    return wyslijJson(odp, 200, { defaultLevel: d.level, items: stan.autonomia.filter((a) => a.category !== '*') });
  }
  const a = /^\/api\/autonomia\/([^/]+)$/.exec(sciezka);
  if (a && zad.method === 'PUT') {
    const u = stan.autonomia.find((x) => x.category === decodeURIComponent(a[1]));
    if (!u) return blad(odp, 'E_NOT_FOUND', 404, 'Nieznana kategoria autonomii.');
    if (dane.level === 3) return blad(odp, 'E_FORBIDDEN', 403, 'Poziom 3 wymaga potwierdzenia biometrycznego na innym urządzeniu.');
    if (dane.level > u.lockedMaxLevel) return blad(odp, 'E_FORBIDDEN', 403, 'Kategoria jest zablokowana: poziom ponad dozwolone maksimum jest niemożliwy.');
    u.level = dane.level;
    return wyslijJson(odp, 200, u);
  }
  if (sciezka === '/api/audyt') return wyslijJson(odp, 200, { items: [{ id: 2, ts: new Date().toISOString(), actor: `device:${w.deviceId}`, plane: 'command', action: 'chat.message', level: 'change', result: 'ok', undoable: false }, { id: 1, ts: new Date(Date.now() - 60000).toISOString(), actor: `device:${w.deviceId}`, plane: 'system', action: 'device.register', level: 'change', result: 'ok', undoable: false }] });
  return blad(odp, 'E_NOT_FOUND', 404, 'Nie znaleziono żądanego zasobu.');
}

function przekaz(zad, odp) {
  const p = http.request({ host: '127.0.0.1', port: PORT_MOCK, path: '/api/zdrowie', method: 'GET' }, (r) => {
    odp.writeHead(r.statusCode ?? 502, r.headers);
    r.pipe(odp);
  });
  p.on('error', () => blad(odp, 'E_INTERNAL', 502, 'Atrapa rdzenia (mock-core) nie odpowiada.'));
  p.end();
}

const TYPY = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.json': 'application/json' };
function statyczny(zad, odp) {
  const sciezka = normalize(decodeURIComponent(new URL(zad.url, 'http://x').pathname)).replace(/^(\.\.[/\\])+/, '');
  let plik = join(DIST, sciezka);
  if (!plik.startsWith(DIST) || !existsSync(plik) || statSync(plik).isDirectory()) plik = join(DIST, 'index.html');
  odp.writeHead(200, { 'Content-Type': TYPY[extname(plik)] ?? 'application/octet-stream' });
  createReadStream(plik).pipe(odp);
}

let mock = null;
if (!argumenty['bez-mock-core']) {
  const skrypt = resolve(TU, argumenty['mock-skrypt'] ?? '../../../../tests/integration/mocks/mock_core.py');
  mock = spawn('python3', [skrypt, '--port', String(PORT_MOCK)], { stdio: 'inherit' });
  mock.on('error', (e) => console.error('mock-core:', e.message));
}
const serwer = http.createServer((zad, odp) => {
  if (zad.url === '/releases/latest.json') {
    return wyslijJson(odp, 200, { pliki: [
      { nazwa: 'Android (APK)', wersja: '0.1.0-c2', plik: 'danaco-too-0.1.0-c2.apk', rozmiar: 36500000 },
      { nazwa: 'Windows (instalator)', wersja: '0.1.0', plik: 'Danaco-Too_0.1.0_x64-setup.exe', rozmiar: 2059476 },
      { nazwa: 'Rozszerzenie przeglądarki (ZIP)', wersja: '0.1.0', plik: 'danaco-too-extension-0.1.0.zip', rozmiar: 22223 },
    ] });
  }
  if (zad.url.startsWith('/api/')) obsluzApi(zad, odp).catch((e) => { console.error(e); if (!odp.headersSent) blad(odp, 'E_INTERNAL', 500, 'Wewnętrzny błąd atrapy.'); });
  else statyczny(zad, odp);
});
serwer.listen(PORT, '127.0.0.1', () => console.log(`atrapa gotowa: http://127.0.0.1:${PORT} (kod parowania ${KOD_PAROWANIA})`));
const zakoncz = () => { mock?.kill(); serwer.close(); process.exit(0); };
process.on('SIGTERM', zakoncz);
process.on('SIGINT', zakoncz);
