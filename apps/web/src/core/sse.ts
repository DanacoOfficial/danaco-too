// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           apps/web/src/core/sse.ts
// Responsibility:   Implements sse.
// Dependencies:     none
// Author:           Danaco Official
// Version:          1.0.0, 2026-12-05
// License:          see the LICENSE file or https://www.danaco-group.pl
// Parser strumienia Server-Sent Events (pole id, event, data; komentarze po „:” pomijane).

export interface SseEvent {
  id?: string;
  eventValue: string;
  data: string;
}

export class ParserSse {
  private buffer = '';
  private id: string | undefined;
  private eventValue = 'message';
  private data: string[] = [];

  /** Dokłada fragment tekstu i zwraca kompletne zdarzenia. */
  load(fragment: string): SseEvent[] {
    this.buffer += fragment;
    const result: SseEvent[] = [];
    let index: number;
    while ((index = this.buffer.search(/\r\n|\n|\r/)) >= 0) {
      const match = /^(\r\n|\n|\r)/.exec(this.buffer.slice(index))!;
      const line = this.buffer.slice(0, index);
      this.buffer = this.buffer.slice(index + match[0].length);
      if (line === '') {
        if (this.data.length > 0) {
          result.push({ id: this.id, eventValue: this.eventValue, data: this.data.join('\n') });
        }
        this.eventValue = 'message';
        this.data = [];
        continue;
      }
      if (line.startsWith(':')) continue;
      const colon = line.indexOf(':');
      const field = colon < 0 ? line : line.slice(0, colon);
      let value = colon < 0 ? '' : line.slice(colon + 1);
      if (value.startsWith(' ')) value = value.slice(1);
      if (field === 'id') this.id = value;
      else if (field === 'event') this.eventValue = value;
      else if (field === 'data') this.data.push(value);
    }
    return result;
  }
}

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
