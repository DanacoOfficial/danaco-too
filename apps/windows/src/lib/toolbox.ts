// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
// Przybornik krawędzi — typy stanu z Rust (polecenie `przybornik_stan`, zdarzenie `przybornik:tryb`) i czyste funkcje.
import { TEXT } from '../../../web/src/text/pl.ts';

export type Edge = 'lewa' | 'prawa' | 'gorna' | 'dolna';
export type ToolboxMode = 'schowany' | 'wysuniety' | 'ustawienia';

export interface MonitorDescription {
  name: string;
  label: string;
}

export interface ToolboxState {
  enabled: boolean;
  edge: Edge;
  monitor: string | null;
  reserve: boolean;
  mode: ToolboxMode;
  monitors: MonitorDescription[];
  reservationAvailable: boolean;
}

export const EDGES: readonly Edge[] = ['lewa', 'prawa', 'gorna', 'dolna'];

export function edgeLabel(k: Edge): string {
  return TEXT.deviceFeatures.toolbox.edges[k];
}

/** Opóźnienie schowania po odejściu kursora; null — pasek zostaje (schowany, ustawienia albo rezerwacja miejsca). */
export function hideDelay(s: Pick<ToolboxState, 'tryb' | 'rezerwuj'>): number | null {
  if (s.mode !== 'wysuniety' || s.reserve) return null;
  return 700;
}
