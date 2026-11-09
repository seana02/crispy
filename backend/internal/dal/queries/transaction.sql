-- name: CreateTransaction :one
INSERT INTO transactions (date, description, status, recurring_template_id)
VALUES (?, ?, ?, ?)
RETURNING *;

-- name: GetTransaction :one
SELECT * FROM transactions WHERE id = ?;

-- name: ListTransactions :many
SELECT t.* FROM transactions t
WHERE (sqlc.narg('date_from') IS NULL OR t.date >= sqlc.narg('date_from'))
  AND (sqlc.narg('date_to') IS NULL OR t.date <= sqlc.narg('date_to'))
  AND (sqlc.narg('status') IS NULL OR t.status = sqlc.narg('status'))
  AND (sqlc.narg('description') IS NULL OR t.description LIKE sqlc.narg('description'))
  AND (sqlc.narg('currency') IS NULL OR EXISTS (
        SELECT 1 FROM postings p
        WHERE p.transaction_id = t.id AND p.currency = sqlc.narg('currency')))
  AND (sqlc.narg('account_id') IS NULL OR EXISTS (
        SELECT 1 FROM postings p
        WHERE p.transaction_id = t.id AND p.account_id = sqlc.narg('account_id')))
  AND (sqlc.narg('account_name') IS NULL OR EXISTS (
        SELECT 1 FROM postings p
        JOIN accounts a ON a.id = p.account_id
        WHERE p.transaction_id = t.id
          AND (a.full_name = sqlc.narg('account_name')
               OR (a.full_name >= sqlc.narg('account_name') || ':'
                   AND a.full_name < sqlc.narg('account_name') || ';'))))
  AND (sqlc.narg('tag_key') IS NULL OR EXISTS (
        SELECT 1 FROM transaction_tags tt
        JOIN tags tg ON tg.id = tt.tag_id
        WHERE tt.transaction_id = t.id
          AND tg.key = sqlc.narg('tag_key')
          AND (sqlc.narg('tag_value') IS NULL OR tg.value = sqlc.narg('tag_value'))))
ORDER BY t.date DESC, t.id DESC
LIMIT sqlc.arg('limit') OFFSET sqlc.arg('offset');

-- name: CountTransactions :one
SELECT COUNT(*) FROM transactions t
WHERE (sqlc.narg('date_from') IS NULL OR t.date >= sqlc.narg('date_from'))
  AND (sqlc.narg('date_to') IS NULL OR t.date <= sqlc.narg('date_to'))
  AND (sqlc.narg('status') IS NULL OR t.status = sqlc.narg('status'))
  AND (sqlc.narg('description') IS NULL OR t.description LIKE sqlc.narg('description'))
  AND (sqlc.narg('currency') IS NULL OR EXISTS (
        SELECT 1 FROM postings p
        WHERE p.transaction_id = t.id AND p.currency = sqlc.narg('currency')))
  AND (sqlc.narg('account_id') IS NULL OR EXISTS (
        SELECT 1 FROM postings p
        WHERE p.transaction_id = t.id AND p.account_id = sqlc.narg('account_id')))
  AND (sqlc.narg('account_name') IS NULL OR EXISTS (
        SELECT 1 FROM postings p
        JOIN accounts a ON a.id = p.account_id
        WHERE p.transaction_id = t.id
          AND (a.full_name = sqlc.narg('account_name')
               OR (a.full_name >= sqlc.narg('account_name') || ':'
                   AND a.full_name < sqlc.narg('account_name') || ';'))))
  AND (sqlc.narg('tag_key') IS NULL OR EXISTS (
        SELECT 1 FROM transaction_tags tt
        JOIN tags tg ON tg.id = tt.tag_id
        WHERE tt.transaction_id = t.id
          AND tg.key = sqlc.narg('tag_key')
          AND (sqlc.narg('tag_value') IS NULL OR tg.value = sqlc.narg('tag_value'))));

-- name: UpdateTransaction :one
UPDATE transactions
SET date = ?, description = ?, status = ?,
    updated_at = ?
WHERE id = ?
RETURNING *;

-- name: DeleteTransaction :exec
DELETE FROM transactions WHERE id = ?;
