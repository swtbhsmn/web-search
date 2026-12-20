// Command opensearch serves a web search API for AI agents, backed by SearXNG.
package main

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"

	"opensearch/internal/api"
	"opensearch/internal/config"
	"opensearch/internal/store"
)

func main() {
	log := slog.New(slog.NewJSONHandler(os.Stdout, &slog.HandlerOptions{Level: slog.LevelInfo}))
	if err := run(log); err != nil {
		log.Error("fatal", "err", err)
		os.Exit(1)
	}
}

func run(log *slog.Logger) error {
	cfg, err := config.Load()
	if err != nil {
		return err
	}

	// Lifecycle: listening -> draining (on SIGINT/SIGTERM) -> stopped.
	// Each request is capped at RequestTimeout, so the write timeout and the
	// draining deadline are set just above it: an in-flight request always
	// finishes (or times out by itself) before the server gives up on it.
	writeTimeout := cfg.RequestTimeout + 15*time.Second
	drainTimeout := cfg.RequestTimeout + 10*time.Second

	var db *store.Store
	if cfg.DatabaseURL != "" {
		ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
		db, err = store.Open(ctx, cfg.DatabaseURL)
		cancel()
		if err != nil {
			return err
		}
		defer db.Close()
	}

	srv := &http.Server{
		Addr:              cfg.Bind,
		Handler:           api.New(cfg, log, db).Handler(),
		ReadHeaderTimeout: 10 * time.Second,
		ReadTimeout:       30 * time.Second,
		WriteTimeout:      writeTimeout,
		IdleTimeout:       120 * time.Second,
		MaxHeaderBytes:    64 << 10,
	}

	ctx, stop := signal.NotifyContext(context.Background(), syscall.SIGINT, syscall.SIGTERM)
	defer stop()

	errc := make(chan error, 1)
	go func() {
		log.Info("listening", "addr", cfg.Bind, "searxng", cfg.SearxngURL,
			"api_keys", len(cfg.APIKeys), "rate_limit_per_min", cfg.RateLimit,
			"allow_private_urls", cfg.AllowPrivateURLs, "accounts", db != nil,
			"web_ui", cfg.WebDir != "", "llm", cfg.LLMModel != "" && cfg.LLMBaseURL != "")
		errc <- srv.ListenAndServe()
	}()

	select {
	case err := <-errc:
		if !errors.Is(err, http.ErrServerClosed) {
			return fmt.Errorf("listen: %w", err)
		}
	case <-ctx.Done():
		log.Info("shutting down", "drain_timeout", drainTimeout.String())
		shutdownCtx, cancel := context.WithTimeout(context.Background(), drainTimeout)
		defer cancel()
		if err := srv.Shutdown(shutdownCtx); err != nil {
			return fmt.Errorf("shutdown: %w", err)
		}
	}
	return nil
}
