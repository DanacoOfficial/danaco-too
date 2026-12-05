// Uruchamianie serwera atrapy (statyczny dist/ + atrapa rdzenia + mock-core) i oczekiwanie na gotowość portu.
const { spawn } = require('node:child_process');
const http = require('node:http');
const path = require('node:path');

function awaitPort(port, limitMs = 15000) {
  const start = Date.now();
  return new Promise((resolve, reject) => {
    const attempt = () => {
      http.get({ host: '127.0.0.1', port, path: '/api/health' }, (r) => { r.resume(); resolve(); })
        .on('error', () => {
          if (Date.now() - start > limitMs) reject(new Error('Serwer atrapy nie wystartował'));
          else setTimeout(attempt, 150);
        });
    };
    attempt();
  });
}

/** Zwraca { stop } po tym, jak serwer i mock-core odpowiadają na /api/health. */
async function startServer({ dist, port, mockScript, portMock = 18491 }) {
  const args = [path.join(__dirname, 'mock-server.mjs'), '--dist', dist, '--port', String(port), '--mock-core', String(portMock)];
  if (mockScript) args.push('--mock-skrypt', mockScript);
  const process = spawn(process.execPath, args, { stdio: 'inherit' });
  await awaitPort(port);
  return { stop: () => process.kill('SIGTERM') };
}

module.exports = { startServer };
