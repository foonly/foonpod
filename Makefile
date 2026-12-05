VERSION := $(shell sed -n 's/.*"version"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p' version.json)
LDFLAGS := -s -w -X github.com/foonpod/foonpod/server/internal/version.Version=$(VERSION)

.PHONY: build build-web build-server build-android test dev-server dev-web release clean

build-web:
	cd web && pnpm build
	rm -rf server/internal/webui/dist/*
	cp -r web/dist/* server/internal/webui/dist/

build-server:
	mkdir -p bin
	cd server && CGO_ENABLED=0 go build -trimpath -ldflags="$(LDFLAGS)" -o ../bin/foonpod ./cmd/foonpod

build-android:
	mkdir -p bin
	docker build --build-arg FOONPOD_VERSION=$(VERSION) --target export --output type=local,dest=bin -f android/Dockerfile android

build: build-web build-server

test:
	cd server && go test -v ./...
	cd web && pnpm typecheck

release:
	foonver auto --push

dev-server:
	cd server && FOONPOD_ADDR=:8080 go run -ldflags="$(LDFLAGS)" ./cmd/foonpod

dev-web:
	cd web && pnpm dev

clean:
	rm -rf bin web/dist server/internal/webui/dist/*
	touch server/internal/webui/dist/.gitkeep
