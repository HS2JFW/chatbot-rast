FROM python:3.11-slim

WORKDIR /app

# Install required system packages
RUN apt-get update && apt-get install -y --no-install-recommends git curl unzip && rm -rf /var/lib/apt/lists/*

# Install bun (required for LightRAG UI)
RUN curl -fsSL https://bun.sh/install | bash
ENV PATH="/root/.bun/bin:$PATH"

# Shallow clone LightRAG repository (saves download time and disk space)
RUN git clone --depth 1 https://github.com/HKUDS/LightRAG.git .

# Build WebUI frontend
WORKDIR /app/lightrag_webui
COPY custom_ui/SiteHeader.tsx /app/lightrag_webui/src/features/SiteHeader.tsx
COPY custom_ui/LoginPage.tsx /app/lightrag_webui/src/features/LoginPage.tsx
RUN bun install && bun run build && rm -rf node_modules /root/.bun/install/cache

# Install Python backend using uv + PyTorch CPU (saves > 2.3 GB of CUDA wheel downloads)
WORKDIR /app
RUN pip install --no-cache-dir uv && \
    uv pip install --system --extra-index-url https://download.pytorch.org/whl/cpu -e ".[api]"

EXPOSE 9621

ENV HOST=0.0.0.0
ENV PORT=9621
ENV WORKSPACE=lightrag_data

COPY start.sh /app/start.sh
RUN chmod +x /app/start.sh

CMD ["/app/start.sh"]
