/** Ścieżki rdzenia. Domyślne = rdzeń produkcyjny (services/core); atrapa ma inny układ (tylko kompilacja E2E). */
export interface CorePaths {
  register: string;
  ws: string;
  conversations: string;
}

export const corePaths: CorePaths = {
  register: '/api/urzadzenia/rejestracja',
  ws: '/ws',
  conversations: '/api/rozmowy',
};

export const mockCorePaths: CorePaths = {
  register: '/pair',
  ws: '/v1/ws',
  conversations: '/api/rozmowy',
};

/** Wstrzykiwane przez esbuild (`define`); w kompilacji produkcyjnej zawsze rdzeń produkcyjny. */
declare const __CORE_ORIGIN__: string;
declare const __E2E__: boolean;

export function configuredCoreOrigin(): string {
  return typeof __CORE_ORIGIN__ === 'string' ? __CORE_ORIGIN__ : 'https://too.danaco-group.pl';
}

export function configuredPaths(): CorePaths {
  return typeof __E2E__ !== 'undefined' && __E2E__ ? mockCorePaths : corePaths;
}
