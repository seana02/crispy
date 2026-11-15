-- name: CreateAccount :one
INSERT INTO accounts (name, full_name, parent_id, account_type)
VALUES (?, ?, ?, ?)
RETURNING *;

-- name: GetAccount :one
SELECT * FROM accounts WHERE id = @id;

-- name: GetAccountByFullName :one
SELECT * FROM accounts WHERE full_name = @full_name;

-- name: GetAccountsByIds :many
SELECT * FROM accounts WHERE id in (sqlc.slice('ids')) ORDER BY full_name;

-- name: ListAccounts :many
SELECT * FROM accounts
WHERE (sqlc.narg('account_type') IS NULL or account_type = sqlc.narg('account_type'))
  AND (sqlc.narg('name_pattern') IS NULL OR full_name LIKE sqlc.narg('name_pattern'))
ORDER BY full_name ASC
LIMIT sqlc.arg('limit') OFFSET sqlc.arg('offset');

-- name: CountAccounts :one
SELECT COUNT(*) FROM accounts
WHERE (sqlc.narg('account_type') IS NULL OR account_type = sqlc.narg('account_type'))
  AND (sqlc.narg('name_pattern') IS NULL OR full_name LIKE sqlc.narg('name_pattern'));

-- name: UpdateAccount :one
UPDATE accounts
SET
  name = COALESCE(sqlc.narg('name'), accounts.name),
  full_name = CASE
    WHEN sqlc.narg('parent_id') IS NOT NULL OR sqlc.narg('name') IS NOT NULL THEN
      COALESCE((SELECT b.full_name FROM accounts b
        WHERE b.id = COALESCE(sqlc.narg('parent_id'), accounts.parent_id)), '')
      || ':' ||
      COALESCE (sqlc.narg('name'), accounts.name)
    ELSE accounts.full_name
  END,
  parent_id = COALESCE(sqlc.narg('parent_id'), accounts.parent_id),
  account_type = CASE
    WHEN sqlc.narg('parent_id') IS NOT NULL THEN
      (SELECT b.account_type FROM accounts b
        WHERE b.id = sqlc.narg('parent_id'))
    ELSE COALESCE(sqlc.narg('account_type'), accounts.account_type)
  END,
  updated_at = @updated_at
WHERE accounts.id = @id
RETURNING *;

-- name: UpdateDescendantFullNames :exec
UPDATE accounts
SET
  full_name = @new_prefix || substr(full_name, length(@old_prefix) + 1),
  updated_at = @updated_at
WHERE full_name LIKE @old_prefix || ':%';

-- name: DeleteAccount :exec
DELETE FROM accounts WHERE id = ?;

-- name: GetChildAccounts :many
SELECT * FROM accounts WHERE parent_id = ?;

-- name: GetDescendantAccounts :many
SELECT * FROM accounts
WHERE full_name >= sqlc.arg('prefix') || ':' AND full_name < sqlc.arg('prefix') || ';'
ORDER BY full_name ASC;

-- name: HasPostingsForAccount :one
SELECT EXISTS(SELECT 1 FROM postings WHERE account_id = ?) AS has_postings;

