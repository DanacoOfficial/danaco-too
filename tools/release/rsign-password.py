#!/usr/bin/env python3
# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
#
# Module:           tools/release/rsign-password.py
# Responsibility:   Implements rsign-password.
# Dependencies:     none
# Author:           Danaco Official
# Version:          1.0.0, 2026-12-05
# License:          see the LICENSE file or https://www.danaco-group.pl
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
    file, count = sys.argv[1], int(sys.argv[2])
    command = sys.argv[sys.argv.index("--") + 1:]
    with open(file, encoding="utf-8") as f:
        password = f.read().strip()
    pid, fd = pty.fork()
    if pid == 0:
        os.execvp(command[0], command)
    provided = 0
    buffer = b""
    while True:
        try:
            data = os.read(fd, 4096)
        except OSError:
            break
        if not data:
            break
        buffer += data
        if provided < count and b"assword" in buffer[-80:]:
            os.write(fd, (password + "\n").encode())
            provided += 1
            buffer = b""
    _, status = os.waitpid(pid, 0)
    return os.waitstatus_to_exitcode(status)


if __name__ == "__main__":
    sys.exit(main())

# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# Support: support@danaco-group.pl
