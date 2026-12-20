# ---- build: a static binary ----
FROM golang:1.26-alpine AS build
WORKDIR /src
COPY go.mod go.sum ./
RUN go mod download
COPY . .
RUN CGO_ENABLED=0 go build -trimpath -ldflags="-s -w" -o /out/opensearch ./cmd/opensearch

# ---- run: distroless (CA certificates, no shell), as non-root ----
FROM gcr.io/distroless/static-debian12:nonroot
COPY --from=build /out/opensearch /opensearch
EXPOSE 8000
USER nonroot:nonroot
ENTRYPOINT ["/opensearch"]
