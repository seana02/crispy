-- name: CreatePosting :one
INSERT INTO postings (transaction_id, account_id, currency, amount)
VALUES (?, ?, ?, ?)
RETURNING *;

-- name: ListPostings :many
SELECT p.*, a.full_name AS account_full_name
FROM postings p
 JOIN transactions t ON t.id = p.transaction_id
 JOIN accounts a ON a.id = p.account_id
WHERE (sqlc.narg('date_from') IS NULL or t.date >= sqlc.narg('date_from'))
  AND (sqlc.narg('date_to') IS NULL or t.date <= sqlc.narg('date_to'))
  AND (sqlc.narg('transaction_id') IS NULL or p.transaction_id = sqlc.narg('transaction_id'))
  AND (sqlc.narg('account_id') IS NULL OR p.account_id = sqlc.narg('account_id'))
  AND (sqlc.narg('account_type') IS NULL OR a.account_type = sqlc.arg('account_type'))
  AND (CAST(sqlc.arg('filter_tags') AS INTEGER) = 0
       OR EXISTS (SELECT 1 FROM transaction_tags tt
                  WHERE tt.transaction_id = t.id
                    AND tt.tag_id IN (sqlc.slice('tag_ids'))))
ORDER BY p.id;

-- name: DeletePostingsByTransaction :exec
DELETE FROM postings WHERE transaction_id = ?;
