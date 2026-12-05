# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
#
# Module:           services/core/src/danaco_too/__main__.py
# Responsibility:   Implements __main__.
# Dependencies:     none
# Author:           Danaco Official
# Version:          1.0.0
# License:          see the LICENSE file or https://www.danaco-group.pl
"""Uruchomienie rdzenia: python -m danaco_too (host i port z konfiguracji, domyślnie 127.0.0.1:18481)."""

from __future__ import annotations

import logging

import uvicorn

from .application import create_app
from .config import load_config
from .logs import configure_logging
from .version import VERSION, hash_git


def main() -> None:
    configuration = load_config()
    configure_logging(configuration.log_level)
    if configuration.unknown_variables:
        logging.getLogger("danaco_too").warning("nieznane zmienne środowiska", extra={"names": list(configuration.unknown_variables)})
    logging.getLogger("danaco_too").info(
        "start rdzenia", extra={"version": VERSION, "sha": hash_git(), "port": configuration.port}
    )
    uvicorn.run(
        create_app(configuration),
        host=configuration.host,
        port=configuration.port,
        log_config=None,
        access_log=False,  # Dziennik dostępu uvicorn zapisywałby query string (na przykład treść zapytania do pamięci).
        ws_ping_interval=configuration.ws_ping_interval_s,  # Heartbeat protokołu WebSocket wynika z decyzji „Kanał: WebSocket + SSE/HTTP”.
        ws_ping_timeout=configuration.ws_ping_timeout_s,
    )


if __name__ == "__main__":
    main()

# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# Support: support@danaco-group.pl
