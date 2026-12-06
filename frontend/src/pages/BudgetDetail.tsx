import { createMemo, For, Show } from 'solid-js';
import { useParams, useNavigate, A } from '@solidjs/router';
import { createResource } from 'solid-js';
import { currentBudgetPeriod, getBudget, getBudgetSpending } from '../api/budget';
import { addDecimals, formatCurrency } from '../state/decimal';
import './BudgetDetail.css';
import { getAccountsByIds, getTransactions, Transaction } from '~/api';
import { BudgetProgress } from '~/components/widgets/BudgetProgress';
import Big from 'big.js';

export default function BudgetDetail() {
    const params = useParams<{ id: string }>();
    const navigate = useNavigate();

    const [budget] = createResource(() => getBudget(params.id));
    const [currentAmount] = createResource(
        () => {
            const b = budget();
            return b ? { id: b.id, period: b.period } : false;
        },
        ({ id, period }) => getBudgetSpending(id, period),
    );
    const [trackedAccounts] = createResource(
        () => {
            const ids = budget()?.account_ids;
            return ids?.length ? ids.join(',') : false;
        },
        getAccountsByIds,
    );
    const [transactions] = createResource(
        () => {
            const b = budget();
            const accounts = trackedAccounts();
            return b && accounts ? { b, accounts } : false;
        },
        async ({ b, accounts }) => {
            const { start, end } = currentBudgetPeriod(b.period);
            const results = await Promise.all(accounts.map(a => getTransactions({
                account_prefix: a.full_name, date_from: start, date_to: end, per_page: 100
            })));
            const unique = new Map(results.flatMap(r => r.data ?? []).map(t => [t.id, t]));
            const tagIds = (b.tag_ids ?? []).map(String);
            return [...unique.values()]
                .filter(t => !tagIds.length || (t.tags ?? []).some(tag => tagIds.includes(String(tag.id))))
                .sort((x, y) => y.date.localeCompare(x.date));
        }
    );
    const contribution = (t: Transaction) => {
        const tracked = (trackedAccounts() ?? []).map(a => a.full_name);
        const sign = budget()?.direction === 'saving' ? -1 : 1;
        const totals = new Map<string, string>();
        for (const p of t.postings ?? []) {
            if (!tracked.some(n => p.account_full_name === n || p.account_full_name.startsWith(`${n}::`))) continue;
            totals.set(p.currency, addDecimals(totals.get(p.currency) ?? '0', p.amount));
        }
        return [...totals]
            .map(([currency, total]) => formatCurrency(new Big(total).times(sign).toFixed(), currency))
            .join(', ');
    };
    const percentLevel = createMemo(() => {
        const p = currentAmount()?.percent;
        if (p === undefined) return undefined;
        return +p < 70 ? 'percent-low' : +p < 100 ? 'percent-med' : 'percent-high';
    });

    return (
        <div class="page">
            <Show when={budget()} fallback={<p class="fallback">Loading...</p>}>
                {(b) => {
                    return (<>
                        <div class="page-header">
                            <div>
                                <h1>{b().name}</h1>
                                <p class="attributes">
                                    {b().direction} · {b().period} · {b().currency}
                                </p>
                            </div>
                            <div class="actions">
                                <button class="btn btn-primary" onClick={() => navigate(`/budgets/${b().id}/edit`)}>Edit</button>
                                <button class="btn btn-secondary" onClick={() => navigate('/budgets')}>Back</button>
                            </div>
                        </div>

                        <div class="card-row">
                            <div class="card">
                                <div class="card-label">Current Amount</div>
                                <div class={`current-amount amount card-value ${b().direction}`} classList={{ over: +(currentAmount()?.percent ?? 0) > 100 }}>{formatCurrency(currentAmount()?.current_amount || "0.00", b().currency)}</div>
                            </div>
                            <div class="card">
                                <div class="card-label">Target Amount</div>
                                <div class="target-amount amount card-value">{formatCurrency(b().target_amount, b().currency)}</div>
                            </div>
                            <Show when={currentAmount()}>
                                {amount => (
                                    <>
                                        <div class="card">
                                            <div class="card-label">Percent</div>
                                            <div class={`percent-${b().direction} ${percentLevel()} amount card-value `}>{amount().percent}%</div>
                                        </div>
                                        <div class="card card-progress">
                                            <div class="card-label">Progress</div>
                                            <BudgetProgress
                                                spent={amount().current_amount}
                                                percent={+amount().percent}
                                                currency={b().currency}
                                                direction={b().direction}
                                                loading={currentAmount.loading}
                                            />
                                        </div>
                                    </>
                                )}
                            </Show>
                        </div>

                        <div class="budget-lists">
                            <div class="card budget-account-list-wrapper">
                                <h3 style="margin: 0 0 12px; font-size: 16px; color: var(--color-text-primary)">Tracked Accounts</h3>
                                <Show when={trackedAccounts()} fallback={(
                                    <p style="color: var(--color-text-secondary)">Loading...</p>
                                )}>
                                    {accounts => (
                                        <div class="budget-account-list">
                                            <For each={accounts()}>
                                                {a => (
                                                    <div class="budget-account-row">
                                                        <A class="budget-account" href={`/accounts/${a.id}`}>
                                                            {a.full_name || a.id}
                                                        </A>
                                                    </div>
                                                )}
                                            </For>
                                        </div>
                                    )}
                                </Show>
                            </div>
                            <div class="card budget-account-list-wrapper">
                                <h3 style="margin: 0 0 12px; font-size: 16px; color: var(--color-text-primary)">Transactions This Period</h3>
                                <Show when={transactions()} fallback={<p style="color: var(--color-text-secondary)">Loading...</p>}>
                                    {list => (
                                        <div class="budget-account-list">
                                            <For each={list()} fallback={<div class="budget-account-row">No transactions</div>}>
                                                {t => (
                                                    <div class="budget-account-row">
                                                        <span class="attributes">{t.date}</span>
                                                        <A class="budget-account" href={`/transactions/${t.id}`}>{t.description}</A>
                                                        <span class="amount">{contribution(t)}</span>
                                                    </div>
                                                )}
                                            </For>
                                        </div>
                                    )}
                                </Show>
                            </div>
                        </div>
                    </>);
                }}
            </Show>
        </div>
    );
}
