// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           apps/windows/src/lib/executor.ts
// Responsibility:   Implements executor.
// Dependencies:     none
// Author:           Danaco Official
// Version:          1.0.0
// License:          see the LICENSE file or https://www.danaco-group.pl
// Wykonawca narzędzi urządzenia target=windows (decyzja „Model wykonuje działania (pełna autonomia na polecenie Danaco Official)”, punkty „Model ma narzędzia i sam je wywołuje” i „Wykonanie narzędzi”). Rdzeń przekazuje kopertą device.action nazwę
// narzędzia z rejestru kontraktu (sekcja tools) i argumenty; tutaj mapujemy je na polecenie natywne (Rust), które
// faktycznie wykonuje działanie na komputerze, i zwracamy wynik odsyłany rdzeniowi kopertą device.action.result.
//
// Wszystkie narzędzia Windows (uruchamianie programów, pliki, schowek, wpisywanie tekstu i klawisze, okna) trafiają
// do jednego polecenia Rust `device_execute`, które waliduje argumenty i dobiera implementację po nazwie narzędzia.
// Dzięki temu lista narzędzi jest jednym źródłem w kontrakcie, a warstwa TS nie musi znać szczegółów każdego z nich.
import type { ActionResult } from './ws';
import { call } from './tauri-call';

/** To jest prefiks narzędzi wykonywanych na tym urządzeniu (target=windows w rejestrze kontraktu). */
const WINDOWS_TOOLS = new Set(['app.launch', 'files', 'clipboard', 'type', 'keys', 'windows']);

/** Czy narzędzie o tej nazwie należy do urządzenia Windows (nazwa albo jej obszar przed kropką). */
export function isWindowsTool(tool: string): boolean {
  if (WINDOWS_TOOLS.has(tool)) return true;
  const area = tool.split('.')[0] ?? '';
  return WINDOWS_TOOLS.has(area);
}

/**
 * Wykonawca jest przekazywany do WsSession jako `executeAction`. Wywołuje polecenie natywne i sprowadza odpowiedź do
 * kształtu DeviceActionResult ({ ok, result | error }). Nieznane narzędzie kończy się błędem, nie wyjątkiem.
 */
export async function executeTool(tool: string, args: unknown): Promise<ActionResult> {
  if (!isWindowsTool(tool)) {
    return { ok: false, error: `Narzędzie ${tool} nie jest obsługiwane na tym urządzeniu` };
  }
  try {
    const result = await call<unknown>('device_execute', { tool, args: args ?? {} });
    return { ok: true, result };
  } catch (error) {
    return { ok: false, error: String(error).slice(0, 300) };
  }
}

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
