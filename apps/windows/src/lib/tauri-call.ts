// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           apps/windows/src/lib/tauri-call.ts
// Responsibility:   Implements tauri-call.
// Dependencies:     none
// Author:           Danaco Official
// Version:          1.0.0
// License:          see the LICENSE file or https://www.danaco-group.pl
// Adapter do Rust (polecenia Tauri). Wstrzykiwalny — testy podstawiają własną implementację.
export type Call = <T>(command: string, args?: Record<string, unknown>) => Promise<T>;

let impl: Call | null = null;

export function setTauriCall(f: Call | null): void {
  impl = f;
}

export async function call<T>(command: string, args?: Record<string, unknown>): Promise<T> {
  if (!impl) {
    const { invoke } = await import('@tauri-apps/api/core');
    impl = invoke as Call;
  }
  return impl<T>(command, args);
}

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
