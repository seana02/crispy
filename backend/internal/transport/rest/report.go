package rest

import (
	"encoding/json"
	"net/http"

	"github.com/crispy/backend/internal/model"
	"github.com/crispy/backend/internal/service"
)

func getBalanceSheetHandler(svc *service.ReportService) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		dateTo := r.URL.Query().Get("date_to")
		depth := parseInt(r.URL.Query().Get("depth"), 0)

		var tagFilters []int64
		if tagsStr := r.URL.Query().Get("tag_filters"); tagsStr != "" {
			if err := json.Unmarshal([]byte(tagsStr), &tagFilters); err != nil {
				writeError(w, model.NewValidationError("invalid tag_filters: "+err.Error()))
				return
			}
		}

		report, err := svc.GetBalanceSheet(dateTo, depth, tagFilters)
		if err != nil {
			writeError(w, err)
			return
		}

		writeOK(w, report)
	}
}

func getIncomeStatementHandler(svc *service.ReportService) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		dateTo := r.URL.Query().Get("date_to")
		depth := parseInt(r.URL.Query().Get("depth"), 0)

		var tagFilters []int64
		if tagsStr := r.URL.Query().Get("tag_filters"); tagsStr != "" {
			if err := json.Unmarshal([]byte(tagsStr), &tagFilters); err != nil {
				writeError(w, model.NewValidationError("invalid tag_filters: "+err.Error()))
				return
			}
		}

		report, err := svc.GetIncomeStatement(dateTo, depth, tagFilters)
		if err != nil {
			writeError(w, err)
			return
		}

		writeOK(w, report)
	}
}
