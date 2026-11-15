package service

import (
	"testing"

	"github.com/crispy/backend/internal/model"
	"github.com/crispy/backend/internal/testutil"
)

// initializes AccountService
func accountServiceInit(t *testing.T) *AccountService {
	t.Helper()
	db := testutil.NewTestDB(t)
	return NewAccountService(db)
}

// creates root with given name and type
func createRoot(t *testing.T, svc *AccountService, name, acctType string) *model.Account {
	acct, err := svc.CreateAccount("Assets", nil, "asset")
	if err != nil {
		t.Fatalf("unexpected error creating root: %v", err)
	}
	return acct
}

// compares a with expected, if the fields of expected are:
// Name: non-""
// FullName: non-""
// ParentID: non-nil
// AccountType: non-""
// ID: != -1
func evaluateAccount(t *testing.T, a *model.Account, expected *model.Account) {
	t.Helper()

	if expected.Name != "" && a.Name != expected.Name {
		t.Errorf("expected Name '%q', got %q", expected.Name, a.Name)
	}
	if expected.FullName != "" && a.FullName != expected.FullName {
		t.Errorf("expected FullName '%q', got %q", expected.FullName, a.FullName)
	}
	if expected.ParentID != nil && (a.ParentID == nil || *a.ParentID != *expected.ParentID) {
		t.Errorf("expected parent_id '%v', got %v", expected.ParentID, a.ParentID)
	}
	if expected.AccountType != "" && a.AccountType != expected.AccountType {
		t.Errorf("expected account_type '%q', got %q", expected.AccountType, a.AccountType)
	}
	if expected.ID != -1 && a.ID != expected.ID {
		t.Error("expected ID '%v', go %v", expected.ID, a.ID)
	}
}

func expectNoError(t *testing.T, err error) {
	t.Helper()
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
}

// CreateAccount
func TestCreateAccount_RootAccount(t *testing.T) {
	svc := accountServiceInit(t)
	acct := createRoot(t, svc, "Assets", "asset")

	evaluateAccount(t, acct, &model.Account{
		Name:        "Assets",
		FullName:    "Assets",
		AccountType: "asset",
	})
	if acct.ParentID != nil {
		t.Errorf("expected nil parent_id, got %v", acct.ParentID)
	}
}

func TestCreateAccount_ChildAccount(t *testing.T) {
	svc := accountServiceInit(t)

	parent := createRoot(t, svc, "Assets", "asset")

	child, err := svc.CreateAccount("Checking", &parent.ID, "")
	if err != nil {
		t.Fatalf("unexpected error creating child: %v", err)
	}
	evaluateAccount(t, child, &model.Account{
		Name:        "Checking",
		FullName:    "Assets:Checking",
		ParentID:    &parent.ID,
		AccountType: parent.AccountType,
	})
}

func TestCreateAccount_DeepHierarchy(t *testing.T) {
	svc := accountServiceInit(t)
	root := createRoot(t, svc, "Expenses", "expense")

	mid, err := svc.CreateAccount("Shopping", &root.ID, "")
	expectNoError(t, err)

	leaf, err := svc.CreateAccount("Online", &mid.ID, "")
	expectNoError(t, err)

	evaluateAccount(t, leaf, &model.Account{
		Name:        "Online",
		FullName:    "Expenses:Shopping:Online",
		ParentID:    mid.ParentID,
		AccountType: mid.AccountType,
	})
	if leaf.FullName != "Expenses:Shopping:Online" {
		t.Errorf("expected full_name 'Expenses:Shopping:Online', got %q", leaf.FullName)
	}
}

func TestCreateAccount_RejectInvalid(t *testing.T) {
	svc := accountServiceInit(t)

	checkErrorType := func(err error) {
		appErr, ok := err.(*model.AppError)
		if !ok {
			t.Fatalf("expected *model.AppError, got %T", err)
		}
		if appErr.Code != 400 {
			t.Errorf("expected error code 400, got %d", appErr.Code)
		}
	}

	t.Run("separator in name", func(t *testing.T) {
		_, err := svc.CreateAccount("Bad:Name", nil, "asset")
		if err == nil {
			t.Fatal("expected validation error for name containing ':'")
		}
		checkErrorType(err)
	})

	t.Run("empty name", func(t *testing.T) {
		_, err := svc.CreateAccount("", nil, "asset")
		if err == nil {
			t.Fatal("expected validation error for empty name")
		}
		checkErrorType(err)
	})

	t.Run("invalid type", func(t *testing.T) {
		_, err := svc.CreateAccount("Test", nil, "bogus")
		if err == nil {
			t.Fatal("expected validation error for invalid account type")
		}
		checkErrorType(err)
	})

	t.Run("root missing type", func(t *testing.T) {
		_, err := svc.CreateAccount("Assets", nil, "")
		if err == nil {
			t.Fatal("expected validation error: root accounts must have a type")
		}
		checkErrorType(err)
	})

	t.Run("child has type", func(t *testing.T) {
		root := createRoot(t, svc, "Assets", "asset")
		child, err := svc.CreateAccount("Child", &root.ID, "expense")
		if err == nil && child.AccountType == "expense" {
			t.Fatal("expected account type to be inherited from parent")
		}
	})
}

// CreateAccountByPath
func TestCreateAccountByPath_MultiSegment(t *testing.T) {
	svc := accountServiceInit(t)

	createRoot(t, svc, "Expenses", "expense")

	acct, err := svc.CreateAccountByPath("Expenses:Food:Restaurants")
	expectNoError(t, err)
	evaluateAccount(t, acct, &model.Account{
		Name:        "Restaurant",
		FullName:    "Expenses:Food:Restaurants",
		AccountType: "expense",
	})

	// Verify intermediate account also have the type set
	results, err := svc.SearchAccounts("Expenses:Food")
	expectNoError(t, err)
	byFullName := make(map[string]string)
	for _, a := range results {
		byFullName[a.FullName] = a.AccountType
	}
	for _, fullName := range []string{"Expenses:Food", "Expenses:Food:Restaurants"} {
		if byFullName[fullName] != "expense" {
			t.Errorf("expected account_type 'expense' for %q, got %q", fullName, byFullName[fullName])
		}
	}
}

func TestCreateAccountByPath_PartialExists(t *testing.T) {
	svc := accountServiceInit(t)

	// Pre-create root
	root := createRoot(t, svc, "Expenses", "expense")
	svc.CreateAccount("Expenses:Food", &root.ID, "")

	acct, err := svc.CreateAccountByPath("Expenses:Food:Restaurants")
	expectNoError(t, err)
	evaluateAccount(t, acct, &model.Account{
		FullName:    "Expenses:Food:Restaurants",
		AccountType: "expense",
	})
}

func TestCreateAccountByPath_RejectInvalid(t *testing.T) {
	svc := accountServiceInit(t)

	t.Run("root", func(t *testing.T) {
		_, err := svc.CreateAccountByPath("Groceries")
		if err == nil {
			t.Fatal("expected error for root account")
		}
	})

	t.Run("empty segment", func(t *testing.T) {
		_, err := svc.CreateAccountByPath("Expenses::Food")
		if err == nil {
			t.Fatal("expected error for empty segment")
		}
	})

	t.Run("empty end segment", func(t *testing.T) {
		_, err := svc.CreateAccountByPath("Expenses:Food:")
		if err == nil {
			t.Fatal("expected error for empty segment")
		}
	})

	t.Run("empty name", func(t *testing.T) {
		_, err := svc.CreateAccountByPath("")
		if err == nil {
			t.Fatal("expected error for empty name")
		}
	})
}

func TestCreateAccountByPath_AlreadyExists(t *testing.T) {
	svc := accountServiceInit(t)

	root := createRoot(t, svc, "Assets", "asset")
	acct, err := svc.CreateAccount("Checking", &root.ID, "")
	expectNoError(t, err)

	newAcct, err := svc.CreateAccountByPath("Assets:Checking")
	expectNoError(t, err)
	evaluateAccount(t, newAcct, acct)
}

// GetAccount
func TestGetAccount(t *testing.T) {
	svc := accountServiceInit(t)

	created := createRoot(t, svc, "Assets", "asset")
	got, err := svc.GetAccount(created.ID)
	expectNoError(t, err)
	evaluateAccount(t, got, created)
}

func TestGetAccount_NotFound(t *testing.T) {
	svc := accountServiceInit(t)

	_, err := svc.GetAccount(9999)
	if err == nil {
		t.Fatal("expected not found error")
	}
	appErr, ok := err.(*model.AppError)
	if !ok {
		t.Fatalf("expected *model.AppError, got %T", err)
	}
	if appErr.Code != 404 {
		t.Errorf("expected error code 404, got %d", appErr.Code)
	}
}

// GetAccountsByIds
func TestGetAccountsByIds(t *testing.T) {
	svc := accountServiceInit(t)

	asset := createRoot(t, svc, "Assets", "asset")
	expense := createRoot(t, svc, "Expenses", "expense")

	got, err := svc.GetAccountsByIds([]int64{asset.ID, expense.ID})
	expectNoError(t, err)
	evaluateAccount(t, got[0], asset)
	evaluateAccount(t, got[1], expense)
}

func TestGetAccountsByIds_NotFound(t *testing.T) {
	svc := accountServiceInit(t)

	asset := createRoot(t, svc, "Assets", "asset")
	got, err := svc.GetAccountsByIds([]int64{asset.ID, 9999})
	if got != nil {
		t.Fatal("expected nothing to be returned")
	}
	if err == nil {
		t.Fatal("expected not found error")
	}
	appErr, ok := err.(*model.AppError)
	if !ok {
		t.Fatalf("expected *model.AppError, got %T", err)
	}
	if appErr.Code != 404 {
		t.Errorf("expected error code 404, got %d", appErr.Code)
	}
}

// ListAccounts
func TestListAccounts(t *testing.T) {
	svc := accountServiceInit(t)

	assets := createRoot(t, svc, "Assets", "asset")
	expenses := createRoot(t, svc, "Expenses", "expense")

	result, err := svc.ListAccounts("", "", model.Pagination{Page: 1, PageSize: 10})
	expectNoError(t, err)
	if result.Total != 2 {
		t.Errorf("expected 2 accounts, got %d", result.Total)
	}
	if len(result.Items) != 2 {
		t.Errorf("expected 2 items, got %d", len(result.Items))
	}
	evaluateAccount(t, &result.Items[0], assets)
	evaluateAccount(t, &result.Items[1], expenses)
}

func TestListAccountsPagination(t *testing.T) {
	svc := accountServiceInit(t)

	createRoot(t, svc, "Assets", "asset")
	createRoot(t, svc, "Expenses", "expense")

	paths := []string{
		"Assets:A:Child1",
		"Assets:A:Child2",
		"Assets:B:Child3",
		"Assets:B:Child4",
		"Assets:B:Child5",
		"Expenses:C:Child6",
		"Expenses:C:Child7",
		"Expenses:C:Child8",
		"Expenses:C:Child9",
		"Expenses:D:Child10",
	}

	for _, p := range paths {
		_, err := svc.CreateAccountByPath(p)
		expectNoError(t, err)
	}

	pageSize := 10
	result, err := svc.ListAccounts("", "", model.Pagination{Page: 1, PageSize: pageSize})
	expectNoError(t, err)
	if result.Total != 16 {
		t.Errorf("expected 16 accounts, got %d", result.Total)
	}
	if result.TotalPages != 2 {
		t.Errorf("expected 2 pages, got %d", result.TotalPages)
	}
	if len(result.Items) != pageSize {
		t.Errorf("expected 10 items in page, got %d", len(result.Items))
	}
}

func TestListAccounts_FilterByType(t *testing.T) {
	svc := accountServiceInit(t)

	assets := createRoot(t, svc, "Assets", "asset")
	createRoot(t, svc, "Expenses", "expense")

	result, err := svc.ListAccounts("", "asset", model.Pagination{Page: 1, PageSize: 10})
	expectNoError(t, err)
	if result.Total != 1 {
		t.Errorf("expected 1 account, got %d", result.Total)
	}
	evaluateAccount(t, &result.Items[0], assets)
}

func TestListAccounts_FilterByName(t *testing.T) {
	svc := accountServiceInit(t)

	assets := createRoot(t, svc, "Assets", "asset")
	createRoot(t, svc, "Expenses", "expense")

	result, err := svc.ListAccounts("asset", "", model.Pagination{Page: 1, PageSize: 10})
	expectNoError(t, err)
	if result.Total != 1 {
		t.Errorf("expected 1 account, got %d", result.Total)
	}
	evaluateAccount(t, &result.Items[0], assets)
}

// UpdateAccount
func TestUpdateAccount_Rename(t *testing.T) {
	svc := accountServiceInit(t)

	root := createRoot(t, svc, "Assets", "asset")
	child, err := svc.CreateAccount("Checking", &root.ID, "")
	expectNoError(t, err)

	updated, err := svc.UpdateAccount(child.ID, "Savings", nil, "")
	expectNoError(t, err)
	evaluateAccount(t, updated, &model.Account{
		Name:        "Savings",
		FullName:    "Assets:Savings",
		AccountType: child.AccountType,
		ParentID:    child.ParentID,
	})
}

func TestUpdateAccount_MoveParent(t *testing.T) {
	svc := accountServiceInit(t)

	root := createRoot(t, svc, "Assets", "asset")
	root2 := createRoot(t, svc, "Expenses", "expense")
	child, err := svc.CreateAccount("Checking", &root.ID, "")
	expectNoError(t, err)

	updated, err := svc.UpdateAccount(child.ID, "", &root2.ID, "")
	expectNoError(t, err)
	evaluateAccount(t, updated, &model.Account{
		Name:        child.Name,
		FullName:    "Expenses:Checking",
		AccountType: root2.AccountType,
		ParentID:    &root2.ID,
	})
}

func TestUpdateAccount_RenameUpdatesDescendants(t *testing.T) {
	svc := accountServiceInit(t)

	root := createRoot(t, svc, "Expenses", "expense")
	mid, err := svc.CreateAccount("Shopping", &root.ID, "")
	expectNoError(t, err)
	leaf, err := svc.CreateAccount("Online", &mid.ID, "")
	expectNoError(t, err)

	// Rename the middle account
	_, err = svc.UpdateAccount(mid.ID, "Food", nil, "")
	expectNoError(t, err)

	// Verify the descendant's full_name was updated
	gotLeaf, _ := svc.GetAccount(leaf.ID)
	evaluateAccount(t, gotLeaf, &model.Account{
		Name:        leaf.Name,
		FullName:    "Expenses:Food:Online",
		AccountType: leaf.AccountType,
		ParentID:    leaf.ParentID,
	})
}

// DeleteAccount
func TestDeleteAccount_Success(t *testing.T) {
	svc := accountServiceInit(t)

	acct := createRoot(t, svc, "Temp", "asset")
	err := svc.DeleteAccount(acct.ID)
	expectNoError(t, err)

	_, err = svc.GetAccount(acct.ID)
	if err == nil {
		t.Fatal("expected not found after deletion")
	}
}

func TestDeleteAccount_RejectsIfHasChildren(t *testing.T) {
	svc := accountServiceInit(t)

	parent := createRoot(t, svc, "Assets", "asset")
	svc.CreateAccount("Checking", &parent.ID, "")

	err := svc.DeleteAccount(parent.ID)
	if err == nil {
		t.Fatal("expected error when deleting account with children")
	}
	appErr, ok := err.(*model.AppError)
	if !ok {
		t.Fatalf("expected *model.AppError, got %T", err)
	}
	if appErr.Code != 409 {
		t.Errorf("expected error code 409, got %d", appErr.Code)
	}
}

func TestDeleteAccount_RejectsIfHasPostings(t *testing.T) {
	db := testutil.NewTestDB(t)
	svc := NewAccountService(db)

	acctA := createRoot(t, svc, "Assets", "asset")
	acctB := createRoot(t, svc, "Expenses", "expense")

	// Create a transaction with postings referencing the account
	txSvc := NewTransactionService(db, nil)
	_, err := txSvc.CreateTransaction("2026-01-01", "Test", "posted", []PostingInput{
		{AccountID: acctA.ID, Currency: "USD", Amount: "100.00"},
		{AccountID: acctB.ID, Currency: "USD", Amount: "-100.00"},
	}, nil, nil)
	if err != nil {
		t.Fatalf("unexpected error creating transaction: %v", err)
	}

	err = svc.DeleteAccount(acctA.ID)
	if err == nil {
		t.Fatal("expected error when deleting account with postings")
	}
}

// SearchAccounts
func TestSearchAccounts(t *testing.T) {
	svc := accountServiceInit(t)

	createRoot(t, svc, "Assets", "asset")

	paths := []string{
		"Assets:Mid:NewPath",
		"Assets:Mid:Other",
		"Assets:Path:Child",
		"Assets:Path:Other",
	}
	acctList := make([]*model.Account, 4)
	for i, p := range paths {
		acct, err := svc.CreateAccountByPath(p)
		expectNoError(t, err)
		acctList[i] = acct
	}

	t.Run("all", func(t *testing.T) {
		found, err := svc.SearchAccounts("Assets")
		expectNoError(t, err)
		if len(found) != 5 {
			t.Errorf("expected 5 results, got %d", len(found))
		}
	})

	t.Run("path", func(t *testing.T) {
		found, err := svc.SearchAccounts("Path")
		expectNoError(t, err)
		if len(found) != 3 {
			t.Errorf("expected 3 results, got %d", len(found))
		}
		evaluateAccount(t, &found[0], acctList[0])
		evaluateAccount(t, &found[1], acctList[2])
		evaluateAccount(t, &found[2], acctList[3])
	})

	t.Run("other", func(t *testing.T) {
		found, err := svc.SearchAccounts("Other")
		expectNoError(t, err)
		if len(found) != 2 {
			t.Errorf("expected 2 results, got %d", len(found))
		}
		evaluateAccount(t, &found[0], acctList[1])
		evaluateAccount(t, &found[1], acctList[3])
	})
}
