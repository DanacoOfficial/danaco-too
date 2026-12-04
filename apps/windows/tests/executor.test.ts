// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
import { afterEach, describe, expect, it } from 'vitest';
import { ustawMost } from '../src/lib/bridge';
import { narzedzieWindows, wykonajNarzedzie } from '../src/lib/executor';

afterEach(() => ustawMost(null));

describe('wykonawca narzędzi urządzenia Windows', () => {
  it('rozpoznaje narzędzia Windows po nazwie i po obszarze przed kropką', () => {
    expect(narzedzieWindows('app.launch')).toBe(true);
    expect(narzedzieWindows('clipboard.read')).toBe(true);
    expect(narzedzieWindows('files.read')).toBe(true);
    expect(narzedzieWindows('mail.send')).toBe(false);
    expect(narzedzieWindows('browser.navigate')).toBe(false);
  });

  it('wywołuje polecenie natywne urzadzenie_wykonaj i zwraca wynik jako ok', async () => {
    const wywolania: { polecenie: string; argumenty?: Record<string, unknown> }[] = [];
    ustawMost(async (polecenie, argumenty) => {
      wywolania.push({ polecenie, argumenty });
      return { uruchomiono: true } as never;
    });
    const w = await wykonajNarzedzie('app.launch', { program: 'notepad' });
    expect(w).toEqual({ ok: true, result: { uruchomiono: true } });
    expect(wywolania).toEqual([{ polecenie: 'urzadzenie_wykonaj', argumenty: { tool: 'app.launch', args: { program: 'notepad' } } }]);
  });

  it('nieznane narzędzie kończy się błędem bez wołania Rust', async () => {
    let wywolano = 0;
    ustawMost(async () => { wywolano++; return null as never; });
    const w = await wykonajNarzedzie('mail.send', {});
    expect(w.ok).toBe(false);
    expect(w.error).toContain('mail.send');
    expect(wywolano).toBe(0);
  });

  it('błąd z Rust sprowadza się do ok=false z opisem', async () => {
    ustawMost(async () => { throw new Error('program nieznaleziony'); });
    const w = await wykonajNarzedzie('app.launch', { program: 'brak' });
    expect(w.ok).toBe(false);
    expect(w.error).toContain('program nieznaleziony');
  });

  it('brak argumentów przekazuje pusty obiekt', async () => {
    let przekazane: unknown;
    ustawMost(async (_p, a) => { przekazane = a; return null as never; });
    await wykonajNarzedzie('app.launch', undefined);
    expect(przekazane).toEqual({ tool: 'app.launch', args: {} });
  });
});
