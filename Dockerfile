# syntax=docker/dockerfile:1
#
# Praxam — Bun-first production image.
#
# Why Bun:
#   - bun install is the package manager (bun.lock is the single lockfile)
#   - the standalone Next server runs under the Bun runtime (`bun server.js`),
#     which is already what `npm start` / `bun run start` did in 0.4
#
# Why debian-based (oven/bun:1-debian) and not the slim alpine variant:
#   - Python wheels for numpy/scipy/pandas/matplotlib are manylinux-only;
#     musl builds are slow to install and often missing.
FROM oven/bun:1-debian AS base
WORKDIR /app

# ── Python + scientific stack ────────────────────────────────────────────────
# bookworm pip is PEP 668 "externally-managed"; --break-system-packages is
# required for a plain container install (the 0.4 Dockerfile silently broke
# on this for node:20-slim/bookworm images).
RUN apt-get update && apt-get install -y --no-install-recommends \
    python3 python3-pip python3-venv \
    && rm -rf /var/lib/apt/lists/*
RUN python3 -m pip install --no-cache-dir --break-system-packages \
    matplotlib numpy scipy pandas \
    mpld3 \
    openpyxl \
    pyarrow

# ── Node deps (bun) ──────────────────────────────────────────────────────────
COPY package.json bun.lock ./
RUN bun install --frozen-lockfile

# ── Source + build ───────────────────────────────────────────────────────────
COPY . .
# Build args from docker-compose (see the `args:` block there): Next.js
# inlines NEXT_PUBLIC_* into the client bundle during `bun run build`, so
# they must be present in the build stage's environment BEFORE the build
# — runtime `environment` entries on the finished image are inert for the
# client code and for the 29 statically pre-rendered pages. Defaults live
# in docker-compose.yml; unset args simply keep src/lib/config.ts's
# built-in fallbacks.
ARG NEXT_PUBLIC_APP_NAME
ARG NEXT_PUBLIC_APP_TAGLINE
ARG NEXT_PUBLIC_SCRIPTS_DIR
RUN bun run build

# Run as a non-root user (the run API spawns user code).
RUN useradd -m -u 10001 praxam || adduser -D -u 10001 praxam
USER praxam
EXPOSE 3333
# The standalone Next server defaults to port 3000 when PORT is unset —
# pin it to 3333 so the container listens exactly where docker-compose's
# `127.0.0.1:3333:3333` mapping (and the app-wide port rule) expects.
ENV PORT=3333
CMD ["bun", ".next/standalone/server.js"]

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s CMD wget -qO- http://127.0.0.1:3333/api/health || exit 1
