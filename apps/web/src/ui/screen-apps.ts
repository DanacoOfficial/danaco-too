// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           apps/web/src/ui/screen-apps.ts
// Responsibility:   Implements screen-apps.
// Dependencies:     none
// Author:           Danaco Official
// Version:          1.0.0
// License:          see the LICENSE file or https://www.danaco-group.pl
// Aplikacje: wersje testowe do pobrania (Android, Windows, rozszerzenie przeglądarki) z /releases/latest.json.
import { t, TEXT } from '../text/pl.ts';
import { escapeHtml, icon, errorMessage, badge, emptyState, skeletonState } from './html.ts';
import { detailsBlock } from './text-html.ts';
import type { App } from './types.ts';

export interface ReleaseFile {
  name: string;
  version: string;
  file: string;
  description?: string;
  size?: number;
  sha256?: string;
}

const T = TEXT.apps;
const DESCRIPTIONS: Record<string, string> = { android: T.android, windows: T.windows, extension: T.extension };

export function fileDescription(p: ReleaseFile): string {
  if (p.description) return p.description;
  const n = p.name.toLowerCase();
  return n.includes('android') ? DESCRIPTIONS['android']! : n.includes('windows') ? DESCRIPTIONS['windows']! : n.includes('expand') || n.includes('extension') ? DESCRIPTIONS['extension']! : T.testVersion;
}

export function formatSize(bytes?: number): string {
  if (!bytes) return '';
  return bytes >= 1_048_576 ? `${(bytes / 1_048_576).toFixed(1).replace('.', ',')} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

type LegacyFile = { nazwa?: unknown; wersja?: unknown; plik?: unknown; rozmiar?: unknown; sha256?: unknown };

/** Manifest opublikowany przed zmianą nazw pól (`pliki`, `nazwa`, `wersja`, `plik`, `rozmiar`) jest czytany tak samo jak bieżący. */
function fromLegacy(p: unknown): unknown {
  if (!p || typeof p !== 'object' || 'file' in p) return p;
  const s = p as LegacyFile;
  return { name: s.nazwa, version: s.wersja, file: s.plik, size: s.rozmiar, sha256: s.sha256 };
}

export function validReleaseList(data: unknown): ReleaseFile[] {
  const source = data as { files?: unknown; pliki?: unknown } | null;
  const raw = source?.files ?? source?.pliki;
  if (!Array.isArray(raw)) throw new Error(T.invalidFormat);
  const list = raw.map(fromLegacy) as ReleaseFile[];
  return list.filter((p): p is ReleaseFile => !!p && typeof p.name === 'string' && typeof p.file === 'string' && typeof p.version === 'string'
    && /^[A-Za-z0-9._-]+$/.test(p.file));
}

export function mountApp(_app: App, root: HTMLElement): () => void {
  root.innerHTML = `
    <div class="too-screen-head"><h1>${escapeHtml(T.title)}</h1></div>
    <div class="app-content" id="apps" aria-live="polite" aria-busy="true">${skeletonState()}</div>`;
  const container = root.querySelector<HTMLElement>('#apps')!;
  let active = true;
  async function load(): Promise<void> {
    try {
      const reply = await fetch('/releases/latest.json', { cache: 'no-cache' });
      if (!reply.ok) throw new Error(reply.status === 404 ? 'none' : `HTTP ${reply.status}`);
      const files = validReleaseList(await reply.json());
      if (!active) return;
      container.innerHTML = files.length === 0
        ? emptyState('start', T.empty.title, T.empty.description)
        : `<p class="app-help">${escapeHtml(T.intro)}</p><div class="too-grid">${files.map((p) => `
          <article class="too-card app-card-releases"><div class="app-row"><h3>${escapeHtml(p.name)}</h3>${badge('accent', p.version, true)}</div>
            <p class="app-help">${escapeHtml(fileDescription(p))}</p>
            <div class="app-row"><a class="too-btn too-btn--main too-btn--small" href="/releases/${encodeURIComponent(p.file)}" download>${icon('start', true)}${escapeHtml(p.size ? t(T.downloadSize, { size: formatSize(p.size) }) : T.download)}</a></div>
            ${detailsBlock([t(T.file, { file: p.file }), p.sha256 ? t(T.sum, { sum: p.sha256 }) : ''].filter(Boolean).join(' · '))}</article>`).join('')}</div>`;
    } catch (error) {
      if (!active) return;
      const missing = error instanceof Error && error.message === 'none';
      const k = missing ? T.missing : T.error;
      container.innerHTML = errorMessage(k.title, k.description, 'retry', missing ? '' : detailsBlock(error instanceof Error ? error.message : ''));
    } finally {
      container.setAttribute('aria-busy', 'false');
    }
  }
  root.addEventListener('click', (z) => { if ((z.target as HTMLElement).closest('[data-action=retry]')) void load(); });
  void load();
  return () => { active = false; };
}

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
