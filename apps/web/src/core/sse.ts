// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
// Parser strumienia Server-Sent Events (pole id, event, data; komentarze po „:” pomijane).

export interface ZdarzenieSse {
  id?: string;
  zdarzenie: string;
  dane: string;
}

export class ParserSse {
  private bufor = '';
  private id: string | undefined;
  private zdarzenie = 'message';
  private dane: string[] = [];

  /** Dokłada fragment tekstu i zwraca kompletne zdarzenia. */
  wczytaj(fragment: string): ZdarzenieSse[] {
    this.bufor += fragment;
    const wynik: ZdarzenieSse[] = [];
    let indeks: number;
    while ((indeks = this.bufor.search(/\r\n|\n|\r/)) >= 0) {
      const dopasowanie = /^(\r\n|\n|\r)/.exec(this.bufor.slice(indeks))!;
      const wiersz = this.bufor.slice(0, indeks);
      this.bufor = this.bufor.slice(indeks + dopasowanie[0].length);
      if (wiersz === '') {
        if (this.dane.length > 0) {
          wynik.push({ id: this.id, zdarzenie: this.zdarzenie, dane: this.dane.join('\n') });
        }
        this.zdarzenie = 'message';
        this.dane = [];
        continue;
      }
      if (wiersz.startsWith(':')) continue;
      const dwukropek = wiersz.indexOf(':');
      const pole = dwukropek < 0 ? wiersz : wiersz.slice(0, dwukropek);
      let wartosc = dwukropek < 0 ? '' : wiersz.slice(dwukropek + 1);
      if (wartosc.startsWith(' ')) wartosc = wartosc.slice(1);
      if (pole === 'id') this.id = wartosc;
      else if (pole === 'event') this.zdarzenie = wartosc;
      else if (pole === 'data') this.dane.push(wartosc);
    }
    return wynik;
  }
}
