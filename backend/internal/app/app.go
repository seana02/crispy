package app

import (
	"database/sql"
	"fmt"
	"log/slog"
	"net/http"
	"time"

	"github.com/crispy/backend/internal/dal"
	"github.com/crispy/backend/internal/service"
	"github.com/crispy/backend/internal/transport/rest"
	_ "github.com/mattn/go-sqlite3"
	"github.com/pressly/goose/v3"
)

// New opens and migrates the database, wires the services and returns the API router.
// The caller must close the returned DB.
func New(dbPath string) (*http.ServeMux, *sql.DB, error) {
	db, err := sql.Open("sqlite3", dbPath+"?_foreign_keys=on&_journal_mode=WAL")
	if err != nil {
		return nil, nil, fmt.Errorf("open database: %w", err)
	}

	goose.SetBaseFS(dal.Migrations)
	if err := goose.SetDialect("sqlite3"); err != nil {
		db.Close()
		return nil, nil, fmt.Errorf("set goose dialect: %w", err)
	}
	if err := goose.Up(db, "migrations"); err != nil {
		db.Close()
		return nil, nil, fmt.Errorf("run migrations: %w", err)
	}

	rates := service.NewExchangeRateService(db)
	accounts := service.NewAccountService(db)
	txs := service.NewTransactionService(db, rates)
	txs.SetAccountService(accounts)
	recurring := service.NewRecurringService(db, txs)

	today := time.Now().Format("2006-01-02")
	if count, err := recurring.GenerateDueTransactions(today); err != nil {
		slog.Warn("failed to generate recurring transactions on startup", "error", err)
	} else if count > 0 {
		slog.Info("generated recurring transactions on startup", "count", count)
	}

	mux := rest.SetupRouter(db, accounts, txs,
		service.NewBudgetService(db, rates),
		rates, recurring,
		service.NewReportService(db, rates),
		service.NewWidgetService(db),
		service.NewSettingsService(db),
		service.NewSearchService(db),
	)
	return mux, db, nil
}
