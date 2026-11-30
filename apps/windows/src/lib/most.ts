// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
// Most do Rust (polecenia Tauri). Wstrzykiwalny — testy podstawiają własną implementację.
export type Wywolanie = <T>(polecenie: string, argumenty?: Record<string, unknown>) => Promise<T>;

let impl: Wywolanie | null = null;

export function ustawMost(f: Wywolanie | null): void {
  impl = f;
}

export async function wywolaj<T>(polecenie: string, argumenty?: Record<string, unknown>): Promise<T> {
  if (!impl) {
    const { invoke } = await import('@tauri-apps/api/core');
    impl = invoke as Wywolanie;
  }
  return impl<T>(polecenie, argumenty);
}
