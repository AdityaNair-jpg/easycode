# Production Dockerfiles

Checked in December 2026. Follow the version the project asks for (`engines`, `.nvmrc`, `.python-version`). Otherwise Node 26 is the current LTS.

- The server must listen on `0.0.0.0` and on `PORT`. Listening on `localhost` is the most common reason a container works but can't be reached.
- Run as a user other than root, and start the program directly instead of through `npm start`, so it receives the stop signal.
- Build for the machine it will run on: `docker build --platform linux/amd64 -t APP:COMMIT .` for most platforms. "exec format error" means the wrong platform.
- Never copy `.env` into an image or pass secrets as build arguments. They stay readable in its layers.

Adjust paths, ports and commands to the project. In a monorepo, build from the root so workspace packages and the lockfile are available.

## Node

```dockerfile
FROM node:26-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build && npm prune --omit=dev

FROM node:26-slim
ENV NODE_ENV=production
WORKDIR /app
COPY --from=build --chown=node:node /app/package.json ./
COPY --from=build --chown=node:node /app/node_modules ./node_modules
COPY --from=build --chown=node:node /app/dist ./dist
USER node
EXPOSE 3000
CMD ["node", "dist/index.js"]
```

Corepack isn't included from Node 25 on. For pnpm add `RUN npm install -g pnpm@VERSION`, with the version from `packageManager`.

Next.js: set `output: "standalone"` in its config, then copy `.next/standalone`, `.next/static` (to `.next/static`) and `public`, and run `node server.js` with `HOSTNAME=0.0.0.0`.

## Bun

```dockerfile
FROM oven/bun:1-slim AS deps
WORKDIR /app
COPY package.json bun.lock ./
RUN bun install --frozen-lockfile --production

FROM oven/bun:1-slim
ENV NODE_ENV=production
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY . .
USER bun
EXPOSE 3000
ENTRYPOINT ["bun", "run", "src/index.ts"]
```

## Python

```dockerfile
FROM ghcr.io/astral-sh/uv:0.14.0 AS uv
FROM python:3.14-slim AS build
COPY --from=uv /uv /bin/uv
ENV UV_COMPILE_BYTECODE=1 UV_LINK_MODE=copy UV_PYTHON_DOWNLOADS=0 UV_NO_DEV=1
WORKDIR /app
COPY pyproject.toml uv.lock ./
RUN uv sync --locked --no-install-project
COPY . .
RUN uv sync --locked --no-editable

FROM python:3.14-slim
RUN useradd --system --uid 10001 --no-create-home app
WORKDIR /app
COPY --from=build --chown=app /app /app
ENV PATH="/app/.venv/bin:$PATH" PYTHONUNBUFFERED=1
USER app
EXPOSE 8000
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000"]
```

With only a requirements.txt, use `pip install --no-cache-dir -r requirements.txt` in one `python:3.14-slim` stage instead of uv.

## .dockerignore

```
.git
node_modules
.venv
__pycache__
dist
.next
coverage
.env
.env.*
*.pem
.terraform
*.tfstate*
*.tfvars
tfplan
.vercel
Dockerfile*
.dockerignore
```

## Check it

Ask to run it locally before deploying: `docker run --rm -d -p 3000:3000 --name APP-check APP:COMMIT`, then monitorDeployment with service `http` on `http://localhost:3000`, then `docker logs APP-check` and `docker stop APP-check`.
