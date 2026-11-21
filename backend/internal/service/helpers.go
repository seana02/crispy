package service

import (
	"context"
	"database/sql"
	"errors"

	"github.com/crispy/backend/internal/model"
)

// ctx returns a background context. In a real request context, this would
// come from the HTTP request or Wails call.
func ctx() context.Context {
	return context.Background()
}

// normalizePagination sets defaults for pagination parameters.
func normalizePagination(pg model.Pagination) model.Pagination {
	if pg.Page < 1 {
		pg.Page = 1
	}
	if pg.PageSize < 1 {
		pg.PageSize = 20
	}
	if pg.PageSize > 100 {
		pg.PageSize = 100
	}
	return pg
}

// likePattern wraps s for a substring LIKE
func likePattern(s string) string {
	return "%" + s + "%"
}

// returns sql.NullString version of string. Valid if not ""
func nullStr(s string) sql.NullString {
	return sql.NullString{String: s, Valid: s != ""}
}

// getError maps a failed single-row lookup
// no rows: 404, anything else: 500
func getError(err error, entity string, id any) error {
	if errors.Is(err, sql.ErrNoRows) {
		return model.NewNotFoundError(entity, id)
	}
	return model.NewInternalError("failed to get " + entity + ": " + err.Error())
}
