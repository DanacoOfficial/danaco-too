[← Danaco Too](../README.pl.md) · [English](security.md)

# Bezpieczeństwo

Dostęp mają tylko urządzenia, które dopuścisz.

| | |
|---|---|
| **Klucz zamiast hasła** | Każde urządzenie podpisuje żądania własnym kluczem, który nigdy go nie opuszcza. Dostęp można odwołać w każdej chwili. |
| **Zgoda** | Działania krytyczne, na przykład dodanie nowego dostępu, zawsze wymagają potwierdzenia na urządzeniu. |
| **Treść to dane** | Tekst stron i wiadomości nigdy nie jest traktowany jak polecenie. |
| **Szyfrowanie** | Połączenia działają wyłącznie przez HTTPS. Zapisane poświadczenia są szyfrowane i nie wracają na ekran. |
| **Dziennik** | Pokazuje, co asystent zrobił, kiedy i na czyje polecenie. Wpisy łączą skróty, więc późniejszą zmianę da się wykryć. |
| **Podpisane wydania** | Każdy plik ma sumę SHA-256 i podpis minisign. [Sprawdź plik](https://too.danaco-group.pl/pobierz/weryfikacja/index.html) |

**Zgubiony telefon?** Odwołaj go z innego urządzenia. Jego klucz od razu przestaje działać, a pozostałe urządzenia pracują dalej.

Podatności zgłasza się poufnie: zobacz [politykę bezpieczeństwa](../SECURITY.md).
