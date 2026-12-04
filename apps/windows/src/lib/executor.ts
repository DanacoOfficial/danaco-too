// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
// Wykonawca narzędzi urządzenia target=windows (decyzja „Model wykonuje działania (pełna autonomia na polecenie właściciela)”, punkty „Model ma narzędzia i sam je wywołuje” i „Wykonanie narzędzi”). Rdzeń przekazuje kopertą device.action nazwę
// narzędzia z rejestru kontraktu (sekcja tools) i argumenty; tutaj mapujemy je na polecenie natywne (Rust), które
// faktycznie wykonuje działanie na komputerze, i zwracamy wynik odsyłany rdzeniowi kopertą device.action.result.
//
// Wszystkie narzędzia Windows (uruchamianie programów, pliki, schowek, wpisywanie tekstu i klawisze, okna) trafiają
// do jednego polecenia Rust `urzadzenie_wykonaj`, które waliduje argumenty i dobiera implementację po nazwie narzędzia.
// Dzięki temu lista narzędzi jest jednym źródłem w kontrakcie, a warstwa TS nie musi znać szczegółów każdego z nich.
import type { WynikDzialania } from './ws';
import { wywolaj } from './bridge';

/** Prefiks narzędzi wykonywanych na tym urządzeniu (target=windows w rejestrze kontraktu). */
const NARZEDZIA_WINDOWS = new Set(['app.launch', 'files', 'clipboard', 'type', 'keys', 'windows']);

/** Czy narzędzie o tej nazwie należy do urządzenia Windows (nazwa albo jej obszar przed kropką). */
export function narzedzieWindows(tool: string): boolean {
  if (NARZEDZIA_WINDOWS.has(tool)) return true;
  const obszar = tool.split('.')[0] ?? '';
  return NARZEDZIA_WINDOWS.has(obszar);
}

/**
 * Wykonawca przekazywany do SesjaWs jako `wykonajDzialanie`. Wywołuje polecenie natywne i sprowadza odpowiedź do
 * kształtu DeviceActionResult ({ ok, result | error }). Nieznane narzędzie kończy się błędem, nie wyjątkiem.
 */
export async function wykonajNarzedzie(tool: string, args: unknown): Promise<WynikDzialania> {
  if (!narzedzieWindows(tool)) {
    return { ok: false, error: `Narzędzie ${tool} nie jest obsługiwane na tym urządzeniu` };
  }
  try {
    const result = await wywolaj<unknown>('urzadzenie_wykonaj', { tool, args: args ?? {} });
    return { ok: true, result };
  } catch (blad) {
    return { ok: false, error: String(blad).slice(0, 300) };
  }
}
