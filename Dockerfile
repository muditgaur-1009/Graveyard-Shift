# syntax=docker/dockerfile:1
#
# The Night Freight crew: Node 22 + Omega + Tirion CLI + git + gh, on Linux.
# Why a container: Omega's CI tests Linux only, and the target fork's npm install
# and tests (untrusted code) run here instead of on the laptop.

FROM node:22.23-bookworm-slim

# procps gives pkill, which the chaos script uses to SIGKILL the crew.
RUN apt-get update \
 && apt-get install -y --no-install-recommends ca-certificates curl git gh procps \
 && rm -rf /var/lib/apt/lists/*

# The version of the official 6-hour run. Another one: docker compose build --build-arg TIRION_VERSION=x.y.z
ARG TIRION_VERSION=0.5.0.983

USER node
ENV HOME=/home/node \
    PATH=/home/node/.local/bin:$PATH \
    TIRION_HOME=/home/node/.tirion

# The official installer, pinned to one commit and checked, CLI only (no desktop app, no shell profile edits).
RUN set -eu; \
    if [ -n "$TIRION_VERSION" ]; then v="--version $TIRION_VERSION"; else v=""; fi; \
    curl --proto '=https' --tlsv1.2 -fsSL -o /tmp/install.sh https://raw.githubusercontent.com/tirioncode/tirion/b444b88eeaa0f5767c575011a77dfcdf78b6b376/install.sh; \
    echo "a23306f3cc679eca5a225a3b2da5a92ebcfccba6db4b08c02101a98c74ad34fb  /tmp/install.sh" | sha256sum -c -; \
    sh /tmp/install.sh --no-app --no-shell-update $v; \
    rm /tmp/install.sh; \
    tirion --version

# Folders the volumes mount over, created here so they belong to the node user.
RUN mkdir -p /home/node/.tirion/config /home/node/app/runs /home/node/app/state /home/node/work

WORKDIR /home/node/app
COPY --chown=node:node package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts && npm cache clean --force
# Owned by root, so nothing the crew runs (such as the fork's tests) can change the crew.
COPY src ./src
COPY scripts/container-start.ts scripts/docker-entrypoint.sh ./scripts/
COPY config/tirion/user-settings.example.toml ./config/tirion/
COPY --chown=node:node policy.yaml ./

# Node runs TypeScript directly (type stripping, Node 22.18+).
CMD ["node", "src/night-manager.ts"]
