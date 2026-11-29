import { createMemo, createSignal, For } from 'solid-js';
import { A, useNavigate } from '@solidjs/router';
import { createResource } from 'solid-js';
import { getTransactions, deleteTransaction, updateTransaction } from '../api/transaction';
import { Transaction } from '../api/types';
import { StyledList } from '../components/lists/StyledList';
import { ConfirmDialog } from '../components/layout/ConfirmDialog';
import { formatCurrency } from '../state/decimal';
import './Transactions.css';

export default function Transactions() {
    const navigate = useNavigate();

    const [search, setSearch] = createSignal('');
    const [dateFrom, setDateFrom] = createSignal('');
    const [dateTo, setDateTo] = createSignal('');
    const [statusFilter, setStatusFilter] = createSignal('');
    const [page, setPage] = createSignal(1);
    const [perPage, setPerPage] = createSignal(10);
    const [isDeleteDialogOpen, setIsDeleteDialogOpen] = createSignal(false);
    const [transactionToDelete, setTransactionToDelete] = createSignal<string | null>(null);

    const [transactionsResource, { refetch }] = createResource(() => ({
        page: page(), per_page: perPage(),
        description: search() || undefined,
        date_from: dateFrom() || undefined,
        date_to: dateTo() || undefined,
        status: statusFilter() || undefined,
    }), getTransactions);

    const transactions = createMemo(() => transactionsResource()?.data ?? []);
    const meta = createMemo(() => transactionsResource()?.meta ?? { page: 1, per_page: 10, total: 0, totalPages: 0 });

    const handleDelete = () => {
        const id = transactionToDelete();
        if (id) deleteTransaction(id).then(() => { refetch(); setIsDeleteDialogOpen(false); setTransactionToDelete(null); });
    };

    // Show first posting amount as the display amount
    const displayAmount = (tx: Transaction) => {
        const p = tx.postings?.[0];
        if (!p) return '';
        return formatCurrency(p.amount, p.currency);
    };

    const STATUSES = [
        { label: "All Status", value: "" },
        { label: "Pending", value: "pending" },
        { label: "Posted", value: "posted" },
        { label: "Cleared", value: "cleared" },
    ];

    const filterControls = (
        <div class="transactions-filters">
            <div class="transaction-labeled-date">
                <label for="transaction-from-date">From:</label>
                <input id="transaction-from-date" type="date" value={dateFrom()} onInput={(e) => { setDateFrom(e.currentTarget.value); setPage(1); }} />
            </div>
            <div class="transaction-labeled-date">
                <label for="transaction-to-date">To:</label>
                <input id="transaction-to-date" type="date" value={dateTo()} onInput={(e) => { setDateTo(e.currentTarget.value); setPage(1); }} />
            </div>
            <select value={statusFilter()} onChange={(e) => { setStatusFilter(e.currentTarget.value); setPage(1); }}>
                <For each={STATUSES}>
                    {a => (
                        <option value={a.value}>{a.label}</option>
                    )}
                </For>
            </select>
        </div>
    );

    const actionButtons = [
        { label: 'View', onClick: (item: Transaction) => navigate(`/transactions/${item.id}`), variant: 'secondary' as const },
        { label: 'Edit', onClick: (item: Transaction) => navigate(`/transactions/${item.id}/edit`), variant: 'secondary' as const },
        { label: 'Delete', onClick: (item: Transaction) => { setTransactionToDelete(item.id); setIsDeleteDialogOpen(true); }, variant: 'danger' as const },
    ];

    return (
        <div class="page">
            <div class="page-header">
                <h1>Transactions</h1>
                <button class="btn btn-primary" onClick={() => navigate('/transactions/new')}>+ New Transaction</button>
            </div>

            <StyledList
                items={transactions()}
                searchValue={search()}
                onSearchChange={(q) => { setSearch(q); setPage(1); }}
                searchPlaceholder="Search transactions..."
                filterControls={filterControls}
                pagination={{ page: page(), perPage: perPage(), total: meta().total, totalPages: meta().totalPages, onPageChange: setPage, onPerPageChange: setPerPage }}
                actions={actionButtons}
                renderRow={(tx) => (
                    <div class="transaction-row">
                        <div class="transaction-row-main">
                            <span class="transaction-date">{tx.date}</span>
                            <A class="transaction-description" href={`/transactions/${tx.id}`}>{tx.description}</A>
                        </div>
                        <span class="amount amount-positive">{displayAmount(tx)}</span>
                        {tx.status !== 'cleared' && (
                            <span class={`status-badge ${tx.status}`}>{tx.status}</span>
                        )}
                    </div>
                )}
                getKey={b => b.id}
                bulkActions={[
                    {
                        label: 'Update Status',
                        options: STATUSES.filter(s => s.value !== ''),
                        onClick: async (items, status) => {
                            const results = await Promise.allSettled(items.map(i => updateTransaction(i.id, {
                                date: i.date,
                                description: i.description,
                                status: status,
                                postings: i.postings.map(p => ({
                                    account_id: +p.account_id,
                                    currency: p.currency,
                                    amount: p.amount,
                                })),
                                tags: i.tags,
                            })));
                            const failed = items.filter((_, idx) => results[idx].status === 'rejected');
                            refetch();
                            return failed;
                        },
                    },
                ]}
            />

            <ConfirmDialog
                isOpen={isDeleteDialogOpen()}
                title="Delete Transaction"
                message="Are you sure you want to delete this transaction? This action cannot be undone."
                variant="danger"
                confirmText="Delete"
                cancelText="Cancel"
                onConfirm={handleDelete}
                onCancel={() => { setIsDeleteDialogOpen(false); setTransactionToDelete(null); }}
            />
        </div>
    );
}
