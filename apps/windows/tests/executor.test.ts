// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
import { afterEach, describe, expect, it } from 'vitest';
import { setBridge } from '../src/lib/bridge';
import { toolWindows, executeTool } from '../src/lib/executor';

afterEach(() => setBridge(null));

describe('wykonawca narzędzi urządzenia Windows', () => {
  it('rozpoznaje narzędzia Windows po nazwie i po obszarze przed kropką', () => {
    expect(toolWindows('app.launch')).toBe(true);
    expect(toolWindows('clipboard.read')).toBe(true);
    expect(toolWindows('files.read')).toBe(true);
    expect(toolWindows('mail.send')).toBe(false);
    expect(toolWindows('browser.navigate')).toBe(false);
  });

  it('wywołuje polecenie natywne urzadzenie_wykonaj i zwraca wynik jako ok', async () => {
    const calls: { command: string; args?: Record<string, unknown> }[] = [];
    setBridge(async (command, args) => {
      calls.push({ command, args });
      return { started: true } as never;
    });
    const w = await executeTool('app.launch', { program: 'notepad' });
    expect(w).toEqual({ ok: true, result: { started: true } });
    expect(calls).toEqual([{ command: 'urzadzenie_wykonaj', args: { tool: 'app.launch', args: { program: 'notepad' } } }]);
  });

  it('nieznane narzędzie kończy się błędem bez wołania Rust', async () => {
    let called = 0;
    setBridge(async () => { called++; return null as never; });
    const w = await executeTool('mail.send', {});
    expect(w.ok).toBe(false);
    expect(w.error).toContain('mail.send');
    expect(called).toBe(0);
  });

  it('błąd z Rust sprowadza się do ok=false z opisem', async () => {
    setBridge(async () => { throw new Error('program nieznaleziony'); });
    const w = await executeTool('app.launch', { program: 'brak' });
    expect(w.ok).toBe(false);
    expect(w.error).toContain('program nieznaleziony');
  });

  it('brak argumentów przekazuje pusty obiekt', async () => {
    let passed: unknown;
    setBridge(async (_p, a) => { passed = a; return null as never; });
    await executeTool('app.launch', undefined);
    expect(passed).toEqual({ tool: 'app.launch', args: {} });
  });
});
