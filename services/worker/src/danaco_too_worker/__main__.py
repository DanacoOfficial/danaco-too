# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
#
# Module:           services/worker/src/danaco_too_worker/__main__.py
# Responsibility:   Implements __main__.
# Dependencies:     none
# Author:           Danaco Official
# Version:          1.0.0, 2026-12-05
# License:          see the LICENSE file or https://www.danaco-group.pl
"""Punkt wejścia: python -m danaco_too_worker. Kontrakt jednostki systemd w README.md tego katalogu."""

from __future__ import annotations

import asyncio
import sys

import asyncpg
from danaco_too.config import ConfigError, load_config
from danaco_too.db import init_connections
from danaco_too.logs import configure_logging

from .daemon import DaemonFailure, attach_signals, run


async def _main() -> int:
    try:
        configuration = load_config(component="worker")
    except ConfigError as error:
        print(f"worker: {error}", file=sys.stderr)
        return 1
    configure_logging(configuration.log_level)
    args = configuration.pg_connection()
    pool = await asyncpg.create_pool(min_size=1, max_size=configuration.worker_pool_max, init=init_connections, **args)
    stop = asyncio.Event()
    attach_signals(stop)
    try:
        await run(pool, configuration, stop)
    except DaemonFailure as error:
        # kod ≠ 0: systemd (Restart=on-failure) uruchomi usługę ponownie; w komunikacie tylko nazwy zadań i klasy błędów
        print(f"worker: awaria zadania roboczego ({error})", file=sys.stderr)
        return 1
    finally:
        try:
            await asyncio.wait_for(pool.close(), timeout=configuration.worker_pool_close_timeout_s)
        except TimeoutError:
            pool.terminate()
    return 0


def main() -> int:
    return asyncio.run(_main())


if __name__ == "__main__":
    raise SystemExit(main())

# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# Support: support@danaco-group.pl
