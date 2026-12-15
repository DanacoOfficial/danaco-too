# Danaco Too: Architecture overview

The diagram shows the main parts of the product and the direction of requests. It omits hosts, addresses and implementation details.

```mermaid
flowchart LR
    U([User])
    C0["Clients<br/><small>Android, Windows, web, browser extension</small>"]
    C1["Core<br/><small>API, real-time channel, autonomy policy</small>"]
    C2["Worker<br/><small>task execution</small>"]
    C3["Store<br/><small>memory and audit log</small>"]
    U --> C0
    C0 --> C1
    C0 --> C2
    C0 --> C3
```

| Part | Role |
|---|---|
| Clients | Android, Windows, web, browser extension |
| Core | API, real-time channel, autonomy policy |
| Worker | task execution |
| Store | memory and audit log |
