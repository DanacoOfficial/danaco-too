// Typy dla scripts/manifest.mjs (używane w testach jednostkowych TypeScript).
export declare const PRODUCTION_CORE: string;
export declare const ID_GECKO: string;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export declare function buildManifest(target: 'chromium' | 'firefox', options: { version: string; core?: string; e2e?: boolean }): any;
