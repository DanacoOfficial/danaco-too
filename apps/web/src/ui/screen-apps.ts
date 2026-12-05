// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
// Aplikacje: wersje testowe do pobrania (Android, Windows, rozszerzenie przeglądarki) z /releases/latest.json.
import { t, TEXT } from '../text/pl.ts';
import { esc, icon, errorMessage, badge, emptyState, skeletonState } from './html.ts';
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
  return n.includes('android') ? DESCRIPTIONS['android']! : n.includes('windows') ? DESCRIPTIONS['windows']! : n.includes('rozszerz') || n.includes('extension') ? DESCRIPTIONS['rozszerzenie']! : T.testVersion;
}

export function formatSize(bytes?: number): string {
  if (!bytes) return '';
  return bytes >= 1_048_576 ? `${(bytes / 1_048_576).toFixed(1).replace('.', ',')} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

export function validReleaseList(data: unknown): ReleaseFile[] {
  const list = (data as { files?: unknown })?.files;
  if (!Array.isArray(list)) throw new Error(T.invalidFormat);
  return list.filter((p): p is ReleaseFile => !!p && typeof p.name === 'string' && typeof p.file === 'string' && typeof p.version === 'string'
    && /^[A-Za-z0-9._-]+$/.test(p.file));
}

export function mountApp(_app: App, root: HTMLElement): () => void {
  root.innerHTML = `
    <div class="too-ekran-glowa"><h2>${esc(T.title)}</h2></div>
    <div class="app-tresc" id="aplikacje" aria-live="polite" aria-busy="true">${skeletonState()}</div>`;
  const container = root.querySelector<HTMLElement>('#aplikacje')!;
  let active = true;
  async function load(): Promise<void> {
    try {
      const reply = await fetch('/releases/latest.json', { cache: 'no-cache' });
      if (!reply.ok) throw new Error(reply.status === 404 ? 'brak' : `HTTP ${reply.status}`);
      const files = validReleaseList(await reply.json());
      if (!active) return;
      container.innerHTML = files.length === 0
        ? emptyState('start', T.empty.title, T.empty.description)
        : `<p class="app-pomoc">${esc(T.intro)}</p><div class="too-siatka">${files.map((p) => `
          <article class="too-karta app-karta-wydania"><div class="app-rzad"><h3>${esc(p.name)}</h3>${badge('akcent', p.version, true)}</div>
            <p class="app-pomoc">${esc(fileDescription(p))}</p>
            <div class="app-rzad"><a class="too-btn too-btn--glowny too-btn--maly" href="/releases/${encodeURIComponent(p.file)}" download>${icon('start', true)}${esc(p.size ? t(T.downloadSize, { size: formatSize(p.size) }) : T.download)}</a></div>
            ${detailsBlock([t(T.file, { file: p.file }), p.sha256 ? t(T.sum, { sum: p.sha256 }) : ''].filter(Boolean).join(' · '))}</article>`).join('')}</div>`;
    } catch (error) {
      if (!active) return;
      const missing = error instanceof Error && error.message === 'brak';
      const k = missing ? T.missing : T.error;
      container.innerHTML = errorMessage(k.title, k.description, 'ponow', missing ? '' : detailsBlock(error instanceof Error ? error.message : ''));
    } finally {
      container.setAttribute('aria-busy', 'false');
    }
  }
  root.addEventListener('click', (z) => { if ((z.target as HTMLElement).closest('[data-akcja=ponow]')) void load(); });
  void load();
  return () => { active = false; };
}
