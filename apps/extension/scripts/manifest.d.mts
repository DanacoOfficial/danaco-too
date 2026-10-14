// Typy dla scripts/manifest.mjs (używane w testach jednostkowych TypeScript).
export declare const RDZEN_PRODUKCYJNY: string;
export declare const ID_GECKO: string;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export declare function zbudujManifest(cel: 'chromium' | 'firefox', opcje: { wersja: string; rdzen?: string; e2e?: boolean }): any;
