# Architecture for Embeddable Web Chat Widget

## Context and Decision
We need an embeddable floating assistant chat bot that can be easily added to any Bangkok University web page. 

We decided to build the frontend as a self-contained Vanilla JavaScript bundle encapsulated with Shadow DOM, communicating with the Express backend via Server-Sent Events (SSE) over HTTP POST, and permitting Guest Sessions by default with domain allowlisting (`*.bu.ac.th`).

## Why
1. **Shadow DOM encapsulation**: Prevents CSS and DOM collisions with parent web pages, ensuring consistent appearance regardless of CMS or CSS frameworks used across university websites.
2. **Server-Sent Events (SSE)**: Provides real-time streaming text (typewriter effect) without the overhead or connection management complexity of full-duplex WebSockets behind reverse proxies.
3. **Guest Session by default**: Eliminates user friction for prospective students, guests, and campus visitors while preserving conversation continuity across page navigation via `localStorage`.
4. **Origin allowlist & Rate limiting**: Protects AI Gateway quota and backend resources from unauthorized third-party site embedding and automated abuse.
