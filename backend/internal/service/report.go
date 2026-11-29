package service

import (
	"database/sql"
	"log/slog"

	"github.com/crispy/backend/internal/dal/generated"
	"github.com/crispy/backend/internal/model"
	"github.com/shopspring/decimal"
)

// ReportService handles financial reports.
type ReportService struct {
	db              *sql.DB
	queries         *generated.Queries
	exchangeRateSvc *ExchangeRateService
}

// NewReportService creates a new ReportService.
func NewReportService(db *sql.DB, exchangeRateSvc *ExchangeRateService) *ReportService {
	return &ReportService{
		db:              db,
		queries:         generated.New(db),
		exchangeRateSvc: exchangeRateSvc,
	}
}

// ReportAccountRow represents an account row in a report
type ReportAccountRow struct {
	AccountID   int64               `json:"account_id"`
	AccountName string              `json:"account_name"`
	Balance     model.StringDecimal `json:"balance"`
	Currency    string              `json:"currency"`
	Depth       int                 `json:"depth"`
}

// BalanceSheetReport is the complete balance sheet.
type BalanceSheetReport struct {
	AssetRows     []ReportAccountRow  `json:"asset_rows"`
	LiabilityRows []ReportAccountRow  `json:"liability_rows"`
	TotalAssets   model.StringDecimal `json:"total_assets"`
	TotalLiab     model.StringDecimal `json:"total_liabilities"`
	NetWorth      model.StringDecimal `json:"net_worth"`
}

// IncomeStatementReport is the complete income statement.
type IncomeStatementReport struct {
	RevenueRows  []ReportAccountRow  `json:"revenue_rows"`
	ExpenseRows  []ReportAccountRow  `json:"expense_rows"`
	TotalRevenue model.StringDecimal `json:"total_revenue"`
	TotalExpense model.StringDecimal `json:"total_expenses"`
	NetIncome    model.StringDecimal `json:"net_income"`
}

// SpendingCategory represents a top spending category.
type SpendingCategory struct {
	AccountID   int64               `json:"account_id"`
	AccountName string              `json:"account_name"`
	Amount      model.StringDecimal `json:"amount"`
	Currency    string              `json:"currency"`
}

// NetWorthWithTrend represents net worth with comparison to another date.
type NetWorthWithTrend struct {
	AsOfDate           string              `json:"as_of_date"`
	NetWorth           model.StringDecimal `json:"net_worth"`
	ComparisonDate     string              `json:"comparison_date,omitempty"`
	ComparisonNetWorth model.StringDecimal `json:"comparison_net_worth,omitempty"`
	Trend              model.StringDecimal `json:"trend,omitempty"`
	TrendPercentage    string              `json:"trend_percentage,omitempty"`
}

type AccountTotal struct {
	ID       int64
	Name     string
	Currency string
	Amount   decimal.Decimal
}

func sumByAccount(rows []generated.ListPostingsRow) []AccountTotal {
	type key struct {
		id  int64
		cur string
	}
	totals := map[key]*AccountTotal{}
	for _, r := range rows {
		k := key{r.AccountID, r.Currency}
		if t, ok := totals[k]; ok {
			t.Amount = t.Amount.Add(r.Amount)
			continue
		}
		totals[k] = &AccountTotal{r.AccountID, r.AccountFullName, r.Currency, r.Amount}
	}
	arr := make([]AccountTotal, 0, len(totals))
	for _, v := range totals {
		arr = append(arr, *v)
	}
	return arr
}

func (s *ReportService) getBalancesByAccountType(accountType, dateTo string, depth int, tagFilters []int64, negate bool) ([]ReportAccountRow, model.StringDecimal, error) {
	var filterTags int64
	if len(tagFilters) > 0 {
		filterTags = 1
	}
	rows, err := s.queries.ListPostings(ctx(), generated.ListPostingsParams{
		AccountType: nullStr(accountType),
		DateTo:      nullStr(dateTo),
		FilterTags:  filterTags,
		TagIds:      tagFilters,
	})
	if err != nil {
		return nil, model.StringDecimal{}, model.NewInternalError("failed to query postings: " + err.Error())
	}
	var out []ReportAccountRow
	var total decimal.Decimal
	for _, g := range sumByAccount(rows) {
		if g.Amount.Equal(decimal.Zero) {
			continue
		}
		if negate {
			g.Amount = g.Amount.Neg()
		}
		out = append(out, ReportAccountRow{
			AccountID:   g.ID,
			AccountName: g.Name,
			Balance:     model.StringDecimal{Decimal: g.Amount},
			Currency:    g.Currency,
			Depth:       depth,
		})
		if g.Currency == "USD" {
			total = total.Add(g.Amount)
		}
	}
	return out, model.StringDecimal{Decimal: total}, nil
}

// GetBalanceSheet generates a balance sheet for the given date range.
func (s *ReportService) GetBalanceSheet(dateTo string, depth int, tagFilters []int64) (*BalanceSheetReport, error) {
	assetRows, totalAssets, err := s.getBalancesByAccountType("asset", dateTo, depth, tagFilters, false)
	if err != nil {
		return nil, err
	}

	liabilityRows, totalLiab, err := s.getBalancesByAccountType("liability", dateTo, depth, tagFilters, true)
	if err != nil {
		return nil, err
	}

	slog.Debug("balance sheet generated", "assets", totalAssets, "liabilities", totalLiab)
	return &BalanceSheetReport{
		AssetRows:     assetRows,
		LiabilityRows: liabilityRows,
		TotalAssets:   totalAssets,
		TotalLiab:     totalLiab,
		NetWorth:      model.StringDecimal{Decimal: totalAssets.Decimal.Sub(totalLiab.Decimal)},
	}, nil
}

// GetIncomeStatement generates an income statement for the given date range.
func (s *ReportService) GetIncomeStatement(dateTo string, depth int, tagFilters []int64) (*IncomeStatementReport, error) {
	revenueRows, totalRevenue, err := s.getBalancesByAccountType("revenue", dateTo, depth, tagFilters, true)
	if err != nil {
		return nil, err
	}

	expenseRows, totalExpense, err := s.getBalancesByAccountType("expense", dateTo, depth, tagFilters, false)
	if err != nil {
		return nil, err
	}

	netIncome := model.StringDecimal{Decimal: totalRevenue.Decimal.Sub(totalExpense.Decimal)}

	slog.Debug("income statement generated", "revenue", totalRevenue, "expenses", totalExpense, "net", netIncome)
	return &IncomeStatementReport{
		RevenueRows:  revenueRows,
		ExpenseRows:  expenseRows,
		TotalRevenue: totalRevenue,
		TotalExpense: totalExpense,
		NetIncome:    netIncome,
	}, nil
}

// possible future additions
// net worth
// cash flow
// expense breakdown
