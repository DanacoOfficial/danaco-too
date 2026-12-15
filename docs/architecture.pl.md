# Danaco Too: Przegląd architektury

Schemat pokazuje główne części produktu i kierunek żądań. Pomija hosty, adresy i szczegóły realizacji. Opis części zawiera [wersja angielska](architecture.md).

```mermaid
flowchart LR
    U([Użytkownik])
    C0["Klienty"]
    C1["Rdzeń"]
    C2["Worker"]
    C3["Dane"]
    U --> C0
    C0 --> C1
    C0 --> C2
    C0 --> C3
```

Części produktu:

- Klienty
- Rdzeń
- Worker
- Dane
