# syntax=docker/dockerfile:1
#
# The Graveyard Shift crew: Node 22 + Omega + Tirion CLI + git + gh, on Linux.
# Why a container: Omega's CI tests Linux only, and the target fork's npm install
# and tests (untrusted code) run here instead of on the laptop.

FROM node:22.23-bookworm-slim

# procps gives pkill, which the chaos script uses to SIGKILL the crew.
RUN apt-get update \
 && apt-get install -y --no-install-recommends ca-certificates curl git gh procps \
 && rm -rf /var/lib/apt/lists/*

# Pin Tirion once you know a good version: docker compose build --build-arg TIRION_VERSION=x.y.z
ARG TIRION_VERSION=

USER node
ENV HOME=/home/node \
    PATH=/home/node/.local/bin:$PATH \
    TIRION_HOME=/home/node/.tirion

# The official installer, CLI only (no desktop app, no shell profile edits).
RUN set -eu; \
    if [ -n "$TIRION_VERSION" ]; then v="--version $TIRION_VERSION"; else v=""; fi; \
    curl -fsSL https://raw.githubusercontent.com/tirioncode/tirion/main/install.sh \
      | sh -s -- --no-app --no-shell-update $v; \
    tirion --version

# Folders the volumes mount over, created here so they belong to the node user.
RUN mkdir -p /home/node/.tirion/config /home/node/app/runs /home/node/app/state /home/node/work

WORKDIR /home/node/app
COPY --chown=node:node package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts && npm cache clean --force
COPY --chown=node:node . .

# Node runs TypeScript directly (type stripping, Node 22.18+).
CMD ["node", "src/night-manager.ts"]
