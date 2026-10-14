/** Zlecenia z menu kontekstowego przekazywane do panelu przez chrome.storage.session. */
export const MENU_ASK = 'too-ask-selection';
export const MENU_SUMMARIZE = 'too-summarize-page';
export const PENDING_KEY = 'pending';

export type PendingKind = 'ask-selection' | 'summarize-page';

export interface PendingRequest {
  id: string;
  kind: PendingKind;
  context: { title: string; url: string; selection: string; pageText: string };
}
