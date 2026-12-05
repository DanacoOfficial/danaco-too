// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           apps/windows/src/lib/toolbox.ts
// Responsibility:   Implements toolbox.
// Dependencies:     none
// Author:           Danaco Official
// Version:          1.0.0, 2026-12-05
// License:          see the LICENSE file or https://www.danaco-group.pl
// Przybornik krawędzi — typy stanu z Rust (polecenie `get_toolbox_state`, zdarzenie `toolbox:mode`) i czyste funkcje.
import { TEXT } from '../../../web/src/text/pl.ts';

export type Edge = 'left' | 'right' | 'top' | 'bottom';
export type ToolboxMode = 'hidden' | 'extended' | 'settings';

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

export const EDGES: readonly Edge[] = ['left', 'right', 'top', 'bottom'];

export function edgeLabel(k: Edge): string {
  return TEXT.deviceFeatures.toolbox.edges[k];
}

/** Opóźnienie schowania po odejściu kursora; null — pasek zostaje (schowany, ustawienia albo rezerwacja miejsca). */
export function hideDelay(s: Pick<ToolboxState, 'mode' | 'reserve'>): number | null {
  if (s.mode !== 'extended' || s.reserve) return null;
  return 700;
}

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
