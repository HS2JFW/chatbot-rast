# Route LLM via Coolify LiteLLM and defer SSO in Phase 1

**Chat.RAST** overrides the upstream `bu.ac.th` defaults by routing both chat and LightRAG embeddings through the shared **LiteLLM Gateway** (`https://llm.addpay.in.th/v1`), and launches Phase 1 with **Local Admin** plus Open WebUI native signup instead of integrating Authentik OIDC (`https://auth.addpay.in.th`).

## Considered Options

- **LiteLLM + Local Auth in Phase 1 (chosen)**: Reuses existing Coolify LLM infrastructure (`gpt-4o-mini`, `text-embedding-3-small`) and unblocks immediate deployment without OIDC client provisioning.
- **Authentik OIDC from Day 1**: Provides unified SSO across RAST/AddPay services, but adds initial setup coupling and delays launch.

## Consequences

- Enabling Authentik OIDC in a later phase will require migrating or merging existing Open WebUI user accounts by email (`OAUTH_MERGE_ACCOUNTS_BY_EMAIL=true`).
