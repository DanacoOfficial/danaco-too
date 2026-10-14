// Uruchamianie serwera atrapy (statyczny dist/ + atrapa rdzenia + mock-core) i oczekiwanie na gotowość portu.
const { spawn } = require('node:child_process');
const http = require('node:http');
const path = require('node:path');

function czekajNaPort(port, limitMs = 15000) {
  const start = Date.now();
  return new Promise((rozwiaz, odrzuc) => {
    const proba = () => {
      http.get({ host: '127.0.0.1', port, path: '/api/zdrowie' }, (r) => { r.resume(); rozwiaz(); })
        .on('error', () => {
          if (Date.now() - start > limitMs) odrzuc(new Error('Serwer atrapy nie wystartował'));
          else setTimeout(proba, 150);
        });
    };
    proba();
  });
}

/** Zwraca { stop } po tym, jak serwer i mock-core odpowiadają na /api/zdrowie. */
async function uruchomSerwer({ dist, port, mockSkrypt, portMock = 18491 }) {
  const argumenty = [path.join(__dirname, 'serwer-atrapy.mjs'), '--dist', dist, '--port', String(port), '--mock-core', String(portMock)];
  if (mockSkrypt) argumenty.push('--mock-skrypt', mockSkrypt);
  const proces = spawn(process.execPath, argumenty, { stdio: 'inherit' });
  await czekajNaPort(port);
  return { stop: () => proces.kill('SIGTERM') };
}

module.exports = { uruchomSerwer };
