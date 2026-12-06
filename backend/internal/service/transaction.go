package service

import (
	"database/sql"
	"log/slog"
	"time"

	"github.com/crispy/backend/internal/dal/generated"
	"github.com/crispy/backend/internal/model"
	"github.com/shopspring/decimal"
)

// PostingInput represents input data for a posting.
// If AccountID is 0 and AccountName is set, the account will be created automatically.
type PostingInput struct {
	AccountID   int64  `json:"account_id"`
	AccountName string `json:"account_name,omitempty"` // used when AccountID is 0 to create a new account
	Currency    string `json:"currency"`
	Amount      string `json:"amount"` // may be empty for auto-infer
}

// TagInput represents input data for a tag.
type TagInput struct {
	Key   string `json:"key"`
	Value string `json:"value"`
}

// TransactionService handles transaction business logic.
type TransactionService struct {
	db              *sql.DB
	queries         *generated.Queries
	exchangeRateSvc *ExchangeRateService
	accountSvc      *AccountService // injected after construction to resolve account names
}

// TransactionFilters holds the optional filter parameters for listing transactions.
type TransactionFilters struct {
	Description   string
	DateFrom      string
	DateTo        string
	AccountID     *int64
	AccountPrefix string
	TagKey        string
	TagValue      string
	Status        string
	Currency      string // filter by currency denomination
}

// NewTransactionService creates a new TransactionService.
func NewTransactionService(db *sql.DB, exchangeRateSvc *ExchangeRateService) *TransactionService {
	return &TransactionService{
		db:              db,
		queries:         generated.New(db),
		exchangeRateSvc: exchangeRateSvc,
	}
}

// SetAccountService injects the AccountService for on-the-fly account name resolution.
func (s *TransactionService) SetAccountService(accountSvc *AccountService) {
	s.accountSvc = accountSvc
}

func validateTransaction(date, description, status string, postings []PostingInput) error {
	if date == "" {
		return model.NewValidationError("date is required")
	}
	if !model.ValidStatus(status) {
		return model.NewValidationError("invalid status: " + status)
	}
	if len(postings) < 2 {
		return model.NewValidationError("a transaction must have at least two postings")
	}
	return nil
}

func (s *TransactionService) parseAndBalancePostings(postings []PostingInput, transactionDate string) ([]decimal.Decimal, error) {
	amounts := make([]decimal.Decimal, len(postings))
	currencies := make(map[string]bool)
	emptyIndex := -1

	for i, p := range postings {
		currencies[p.Currency] = true
		if p.Amount == "" {
			if emptyIndex >= 0 {
				return nil, model.NewValidationError("only one posting amount may be left blank")
			}
			emptyIndex = i
		} else {
			amt, err := decimal.NewFromString(p.Amount)
			if err != nil {
				return nil, model.NewValidationError("invalid amount: " + p.Amount)
			}
			amounts[i] = amt
		}
	}

	isMultiCurrency := len(currencies) > 1

	if emptyIndex >= 0 {
		if isMultiCurrency {
			return nil, model.NewValidationError("multi-currency transactions require all posting amounts to be specified")
		}
		// Auto-infer the blank posting
		sum := decimal.Zero
		for i, amt := range amounts {
			if i != emptyIndex {
				sum = sum.Add(amt)
			}
		}
		amounts[emptyIndex] = sum.Neg()
	}

	// check sum balance; single-currency must be 0;
	// multi-currency must be within 0.05 USD
	if isMultiCurrency {
		sum := decimal.Zero
		for i, amt := range amounts {
			rate, err := s.exchangeRateSvc.GetRate("USD", postings[i].Currency, transactionDate)
			if err != nil {
				return nil, model.NewValidationError("postings cannot be balanced: " + err.Error())
			}
			sum = sum.Add(amt.Div(rate.Rate.Decimal))
		}
		if sum.Abs().GreaterThan(decimal.New(5, -2)) {
			return nil, model.NewValidationError("postings do not balance: currency-exchanged sum is: " + sum.String())
		}
	} else {
		sum := decimal.Zero
		for _, amt := range amounts {
			sum = sum.Add(amt)
		}
		if !sum.IsZero() {
			return nil, model.NewValidationError("postings do not balance: sum is " + sum.String())
		}
	}

	return amounts, nil
}

// resolvePostingAccountID resolves a posting's account ID.
// If AccountID > 0 it is used directly.
// If AccountID is 0 and AccountName is set, it looks up the account by full_name.
// If not found, it creates the account — including the full hierarchy for names like
// "Assets:Checking:Savings". Requires root to exist (creates Assets:Checking, then the leaf).
func (s *TransactionService) resolvePostingAccountID(p PostingInput) (int64, error) {
	if p.AccountID > 0 {
		return p.AccountID, nil
	}
	if p.AccountName == "" {
		return 0, model.NewValidationError("posting must have an account_id or account_name")
	}
	if s.accountSvc == nil {
		slog.Warn("account service not injected in TransactionService")
		return 0, model.NewValidationError("account not found: " + p.AccountName)
	}

	// Check if it already exists first
	account, err := s.accountSvc.queries.GetAccountByFullName(ctx(), p.AccountName)
	if err == nil {
		if account.FullName == p.AccountName {
			return account.ID, nil
		}
	}

	// Not found. Create the full hierarchy via AccountService.
	acct, err := s.accountSvc.CreateAccountByPath(p.AccountName)
	if err != nil {
		return 0, err
	}
	return acct.ID, nil
}

func toModelTransaction(row generated.Transaction, postings []model.Posting, tags []model.Tag) *model.Transaction {
	var recurringID *int64
	if row.RecurringTemplateID.Valid {
		recurringID = &row.RecurringTemplateID.Int64
	}
	return &model.Transaction{
		ID:                  row.ID,
		Date:                row.Date,
		Description:         row.Description,
		Status:              row.Status,
		CreatedAt:           row.CreatedAt,
		UpdatedAt:           row.UpdatedAt,
		Postings:            postings,
		Tags:                tags,
		RecurringTemplateID: recurringID,
	}
}

func (s *TransactionService) resolveAccountIDs(postings []PostingInput) ([]int64, error) {
	ids := make([]int64, len(postings))
	for i, p := range postings {
		id, err := s.resolvePostingAccountID(p)
		if err != nil {
			return nil, err
		}
		ids[i] = id
	}
	return ids, nil
}

func (s *TransactionService) createPostings(
	q *generated.Queries,
	id int64,
	postings []PostingInput,
	accountIds []int64,
	parsedAmounts []decimal.Decimal,
) ([]model.Posting, error) {
	modelPostings := make([]model.Posting, len(postings))
	for i, p := range postings {
		accountID := accountIds[i]
		pRow, err := q.CreatePosting(ctx(), generated.CreatePostingParams{
			TransactionID: id,
			AccountID:     accountID,
			Currency:      p.Currency,
			Amount:        parsedAmounts[i],
		})
		if err != nil {
			return nil, model.NewInternalError("failed to create posting: " + err.Error())
		}
		modelPostings[i] = model.Posting{
			ID:            pRow.ID,
			TransactionID: id,
			AccountID:     accountID,
			Currency:      p.Currency,
			Amount:        model.StringDecimal{Decimal: parsedAmounts[i]},
		}
	}
	return modelPostings, nil
}

func (s *TransactionService) createTags(
	q *generated.Queries,
	id int64,
	tags []TagInput,
) ([]model.Tag, error) {
	var modelTags []model.Tag
	for _, t := range tags {
		tagRow, err := q.CreateTag(ctx(), generated.CreateTagParams{
			Key:   t.Key,
			Value: t.Value,
		})
		if err != nil {
			return nil, model.NewInternalError("failed to create tag: " + err.Error())
		}
		if err := q.AddTransactionTag(ctx(), generated.AddTransactionTagParams{
			TransactionID: id,
			TagID:         tagRow.ID,
		}); err != nil {
			return nil, model.NewInternalError("failed to link tag: " + err.Error())
		}
		modelTags = append(modelTags, model.Tag{
			ID:    tagRow.ID,
			Key:   t.Key,
			Value: t.Value,
		})
	}
	return modelTags, nil
}

// CreateTransaction creates a new transaction with postings and tags.
func (s *TransactionService) CreateTransaction(date, description, status string, postings []PostingInput, tags []TagInput, recurringTemplateID *int64) (*model.Transaction, error) {
	if err := validateTransaction(date, description, status, postings); err != nil {
		return nil, err
	}

	// Resolve account IDs before opening the DB transaction (account creation may open its own tx)
	resolvedAccountIDs, err := s.resolveAccountIDs(postings)
	if err != nil {
		return nil, err
	}

	// Parse and validate postings, handle auto-infer
	parsedAmounts, err := s.parseAndBalancePostings(postings, date)
	if err != nil {
		return nil, err
	}

	tx, err := s.db.Begin()
	if err != nil {
		return nil, model.NewInternalError("failed to begin transaction: " + err.Error())
	}
	defer tx.Rollback()

	q := generated.New(tx)

	var recurringID sql.NullInt64
	if recurringTemplateID != nil {
		recurringID = sql.NullInt64{Int64: *recurringTemplateID, Valid: true}
	}
	// Create the transaction row
	row, err := q.CreateTransaction(ctx(), generated.CreateTransactionParams{
		Date:                date,
		Description:         description,
		Status:              status,
		RecurringTemplateID: recurringID,
	})
	if err != nil {
		return nil, model.NewInternalError("failed to create transaction: " + err.Error())
	}

	// Create postings
	modelPostings, err := s.createPostings(q, row.ID, postings, resolvedAccountIDs, parsedAmounts)
	if err != nil {
		return nil, err
	}

	// Create/link tags
	modelTags, err := s.createTags(q, row.ID, tags)
	if err != nil {
		return nil, err
	}

	if err := tx.Commit(); err != nil {
		return nil, model.NewInternalError("failed to commit transaction: " + err.Error())
	}

	slog.Info("transaction created", "id", row.ID, "date", date)
	return toModelTransaction(row, modelPostings, modelTags), nil
}

// GetTransaction retrieves a transaction with its postings and tags.
func (s *TransactionService) GetTransaction(id int64) (*model.Transaction, error) {
	row, err := s.queries.GetTransaction(ctx(), id)
	if err != nil {
		return nil, getError(err, "transaction", id)
	}

	postingRows, err := s.queries.ListPostings(ctx(), generated.ListPostingsParams{
		TransactionID: id,
	})
	if err != nil {
		return nil, model.NewInternalError("failed to get postings: " + err.Error())
	}

	tagRows, err := s.queries.GetTagsByTransaction(ctx(), id)
	if err != nil {
		return nil, model.NewInternalError("failed to get tags: " + err.Error())
	}

	postings := make([]model.Posting, len(postingRows))
	for i, p := range postingRows {
		postings[i] = model.Posting{
			ID:              p.ID,
			TransactionID:   p.TransactionID,
			AccountID:       p.AccountID,
			AccountFullName: p.AccountFullName,
			Currency:        p.Currency,
			Amount:          model.StringDecimal{Decimal: p.Amount},
		}
	}

	tags := make([]model.Tag, len(tagRows))
	for i, t := range tagRows {
		tags[i] = model.Tag{ID: t.ID, Key: t.Key, Value: t.Value}
	}

	return toModelTransaction(row, postings, tags), nil
}

// ListTransactions returns a paginated list of transactions.
func (s *TransactionService) ListTransactions(filters TransactionFilters, pg model.Pagination) (*model.PaginatedResult[model.Transaction], error) {
	pg = normalizePagination(pg)
	offset := int64((pg.Page - 1) * pg.PageSize)
	limit := int64(pg.PageSize)

	var accountID sql.NullInt64
	if filters.AccountID != nil {
		accountID = sql.NullInt64{Int64: *filters.AccountID, Valid: true}
	}
	var description string
	if filters.Description != "" {
		description = likePattern(filters.Description)
	}

	rows, err := s.queries.ListTransactions(ctx(), generated.ListTransactionsParams{
		DateFrom:    nullStr(filters.DateFrom),
		DateTo:      nullStr(filters.DateTo),
		Status:      nullStr(filters.Status),
		Description: nullStr(description),
		Currency:    nullStr(filters.Currency),
		AccountID:   accountID,
		AccountName: nullStr(filters.AccountPrefix),
		TagKey:      nullStr(filters.TagKey),
		TagValue:    nullStr(filters.TagValue),
		Limit:       limit,
		Offset:      offset,
	})
	if err != nil {
		return nil, model.NewInternalError("failed to list transactions: " + err.Error())
	}

	total, err := s.queries.CountTransactions(ctx(), generated.CountTransactionsParams{
		DateFrom:    nullStr(filters.DateFrom),
		DateTo:      nullStr(filters.DateTo),
		Status:      nullStr(filters.Status),
		Description: nullStr(description),
		Currency:    nullStr(filters.Currency),
		AccountID:   accountID,
		AccountName: nullStr(filters.AccountPrefix),
		TagKey:      nullStr(filters.TagKey),
		TagValue:    nullStr(filters.TagValue),
	})
	if err != nil {
		return nil, model.NewInternalError("failed to count transactions: " + err.Error())
	}

	items := make([]model.Transaction, len(rows))
	for i, r := range rows {
		// Load postings and tags for each transaction
		txn, err := s.GetTransaction(r.ID)
		if err != nil {
			return nil, err
		}
		items[i] = *txn
	}

	totalPages := int(total) / pg.PageSize
	if int(total)%pg.PageSize != 0 {
		totalPages++
	}

	return &model.PaginatedResult[model.Transaction]{
		Items:      items,
		Total:      int(total),
		Page:       pg.Page,
		PageSize:   pg.PageSize,
		TotalPages: totalPages,
	}, nil
}

// UpdateTransaction updates a transaction and its postings/tags.
func (s *TransactionService) UpdateTransaction(id int64, date, description, status string, postings []PostingInput, tags []TagInput) (*model.Transaction, error) {
	// Verify it exists
	_, err := s.queries.GetTransaction(ctx(), id)
	if err != nil {
		return nil, getError(err, "transaction", id)
	}

	if err := validateTransaction(date, description, status, postings); err != nil {
		return nil, err
	}

	// Resolve account IDs before opening the DB transaction
	resolvedAccountIDsUpdate, err := s.resolveAccountIDs(postings)
	if err != nil {
		return nil, err
	}

	parsedAmounts, err := s.parseAndBalancePostings(postings, date)
	if err != nil {
		return nil, err
	}

	dbTx, err := s.db.Begin()
	if err != nil {
		return nil, model.NewInternalError("failed to begin db transaction: " + err.Error())
	}
	defer dbTx.Rollback()

	q := generated.New(dbTx)

	// Update transaction row
	row, err := q.UpdateTransaction(ctx(), generated.UpdateTransactionParams{
		Date:        date,
		Description: description,
		Status:      status,
		UpdatedAt:   time.Now().Format(time.RFC3339),
		ID:          id,
	})
	if err != nil {
		return nil, model.NewInternalError("failed to update transaction: " + err.Error())
	}

	// Replace postings
	if err := q.DeletePostingsByTransaction(ctx(), id); err != nil {
		return nil, model.NewInternalError("failed to delete old postings: " + err.Error())
	}
	modelPostings, err := s.createPostings(q, id, postings, resolvedAccountIDsUpdate, parsedAmounts)
	if err != nil {
		return nil, err
	}

	// Replace tags
	if err := q.RemoveTransactionTags(ctx(), id); err != nil {
		return nil, model.NewInternalError("failed to remove old tags: " + err.Error())
	}
	modelTags, err := s.createTags(q, id, tags)
	if err != nil {
		return nil, err
	}

	if err := dbTx.Commit(); err != nil {
		return nil, model.NewInternalError("failed to commit: " + err.Error())
	}

	slog.Info("transaction updated", "id", id)
	return toModelTransaction(row, modelPostings, modelTags), nil
}

// DeleteTransaction deletes a transaction and its postings/tags.
func (s *TransactionService) DeleteTransaction(id int64) error {
	_, err := s.queries.GetTransaction(ctx(), id)
	if err != nil {
		return getError(err, "transaction", id)
	}

	if err := s.queries.DeleteTransaction(ctx(), id); err != nil {
		return model.NewInternalError("failed to delete transaction: " + err.Error())
	}

	slog.Info("transaction deleted", "id", id)
	return nil
}
