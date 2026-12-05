# Stage 1: Build Web PWA
FROM node:22-alpine AS web-builder
RUN corepack enable
WORKDIR /src/web
COPY web/package.json web/pnpm-lock.yaml* web/pnpm-workspace.yaml ./
RUN pnpm install --frozen-lockfile || pnpm install
COPY web/ ./
RUN pnpm build

# Stage 2: Build Go Server with embedded Web PWA
FROM golang:1.27-alpine AS go-builder
WORKDIR /src/server
COPY version.json /src/version.json
COPY server/go.mod server/go.sum ./
RUN go mod download
COPY server/ ./
COPY --from=web-builder /src/web/dist ./internal/webui/dist
RUN VERSION=$(sed -n 's/.*"version"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p' /src/version.json) && \
    CGO_ENABLED=0 GOOS=linux go build -trimpath -ldflags="-s -w -X github.com/foonpod/foonpod/server/internal/version.Version=${VERSION}" -o /out/foonpod ./cmd/foonpod

# Stage 3: Minimal runtime image
FROM alpine:3.21
RUN apk add --no-cache ca-certificates tzdata
WORKDIR /data
COPY --from=go-builder /out/foonpod /usr/local/bin/foonpod
ENV FOONPOD_ADDR=:8080 \
    FOONPOD_DB_PATH=/data/foonpod.db
EXPOSE 8080
VOLUME ["/data"]
ENTRYPOINT ["/usr/local/bin/foonpod"]
