.PHONY: build build-web build-server build-android test dev-server dev-web clean

build-web:
	cd web && pnpm build
	rm -rf server/internal/webui/dist/*
	cp -r web/dist/* server/internal/webui/dist/

build-server:
	mkdir -p bin
	cd server && CGO_ENABLED=0 go build -trimpath -ldflags="-s -w" -o ../bin/foonpod ./cmd/foonpod

build-android:
	mkdir -p bin
	docker build --target export --output type=local,dest=bin -f android/Dockerfile android

build: build-web build-server

test:
	cd server && go test -v ./...
	cd web && pnpm typecheck

dev-server:
	cd server && FOONPOD_ADDR=:8080 go run ./cmd/foonpod

dev-web:
	cd web && pnpm dev

clean:
	rm -rf bin web/dist server/internal/webui/dist/*
	touch server/internal/webui/dist/.gitkeep
