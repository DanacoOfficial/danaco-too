#!/usr/bin/env python3
# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
"""Uruchamia `rsign` (minisign) w pseudoterminalu i podaje hasło klucza z pliku.

`rsign` pyta o hasło wyłącznie na terminalu, a skrypty wydań działają bez terminala.
Hasło jest czytane z pliku i trafia tylko do pseudoterminala potomka; nigdy na ekran ani do dziennika.

Użycie: rsign-password.py PLIK_HASLA LICZBA_PODAN -- rsign argumenty...
LICZBA_PODAN: 1 przy podpisie, 2 przy generowaniu klucza (hasło i powtórzenie).
"""
import os
import pty
import sys


def main() -> int:
    if "--" not in sys.argv or len(sys.argv) < 5:
        print(__doc__, file=sys.stderr)
        return 2
    plik, ile = sys.argv[1], int(sys.argv[2])
    polecenie = sys.argv[sys.argv.index("--") + 1:]
    with open(plik, encoding="utf-8") as f:
        haslo = f.read().strip()
    pid, fd = pty.fork()
    if pid == 0:
        os.execvp(polecenie[0], polecenie)
    podano = 0
    bufor = b""
    while True:
        try:
            dane = os.read(fd, 4096)
        except OSError:
            break
        if not dane:
            break
        bufor += dane
        if podano < ile and b"assword" in bufor[-80:]:
            os.write(fd, (haslo + "\n").encode())
            podano += 1
            bufor = b""
    _, status = os.waitpid(pid, 0)
    return os.waitstatus_to_exitcode(status)


if __name__ == "__main__":
    sys.exit(main())
