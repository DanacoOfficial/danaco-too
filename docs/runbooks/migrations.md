<!-- Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved. -->
<!-- Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl -->
<!-- https://github.com/DanacoOfficial | support@danaco-group.pl -->
<!-- -->
<!-- Module:           docs/runbooks/migrations.md -->
<!-- Responsibility:   Documents migrations.md. -->
<!-- Dependencies:     none -->
<!-- Author:           Danaco Official -->
<!-- Version:          1.0.0, 2026-12-05 -->
<!-- License:          see the LICENSE file or https://www.danaco-group.pl -->

# Migracje bazy: niezmienność i sumy kontrolne

Migracje `databases/migrations/NNN_opis.sql` (i pliki powrotu `NNN_opis.down.sql`) są stosowane programem `python -m danaco_too.migrate up`.
W tabeli `schema_migrations` każda zastosowana migracja ma wersję i sumę kontrolną SHA-256 tekstu pliku (UTF-8, przed podstawieniem znaczników
`{{VECTOR_DIM}}` i `{{DEFAULT_AUTONOMY}}`). Program porównuje sumę pliku z zapisaną w bazie; różnica przerywa wdrożenie komunikatem
„Migracja NNN_opis została zmieniona po zastosowaniu (inna suma kontrolna)”, a `danaco-release` przywraca poprzednie wydanie.

## Zasady

- Zastosowana migracja jest niezmienna co do bajtu. Zmiana schematu to nowa migracja z kolejnym numerem.
- Pliki w `databases/migrations/` nie mają nagłówka ani stopki producenta. Katalog `databases/migrations/**` jest w polu `header_exempt` pliku
  `.github/project-standard.json`, więc `tools/standard/add-headers.py` i kontrola `headers.required` pomijają go. Powód: dopisanie nagłówka zmienia sumę
  kontrolną zastosowanej migracji (stało się to w commicie 4d1c93f i zatrzymało wdrożenie na staging).
- Wykaz sum leży w `databases/migrations/checksums.tsv` (wiersz: nazwa pliku, tabulator, SHA-256). Nową migrację i jej plik powrotu dopisuje się
  wierszami na końcu wykazu; istniejących wierszy się nie zmienia.

## Kontrola

Test `services/core/tests/test_migration_checksums.py` (drabina `tools/ladder.sh fast`) oblewa się, gdy plik migracji różni się od wykazu, gdy plik nie ma
wiersza w wykazie albo wiersz nie ma pliku. Suma nowej migracji:

```text
python3 -c "import hashlib,sys; print(hashlib.sha256(open(sys.argv[1], encoding='utf-8').read().encode('utf-8')).hexdigest())" databases/migrations/NNN_opis.sql
```

Sumy zapisane w bazach: `SELECT version, checksum FROM schema_migrations ORDER BY version` (rola `too_app`, gniazdo w `data/<etap>/server/databases/run`).

<!-- Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved. -->
<!-- Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl -->
<!-- Support: support@danaco-group.pl -->
