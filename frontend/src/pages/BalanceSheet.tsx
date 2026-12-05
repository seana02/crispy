import { createMemo, createSignal, Show } from 'solid-js';
import { createResource } from 'solid-js';
import { getBalanceSheet } from '../api/report';
import { formatCurrency } from '../state/decimal';
import { ReportTable, Column } from '../components/lists/ReportTable';
import { todayLocalDate } from '../state/dates';
import './Report.css';
import { A } from '@solidjs/router';

export default function BalanceSheet() {
    const [date, setDate] = createSignal(todayLocalDate());
    const [periodGrouping, setPeriodGrouping] = createSignal<'weekly' | 'monthly' | 'yearly'>('monthly');
    const [depth, setDepth] = createSignal(3);
    const [tagFilter, setTagFilter] = createSignal('');
    const [view, setView] = createSignal<'table' | 'chart'>('table');

    const [report, { refetch }] = createResource(
        () => ({ date: date(), depth: depth(), tag: tagFilter() }),
        ({ date, depth, tag }) => getBalanceSheet({
            date_from: date,
            date_to: date,
            depth,
            ...(tag ? { tag_filters: tag } : {}),
        }),
    );

    const rows = createMemo(() => {
        const data = report();
        if (!data) return { assets: [], liabs: [] };
        const assets = (data.asset_rows ?? []).map(r => ({ ...r, row_type: 'asset' }));
        const liabs = (data.liability_rows ?? []).map(r => ({ ...r, row_type: 'liability' }));
        return { assets, liabs };
    });

    const columns: Column[] = [
        {
            key: 'name',
            label: 'Account',
            render: (item) => <A class="account-link" href={`/accounts/${item.account_id}`}>{item.account_name}</A>,
            sortable: true,
        },
        {
            key: 'row_type',
            label: 'Type',
            render: (item) => <span class={`account-type-badge ${item.row_type}`}>{item.row_type}</span>,
            width: '100px',
        },
        {
            key: 'balance',
            label: 'Balance',
            align: 'right' as const,
            render: (item) => <span class="mono">{formatCurrency(item.balance ?? '0', item.currency ?? 'USD')}</span>,
        },
    ];

    return (
        <div class="report-page">
            <h1>Balance Sheet</h1>

            <div class="report-controls">
                <div class="report-controls-left">
                    <div class="report-field">
                        <label>As of</label>
                        <input type="date" value={date()} onInput={(e) => { setDate(e.currentTarget.value); refetch(); }} />
                    </div>
                    <div class="report-field">
                        <label>Period Grouping</label>
                        <select value={periodGrouping()} onChange={(e) => setPeriodGrouping(e.currentTarget.value as any)}>
                            <option value="weekly">Weekly</option>
                            <option value="monthly">Monthly</option>
                            <option value="yearly">Yearly</option>
                        </select>
                    </div>
                    <div class="report-field">
                        <label for="report-field-depth">Depth</label>
                        <input id="report-field-depth" type="number" min="1" max="5" value={depth()} onInput={(e) => setDepth(Math.min(5, Math.max(1, parseInt(e.currentTarget.value) || 1)))} />
                    </div>
                    <div class="report-field">
                        <label for="report-field-tag">Tag Filter</label>
                        <input id="report-field-tag" type="text" placeholder="key:value" value={tagFilter()} onInput={(e) => setTagFilter(e.currentTarget.value)} />
                    </div>
                </div>
                <div class="report-controls-right">
                    <button class={`btn ${view() === 'chart' ? 'btn-primary' : 'btn-secondary'}`} onClick={() => setView(v => v === 'table' ? 'chart' : 'table')}>
                        {view() === 'table' ? 'Chart View' : 'Table View'}
                    </button>
                    <button class="btn btn-primary" onClick={() => refetch()} disabled={report.loading}>
                        {report.loading ? 'Loading...' : 'Refresh'}
                    </button>
                </div>
            </div>

            <Show when={report()} fallback={<div class="report-loading">Loading balance sheet...</div>}>
                {(r) => (
                    <>
                        <div class="report-summary">
                            <div class="summary-card">
                                <div class="summary-label">Total Assets</div>
                                <div class="summary-value assets">{formatCurrency(r().total_assets ?? '0', 'USD')}</div>
                            </div>
                            <div class="summary-card">
                                <div class="summary-label">Total Liabilities</div>
                                <div class="summary-value liabilities">{formatCurrency(r().total_liabilities ?? '0', 'USD')}</div>
                            </div>
                            <div class="summary-card">
                                <div class="summary-label">Net Worth</div>
                                <div class="summary-value net-worth">{formatCurrency(r().net_worth ?? '0', 'USD')}</div>
                            </div>
                        </div>
                        <Show when={view() === 'table'} fallback={<div class="chart-placeholder"><p>Chart view coming soon</p><p>This will display interactive charts for your balance sheet data</p></div>}>
                            <div class="table-row">
                                <ReportTable data={rows().assets} sorting={{ key: 'account_name', direction: 'asc' }} columns={columns} emptyMessage="No accounts found" />
                                <ReportTable data={rows().liabs} sorting={{ key: 'account_name', direction: 'asc' }} columns={columns} emptyMessage="No accounts found" />
                            </div>
                        </Show>
                    </>
                )}
            </Show>
        </div>
    );
}
