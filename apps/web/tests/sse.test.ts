import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ParserSse } from '../src/core/sse.ts';

test('parser SSE składa zdarzenie z fragmentów', () => {
  const p = new ParserSse();
  assert.deepEqual(p.wczytaj('id: 7\nevent: chat.ch'), []);
  const z = p.wczytaj('unk\ndata: {"a":1}\n\n');
  assert.deepEqual(z, [{ id: '7', zdarzenie: 'chat.chunk', dane: '{"a":1}' }]);
});

test('parser SSE pomija komentarze (heartbeat) i obsługuje CRLF', () => {
  const p = new ParserSse();
  const z = p.wczytaj(': heartbeat\r\n\r\nevent: x\r\ndata: 1\r\n\r\n');
  assert.equal(z.length, 1);
  assert.equal(z[0]!.zdarzenie, 'x');
  assert.equal(z[0]!.dane, '1');
});

test('parser SSE łączy wiele wierszy data i zwraca kilka zdarzeń naraz', () => {
  const p = new ParserSse();
  const z = p.wczytaj('data: a\ndata: b\n\ndata: c\n\n');
  assert.deepEqual(z.map((e) => e.dane), ['a\nb', 'c']);
  assert.equal(z[0]!.zdarzenie, 'message');
});
