// Pomocniki szablonów: ucieczka znaków, ikony i komponent <too-ikona>.

const ZNAKI: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

export function esc(tekst: unknown): string {
  return String(tekst ?? '').replace(/[&<>"']/g, (z) => ZNAKI[z]!);
}

export function ikona(nazwa: string, mala = false): string {
  return `<too-ikona nazwa="${esc(nazwa)}"${mala ? ' mala' : ''}></too-ikona>`;
}

/** Rejestruje komponenty `too-*` (element <too-ikona nazwa="…" [mala]>); wywoływane w przeglądarce. */
export function zarejestrujKomponenty(): void {
  if (customElements.get('too-ikona')) return;
  class TooIkona extends HTMLElement {
    static get observedAttributes(): string[] {
      return ['nazwa', 'mala'];
    }
    connectedCallback(): void {
      this.rysuj();
    }
    attributeChangedCallback(): void {
      this.rysuj();
    }
    private rysuj(): void {
      const mala = this.hasAttribute('mala');
      this.innerHTML = `<svg class="too-i${mala ? ' too-i--s' : ''}" aria-hidden="true"><use href="#i-${esc(this.getAttribute('nazwa') ?? '')}"/></svg>`;
    }
  }
  customElements.define('too-ikona', TooIkona);
}

export function plakietka(rodzaj: 'ok' | 'uwaga' | 'info' | '', ikonaNazwa: string, tekst: string): string {
  return `<span class="too-plak${rodzaj ? ` too-plak--${rodzaj}` : ''}">${ikonaNazwa ? ikona(ikonaNazwa) : ''}${esc(tekst)}</span>`;
}

export function dataKrotka(iso: string | undefined): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleString('pl-PL', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
}
