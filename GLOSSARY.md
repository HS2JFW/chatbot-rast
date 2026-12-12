# Chat.RAST

Operations and architecture context for deploying and running the RAST AI knowledge management and chat platform at `https://chat.rast.or.th` on Coolify.

## Language

**Chat.RAST**:
The Coolify project and production deployment serving the RAST knowledge management and AI chat platform at `https://chat.rast.or.th`.
_Avoid_: kmbot, linemcp, BU KM

**KM Bot Stack**:
The 7-service Docker Compose application (`bot`, `lightrag`, `neo4j`, `qdrant`, `mongodb`, `caddy`, `open-webui`) forked from `https://git.bu.ac.th/pornchai.s/kmbot.git` into `https://github.com/HS2JFW/chatbot-rast`.
_Avoid_: bot app, chat container, upstream repo

**Chat.RAST Repository**:
This repository (`d:\chat.rast.or.th` / `HS2JFW/chatbot-rast`), containing the forked **KM Bot Stack** source code, RAST customizations, domain glossary, and architecture decisions.
_Avoid_: ops-only repo, code mirror

**LiteLLM Gateway**:
The shared LLM proxy service on Coolify (`https://llm.addpay.in.th/v1`) used by **Chat.RAST** for chat completions and text embeddings.
_Avoid_: AI gateway, OpenAI proxy, bu-ai

**Local Admin**:
The emergency/Phase 1 administrator account (`ADMIN_EMAILS` + `LOCAL_ADMIN_PASSWORD`) stored in Coolify environment variables for accessing `/manage` without external SSO.
_Avoid_: root user, superuser, Keycloak admin
