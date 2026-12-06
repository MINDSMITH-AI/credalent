# The AI service image (AIV-P2-068, ADR-015). Its own build context: docker build apps/backend/ai-service
# Dependencies come from uv.lock only (--locked); no dev tools in the image; runs as a non-root user.
FROM ghcr.io/astral-sh/uv:0.13.13@sha256:b22461f453ec935bce4a4c3f81f6a0b108868936a28d19ba268187a561bb27af AS uv

FROM python:3.14-slim@sha256:f57c4c23b985d95deea5bc5249e2f9c8a512b4cc9d5d3fd31900cbd2f5f0a604
# Links the new ghcr.io package to this repository on its first push, so deploy-dev's GITHUB_TOKEN may write to it;
# without it ghcr.io creates an unlinked package and refuses the manifest ("denied").
LABEL org.opencontainers.image.source="https://github.com/MINDSMITH-AI/credalent"
COPY --from=uv /uv /usr/local/bin/uv
WORKDIR /app
ENV UV_COMPILE_BYTECODE=1 UV_LINK_MODE=copy UV_NO_CACHE=1 PATH="/app/.venv/bin:$PATH"
COPY pyproject.toml uv.lock ./
RUN uv sync --locked --no-dev --no-install-project
COPY contract ./contract
COPY src ./src
RUN uv sync --locked --no-dev && useradd --system --uid 10001 service
USER service
EXPOSE 8080
# No access log: the task log is the record, and an access line adds nothing it lacks.
CMD ["uvicorn", "--factory", "ai_service.app:app_from_env", "--host", "0.0.0.0", "--port", "8080", "--no-access-log"]
