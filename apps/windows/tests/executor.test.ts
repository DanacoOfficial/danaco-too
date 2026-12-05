// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           apps/windows/tests/executor.test.ts
// Responsibility:   Implements executor.test.
// Dependencies:     none
// Author:           Danaco Official
// Version:          1.0.0
// License:          see the LICENSE file or https://www.danaco-group.pl
import { afterEach, describe, expect, it } from 'vitest';
import { setTauriCall } from '../src/lib/tauri-call';
import { isWindowsTool, executeTool } from '../src/lib/executor';

afterEach(() => setTauriCall(null));

describe('wykonawca narzędzi urządzenia Windows', () => {
  it('rozpoznaje narzędzia Windows po nazwie i po obszarze przed kropką', () => {
    expect(isWindowsTool('app.launch')).toBe(true);
    expect(isWindowsTool('clipboard.read')).toBe(true);
    expect(isWindowsTool('files.read')).toBe(true);
    expect(isWindowsTool('mail.send')).toBe(false);
    expect(isWindowsTool('browser.navigate')).toBe(false);
  });

  it('wywołuje polecenie natywne device_execute i zwraca wynik jako ok', async () => {
    const calls: { command: string; args?: Record<string, unknown> }[] = [];
    setTauriCall(async (command, args) => {
      calls.push({ command, args });
      return { started: true } as never;
    });
    const w = await executeTool('app.launch', { program: 'notepad' });
    expect(w).toEqual({ ok: true, result: { started: true } });
    expect(calls).toEqual([{ command: 'device_execute', args: { tool: 'app.launch', args: { program: 'notepad' } } }]);
  });

  it('nieznane narzędzie kończy się błędem bez wołania Rust', async () => {
    let called = 0;
    setTauriCall(async () => { called++; return null as never; });
    const w = await executeTool('mail.send', {});
    expect(w.ok).toBe(false);
    expect(w.error).toContain('mail.send');
    expect(called).toBe(0);
  });

  it('błąd z Rust sprowadza się do ok=false z opisem', async () => {
    setTauriCall(async () => { throw new Error('program nieznaleziony'); });
    const w = await executeTool('app.launch', { program: 'none' });
    expect(w.ok).toBe(false);
    expect(w.error).toContain('program nieznaleziony');
  });

  it('brak argumentów przekazuje pusty obiekt', async () => {
    let passed: unknown;
    setTauriCall(async (_p, a) => { passed = a; return null as never; });
    await executeTool('app.launch', undefined);
    expect(passed).toEqual({ tool: 'app.launch', args: {} });
  });
});

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
