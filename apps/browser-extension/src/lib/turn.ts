/** Składanie odpowiedzi strumieniowej (chat.chunk / chat.end) w jedną turę przypisaną do celu w interfejsie. */
import type { ChatChunk, ChatEnd } from './contract.ts';

export type TurnTarget = 'chat' | 'summary' | 'draft';

export interface TurnView { target: TurnTarget; text: string; done: boolean; reason?: string }

export class TurnTracker {
  private current: { target: TurnTarget; conversationId: string; parts: Map<number, string> } | null = null;

  get busy(): boolean { return this.current !== null; }

  start(target: TurnTarget, conversationId: string): void {
    if (this.current) throw new Error('Poprzednia odpowiedź jeszcze trwa.');
    this.current = { target, conversationId, parts: new Map() };
  }

  /** Zwraca widok tury po dodaniu fragmentu; obce rozmowy są pomijane. */
  chunk(chunk: ChatChunk): TurnView | null {
    const c = this.current;
    if (!c || chunk.conversationId !== c.conversationId) return null;
    c.parts.set(chunk.index, chunk.text);
    return { target: c.target, text: this.join(c.parts), done: false };
  }

  end(end: ChatEnd): TurnView | null {
    const c = this.current;
    if (!c || end.conversationId !== c.conversationId) return null;
    this.current = null;
    return { target: c.target, text: this.join(c.parts), done: true, reason: end.reason };
  }

  /** Awaria (błąd rdzenia, brak połączenia, limit czasu) — zwalnia blokadę. */
  abort(): TurnView | null {
    const c = this.current;
    this.current = null;
    return c ? { target: c.target, text: this.join(c.parts), done: true, reason: 'failed' } : null;
  }

  private join(parts: Map<number, string>): string {
    return [...parts.entries()].sort((a, b) => a[0] - b[0]).map(([, t]) => t).join('');
  }
}
