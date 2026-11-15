package service

import (
	"database/sql"
	"log/slog"
	"strings"
	"time"

	"github.com/crispy/backend/internal/dal/generated"
	"github.com/crispy/backend/internal/model"
)

// AccountService handles account business logic.
type AccountService struct {
	db      *sql.DB
	queries *generated.Queries
}

// NewAccountService creates a new AccountService.
func NewAccountService(db *sql.DB) *AccountService {
	return &AccountService{
		db:      db,
		queries: generated.New(db),
	}
}

// updateDescendantFullNames updates full_name for all descendants when an ancestor is renamed.
func (s *AccountService) updateDescendantFullNames(oldPrefix, newPrefix string) error {
	err := s.queries.UpdateDescendantFullNames(ctx(), generated.UpdateDescendantFullNamesParams{
		OldPrefix: oldPrefix,
		NewPrefix: newPrefix,
		UpdatedAt: time.Now().Format(time.RFC3339),
	})
	if err != nil {
		return model.NewInternalError("failed to update descendant full_names: " + err.Error())
	}
	return nil
}

func validateAccountName(name string) error {
	if name == "" {
		return model.NewValidationError("account name must not be empty")
	}
	if strings.Contains(name, ":") {
		return model.NewValidationError("account name must not contain ':'")
	}
	return nil
}

func toModelAccount(row generated.Account) *model.Account {
	var parentID *int64
	if row.ParentID.Valid {
		parentID = &row.ParentID.Int64
	}
	return &model.Account{
		ID:          row.ID,
		Name:        row.Name,
		FullName:    row.FullName,
		ParentID:    parentID,
		AccountType: row.AccountType.String,
		CreatedAt:   row.CreatedAt,
		UpdatedAt:   row.UpdatedAt,
	}
}

// CreateAccount creates a new account.
func (s *AccountService) CreateAccount(name string, parentID *int64, accountType string) (*model.Account, error) {
	if err := validateAccountName(name); err != nil {
		return nil, err
	}

	var fullName string
	var parentIDSQL sql.NullInt64
	var accountTypeSQL sql.NullString

	if parentID != nil {
		parentIDSQL = sql.NullInt64{Int64: *parentID, Valid: true}

		// Fetch parent to build full_name
		parent, err := s.queries.GetAccount(ctx(), *parentID)
		if err != nil {
			return nil, getError(err, "parent account", *parentID)
		}
		fullName = parent.FullName + ":" + name

		// Child accounts must not specify a type; it is copied from the parent
		if accountType != "" {
			return nil, model.NewValidationError("child accounts inherit their type from the root ancestor; do not specify account_type")
		}
		accountTypeSQL = parent.AccountType
	} else {
		fullName = name

		// Root accounts must have a type
		if accountType == "" {
			return nil, model.NewValidationError("root accounts must have an account_type")
		}
		if !model.ValidAccountType(accountType) {
			return nil, model.NewValidationError("invalid account_type: " + accountType)
		}
		accountTypeSQL = sql.NullString{String: accountType, Valid: true}
	}

	row, err := s.queries.CreateAccount(ctx(), generated.CreateAccountParams{
		Name:        name,
		FullName:    fullName,
		ParentID:    parentIDSQL,
		AccountType: accountTypeSQL,
	})
	if err != nil {
		return nil, model.NewInternalError("failed to create account: " + err.Error())
	}

	slog.Info("account created", "id", row.ID, "full_name", fullName)
	return toModelAccount(row), nil
}

// CreateAccountByPath creates an account from a full ":" separated path like
// "Expenses:Food:Restaurants". It creates any missing intermediate accounts,
// inheriting account type from the parent.
// Root accounts must be created explicitly through CreateAccount instead of this
func (s *AccountService) CreateAccountByPath(fullName string) (*model.Account, error) {
	if fullName == "" {
		return nil, model.NewValidationError("account name must not be empty")
	}

	segments := strings.Split(fullName, ":")
	for _, seg := range segments {
		if strings.TrimSpace(seg) == "" {
			return nil, model.NewValidationError("account path contains an empty segment")
		}
	}

	// If there's only one segment, this is a root account.
	if len(segments) == 1 {
		// force manual creation
		return nil, model.NewValidationError("root accounts must be created manually")
	}

	// Walk the hierarchy, creating missing segments.
	var parentID int64
	var currentFullName string
	var leaf *model.Account
	var accountType string

	for depth, seg := range segments {
		if depth == 0 {
			currentFullName = seg
		} else {
			currentFullName = currentFullName + ":" + seg
		}

		// Check if this level already exists
		existing, err := s.queries.GetAccountByFullName(ctx(), currentFullName)
		if err == nil && existing.FullName == currentFullName {
			id := existing.ID
			parentID = id
			leaf = toModelAccount(existing)
			acctType := existing.AccountType
			if acctType.Valid {
				accountType = existing.AccountType.String
			} else {
				return nil, model.NewValidationError("could not determine account type for root '" + seg)
			}
			continue
		}

		// Doesn't exist — create it.
		newAcct, err := s.CreateAccount(seg, &parentID, accountType)
		if err != nil {
			return nil, model.NewValidationError("could not create account '" + currentFullName + "': " + err.Error())
		}
		id := newAcct.ID
		parentID = id
		leaf = newAcct

	}

	return leaf, nil
}

// GetAccount retrieves a single account by ID.
func (s *AccountService) GetAccount(id int64) (*model.Account, error) {
	row, err := s.queries.GetAccount(ctx(), id)
	if err != nil {
		return nil, getError(err, "account", id)
	}
	return toModelAccount(row), nil
}

// GetAccountsByIds retrieves a list of accounts with a list of IDs.
func (s *AccountService) GetAccountsByIds(ids []int64) ([]*model.Account, error) {
	row, err := s.queries.GetAccountsByIds(ctx(), ids)
	if err != nil {
		return nil, getError(err, "accounts", ids)
	}
	var output []*model.Account
	for _, r := range row {
		output = append(output, toModelAccount(r))
	}
	return output, nil
}

// ListAccounts returns a paginated list of accounts with optional filters.
func (s *AccountService) ListAccounts(nameFilter, typeFilter string, pg model.Pagination) (*model.PaginatedResult[model.Account], error) {
	pg = normalizePagination(pg)
	offset := int64((pg.Page - 1) * pg.PageSize)
	limit := int64(pg.PageSize)

	nameFilter = likePattern(nameFilter)

	rows, err := s.queries.ListAccounts(ctx(), generated.ListAccountsParams{
		NamePattern: nullStr(nameFilter),
		AccountType: nullStr(typeFilter),
		Limit:       limit,
		Offset:      offset,
	})
	if err != nil {
		return nil, model.NewInternalError("failed to list accounts: " + err.Error())
	}
	total, err := s.queries.CountAccounts(ctx(), generated.CountAccountsParams{
		NamePattern: nullStr(nameFilter),
		AccountType: nullStr(typeFilter),
	})
	if err != nil {
		return nil, model.NewInternalError("failed to count accounts: " + err.Error())
	}

	items := make([]model.Account, len(rows))
	for i, r := range rows {
		items[i] = *toModelAccount(r)
	}

	totalPages := int(total) / pg.PageSize
	if int(total)%pg.PageSize != 0 {
		totalPages++
	}

	return &model.PaginatedResult[model.Account]{
		Items:      items,
		Total:      int(total),
		Page:       pg.Page,
		PageSize:   pg.PageSize,
		TotalPages: totalPages,
	}, nil
}

// UpdateAccount updates an account's name, parent, and/or type.
func (s *AccountService) UpdateAccount(id int64, name string, parentID *int64, accountType string) (*model.Account, error) {
	existing, err := s.queries.GetAccount(ctx(), id)
	if err != nil {
		return nil, getError(err, "account", id)
	}
	if accountType != "" && !existing.ParentID.Valid {
		return nil, model.NewValidationError("cannot update account type of child accounts")
	}
	row, err := s.queries.UpdateAccount(ctx(), generated.UpdateAccountParams{
		Name:        nullStr(name),
		ParentID:    sql.NullInt64{Int64: *parentID, Valid: parentID != nil},
		AccountType: nullStr(accountType),
		UpdatedAt:   time.Now().Format(time.RFC3339),
		ID:          id,
	})
	if err != nil {
		return nil, model.NewInternalError("failed to update account: " + err.Error())
	}

	// Update all descendants' full_name if the name or parent changed
	if row.FullName != existing.FullName {
		if err := s.updateDescendantFullNames(existing.FullName, row.FullName); err != nil {
			return nil, err
		}
	}

	slog.Info("account updated", "id", id, "full_name", row.FullName)
	return toModelAccount(row), nil
}

// DeleteAccount deletes an account if it has no children or postings.
func (s *AccountService) DeleteAccount(id int64) error {
	// First verify account exists
	_, err := s.queries.GetAccount(ctx(), id)
	if err != nil {
		return getError(err, "account", id)
	}

	// Check for children
	children, err := s.queries.GetChildAccounts(ctx(), sql.NullInt64{Int64: id, Valid: true})
	if err != nil {
		return model.NewInternalError("failed to check children: " + err.Error())
	}
	if len(children) > 0 {
		return model.NewConflictError("cannot delete account: it has child accounts")
	}

	// Check for postings
	hasPostings, err := s.queries.HasPostingsForAccount(ctx(), id)
	if err != nil {
		return model.NewInternalError("failed to check postings: " + err.Error())
	}
	if hasPostings {
		return model.NewConflictError("cannot delete account: it has postings referencing it")
	}

	if err := s.queries.DeleteAccount(ctx(), id); err != nil {
		return model.NewInternalError("failed to delete account: " + err.Error())
	}

	slog.Info("account deleted", "id", id)
	return nil
}

// SearchAccounts performs a fuzzy search on account full_names.
func (s *AccountService) SearchAccounts(query string) ([]model.Account, error) {
	rows, err := s.queries.ListAccounts(ctx(), generated.ListAccountsParams{
		NamePattern: likePattern(query),
		Limit:       20,
	})
	if err != nil {
		return nil, model.NewInternalError("failed to search accounts: " + err.Error())
	}

	accounts := make([]model.Account, len(rows))
	for i, r := range rows {
		accounts[i] = *toModelAccount(r)
	}
	return accounts, nil
}
