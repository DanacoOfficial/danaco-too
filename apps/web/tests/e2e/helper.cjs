// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           apps/web/tests/e2e/helper.cjs
// Responsibility:   Implements helper.
// Dependencies:     none
// Author:           Danaco Official
// Version:          1.0.0, 2026-12-05
// License:          see the LICENSE file or https://www.danaco-group.pl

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
  if (mockScript) args.push('--mock-script', mockScript);
  const child = spawn(process.execPath, args, { stdio: 'inherit' });
  await awaitPort(port);
  return { stop: () => child.kill('SIGTERM') };
}

module.exports = { startServer };

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
