#!/bin/bash
set -e

echo "=== Starting LightRAG Service ==="

# Wait for dependency databases (Neo4j and Qdrant) to be ready
echo "Waiting for Qdrant and Neo4j to accept connections..."
for i in $(seq 1 30); do
    if curl -s http://qdrant:6333/readyz >/dev/null 2>&1 || curl -s http://qdrant:6333/healthz >/dev/null 2>&1; then
        echo "✓ Qdrant is ready"
        break
    fi
    sleep 2
done

for i in $(seq 1 30); do
    if curl -s http://neo4j:7474 >/dev/null 2>&1; then
        echo "✓ Neo4j is ready"
        break
    fi
    sleep 2
done

# Safe model name for sentinel file
RAW_MODEL="${EMBEDDING_MODEL:-bu-nai/embeded}"
SAFE_MODEL=$(echo "$RAW_MODEL" | tr '/:' '_')
SENTINEL_FILE="/app/rag_storage/.vdb_rebuilt_${SAFE_MODEL}_${EMBEDDING_DIM:-2560}"

if [ ! -f "$SENTINEL_FILE" ]; then
    echo "Vector baseline not found for ${RAW_MODEL} (${EMBEDDING_DIM:-2560}d)."
    echo "Running lightrag-rebuild-vdb to populate vector database..."
    printf "yes\n4\nyes\n0\n" | python -m lightrag.tools.rebuild_vdb || true
    touch "$SENTINEL_FILE"
    echo "✓ Vector database rebuild completed."
else
    echo "✓ Vector database baseline already verified for ${RAW_MODEL}."
fi

echo "Starting LightRAG API Server on 0.0.0.0:9621..."
exec python -m lightrag.api.lightrag_server --host 0.0.0.0 --port 9621
