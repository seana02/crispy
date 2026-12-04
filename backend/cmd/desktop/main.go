//go:build wails

// Desktop entry point for the Wails standalone application.
//
// Prerequisites:
//   - Install Wails CLI: go install github.com/wailsapp/wails/v2/cmd/wails@latest
//   - Add Wails to go.mod: go get github.com/wailsapp/wails/v2
//   - Place frontend build output at frontend/dist/ (run: cd frontend && npm run build)
//   - From this directory, run: wails build
//
// The frontend is the same SolidJS app as web mode — Wails embeds the
// frontend/dist/ directory as a static webview. The frontend's API layer
// is swapped from HTTP fetch calls to the Wails-generated JS bindings,
// which call directly into the Go service layer.
package main

import (
	"embed"
	"log/slog"
	"os"

	"github.com/crispy/backend/internal/app"
	"github.com/wailsapp/wails/v2"
	"github.com/wailsapp/wails/v2/pkg/options"
	"github.com/wailsapp/wails/v2/pkg/options/assetserver"
)

//go:embed all:dist
var assets embed.FS

func main() {
	// Configure logging
	logLevel := slog.LevelInfo
	if os.Getenv("LOG_LEVEL") == "debug" {
		logLevel = slog.LevelDebug
	}
	handler := slog.NewTextHandler(os.Stdout, &slog.HandlerOptions{Level: logLevel})
	slog.SetDefault(slog.New(handler))

	// Database setup
	dbPath := os.Getenv("DB_PATH")
	if dbPath == "" {
		userConfigDir, err := os.UserConfigDir()
		if err != nil {
			userConfigDir = "."
		}
		dbPath = userConfigDir + "/crispy/crispy.db"
		if err := os.MkdirAll(userConfigDir+"/crispy", 0755); err != nil {
			slog.Warn("failed to create config directory, using current dir", "error", err)
			dbPath = "crispy.db"
		}
	}

	mux, db, err := app.New(dbPath)
	if err != nil {
		slog.Error("startup failed", "error", err)
		os.Exit(1)
	}
	defer db.Close()

	if err := wails.Run(&options.App{
		Title:       "Crispy",
		Width:       1280,
		Height:      800,
		AssetServer: &assetserver.Options{Assets: assets, Handler: mux},
	}); err != nil {
		slog.Error("wails run error", "error", err)
		os.Exit(1)
	}
}
