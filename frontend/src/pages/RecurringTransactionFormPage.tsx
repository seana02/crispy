import { createEffect, createMemo, createResource, createSignal, For, Index, Show } from 'solid-js';
import { useParams, useNavigate } from '@solidjs/router';
import Big from 'big.js';
import { createRecurringTemplate, getRecurringTemplate, previewSchedule, updateRecurringTemplate } from '../api/recurring';
import { getAccounts } from '../api/account';
import { getSettings } from '../api/settings';
import { PostingInput, ScheduleType } from '../api/types';
import { AutocompleteInput } from '../components/forms/AutocompleteInput';
import { DatePicker } from '../components/forms/DatePicker';
import { TagInput } from '../components/forms/TagInput';
import { SchedulePreview } from '../components/lists/SchedulePreview';
import { todayLocalDate } from '../state/dates';
import { SCHEDULE_TYPES } from '../state/recurring';
import './Form.css';
import './RecurringTransactionFormPage.css';

interface PostingDraft {
    account_name: string; // full_name as typed/selected; resolved to an id on submit
    currency: string;
    amount: string;
}

const PREVIEW_COUNT = 8;

const emptyPosting = (currency: string): PostingDraft => ({ account_name: '', currency, amount: '' });

const isValidAmount = (raw: string): boolean => {
    const value = raw.trim();
    if (!value) return false;
    try { new Big(value); return true; } catch { return false; }
};

export default function RecurringTransactionFormPage() {
    const params = useParams<{ id?: string }>();
    const navigate = useNavigate();
    const isEdit = !!params.id && params.id !== 'new';

    const [settings] = createResource(() => getSettings());
    const currencies = (): string[] => {
        const s = settings.error ? undefined : settings();
        if (!s) return ['USD'];
        const avail = s.find(x => x.key === 'available_currencies');
        if (avail) { try { return JSON.parse(avail.value) as string[]; } catch { } }
        const def = s.find(x => x.key === 'default_currency');
        return def ? [def.value] : ['USD'];
    };
    const defaultCurrency = () => currencies()[0] ?? 'USD';
    // Keep the current value selectable even if it is no longer in the configured list.
    const currencyOptions = (current: string) => currencies().includes(current) ? currencies() : [...currencies(), current];

    const [existing] = createResource(() => (isEdit ? params.id : undefined), getRecurringTemplate);

    const [description, setDescription] = createSignal('');
    const [status, setStatus] = createSignal('pending');
    const [scheduleType, setScheduleType] = createSignal<ScheduleType>('every_n_months');
    const [intervalN, setIntervalN] = createSignal('1');
    const [dayOfMonth, setDayOfMonth] = createSignal('');
    const [startDate, setStartDate] = createSignal(todayLocalDate());
    const [endDate, setEndDate] = createSignal('');
    const [isActive, setIsActive] = createSignal(true);
    const [tags, setTags] = createSignal<{ key: string; value: string }[]>([]);
    const [postings, setPostings] = createSignal<PostingDraft[]>([emptyPosting('USD'), emptyPosting('USD')]);
    const [error, setError] = createSignal('');
    const [saving, setSaving] = createSignal(false);

    // ── Accounts ─────────────────────────────────────────────────────────────
    // The backend does not create accounts for template postings (unlike transactions),
    // so each posting must end up with an existing account id. Every account we see
    // (search results, loaded postings) is remembered by full name and looked up on submit.
    const accountIds = new Map<string, number>();
    const [accountOptions, setAccountOptions] = createSignal<string[]>([]);

    const rememberAccounts = (accounts: { id: string | number; full_name: string }[]) => {
        for (const a of accounts) accountIds.set(a.full_name, Number(a.id));
        setAccountOptions([...accountIds.keys()]);
    };

    const searchAccounts = async (query: string) => {
        if (!query.trim()) return;
        try {
            const result = await getAccounts({ account_name: query.trim(), per_page: 100 });
            rememberAccounts(result.data ?? []);
        } catch {
            // Non-fatal: an unresolved name is reported on submit.
        }
    };

    const resolveAccountId = async (name: string): Promise<number | null> => {
        const key = name.trim();
        if (!key) return null;
        if (!accountIds.has(key)) await searchAccounts(key);
        return accountIds.get(key) ?? null;
    };

    // ── Editing: populate from the existing template ─────────────────────────
    createEffect(() => {
        if (existing.error) {
            setError(existing.error?.message ?? 'Failed to load recurring transaction.');
            return;
        }
        const t = existing();
        if (!t) return;

        setDescription(t.description);
        setStatus(t.status);
        setScheduleType(t.schedule_type);
        setIntervalN(String(t.interval_n));
        setDayOfMonth(t.day_of_month == null ? '' : String(t.day_of_month));
        setStartDate(t.start_date);
        setEndDate(t.end_date ?? '');
        setIsActive(t.is_active);
        setTags((t.tags ?? []).map(tag => ({ key: tag.key, value: tag.value })));

        const loaded = t.postings ?? [];
        rememberAccounts(loaded.map(p => ({ id: p.account_id, full_name: p.account_full_name })));
        const drafts = loaded.map(p => ({ account_name: p.account_full_name, currency: p.currency, amount: p.amount }));
        while (drafts.length < 2) drafts.push(emptyPosting(defaultCurrency()));
        setPostings(drafts);
    });

    // New templates: once settings load, apply the default currency to rows nobody has touched yet.
    createEffect(() => {
        if (isEdit) return;
        const currency = defaultCurrency();
        setPostings(prev => prev.map(p => (!p.account_name && !p.amount ? { ...p, currency } : p)));
    });

    // ── Postings ─────────────────────────────────────────────────────────────
    const updatePosting = (index: number, patch: Partial<PostingDraft>) =>
        setPostings(prev => prev.map((p, i) => (i === index ? { ...p, ...patch } : p)));
    const addPosting = () => setPostings(prev => [...prev, emptyPosting(defaultCurrency())]);
    const removePosting = (index: number) =>
        setPostings(prev => (prev.length <= 2 ? prev : prev.filter((_, i) => i !== index)));

    // Balance can only be checked client-side for a single currency; with several currencies
    // the backend converts using exchange rates when the transaction is generated.
    const balance = createMemo((): { state: 'empty' | 'invalid' | 'multi' | 'balanced' | 'unbalanced'; diff?: string } => {
        const ps = postings();
        if (new Set(ps.map(p => p.currency)).size > 1) return { state: 'multi' };
        const filled = ps.filter(p => p.amount.trim());
        if (filled.length === 0) return { state: 'empty' };
        try {
            const sum = filled.reduce((acc, p) => acc.plus(new Big(p.amount.trim())), new Big(0));
            return sum.eq(0) ? { state: 'balanced' } : { state: 'unbalanced', diff: sum.abs().toString() };
        } catch {
            return { state: 'invalid' };
        }
    });

    // ── Schedule preview ─────────────────────────────────────────────────────
    const previewParams = createMemo(() => {
        const n = Number(intervalN());
        if (!startDate() || !Number.isInteger(n) || n < 1) return null;

        let dom: number | null = null;
        if (scheduleType() === 'monthly_on_day') {
            dom = Number(dayOfMonth());
            if (!Number.isInteger(dom) || dom < 1 || dom > 31) return null;
        }
        return {
            schedule_type: scheduleType(),
            interval_n: n,
            day_of_month: dom,
            start_date: startDate(),
            end_date: endDate() || null,
            count: PREVIEW_COUNT,
        };
    });
    const [preview] = createResource(previewParams, previewSchedule);
    // A resource keeps its last value when its source goes falsy, so never show dates that
    // belong to a schedule the form no longer describes.
    const previewDates = () => (!previewParams() || preview.error ? [] : (preview()?.scheduled_dates ?? []));
    const previewEmptyMessage = () => {
        if (!previewParams()) return 'Complete the schedule to preview its dates.';
        return preview.error ? 'Could not load the schedule preview.' : 'No occurrences in this date range.';
    };

    // ── Submit ───────────────────────────────────────────────────────────────
    const handleSubmit = async () => {
        setError('');

        const desc = description().trim();
        if (!desc) { setError('Description is required.'); return; }
        if (!startDate()) { setError('Start date is required.'); return; }
        if (endDate() && endDate() < startDate()) { setError('End date must be on or after the start date.'); return; }

        const n = Number(intervalN());
        if (!Number.isInteger(n) || n < 1) { setError('Interval must be a whole number, 1 or more.'); return; }

        let dom: number | null = null;
        if (scheduleType() === 'monthly_on_day') {
            dom = Number(dayOfMonth());
            if (!Number.isInteger(dom) || dom < 1 || dom > 31) { setError('Day of month must be a whole number from 1 to 31.'); return; }
        }

        const drafts = postings();
        if (drafts.some(p => !p.account_name.trim())) { setError('All postings must have an account.'); return; }
        if (drafts.some(p => !isValidAmount(p.amount))) { setError('Every posting needs a numeric amount.'); return; }

        const b = balance();
        if (b.state === 'unbalanced') { setError(`Postings do not balance. Difference: ${b.diff}`); return; }

        setSaving(true);
        try {
            const postingInputs: PostingInput[] = [];
            for (const p of drafts) {
                const accountId = await resolveAccountId(p.account_name);
                if (accountId === null) {
                    setError(`Account "${p.account_name.trim()}" does not exist. Pick an existing account from the list, or create it first.`);
                    return;
                }
                postingInputs.push({ account_id: accountId, currency: p.currency, amount: p.amount.trim() });
            }

            const body = {
                description: desc,
                status: status(),
                schedule_type: scheduleType(),
                interval_n: n,
                day_of_month: dom,
                start_date: startDate(),
                end_date: endDate() || null,
                postings: postingInputs,
                tags: tags(),
            };

            if (isEdit) {
                await updateRecurringTemplate(params.id!, { ...body, is_active: isActive() });
                navigate(`/recurring/${params.id}`);
            } else {
                const created = await createRecurringTemplate(body);
                navigate(`/recurring/${created.id}`);
            }
        } catch (e: any) {
            setError(e?.message ?? 'Failed to save recurring transaction.');
        } finally {
            setSaving(false);
        }
    };

    return (
        <div class="form-page recurring-form">
            <h1>{isEdit ? 'Edit Recurring Transaction' : 'New Recurring Transaction'}</h1>

            <Show when={error()}>
                <div class="form-error">{error()}</div>
            </Show>

            <div class="form-section">
                <div class="form-row">
                    <div class="form-field form-description">
                        <label>Description</label>
                        <input
                            type="text"
                            value={description()}
                            onInput={e => setDescription(e.currentTarget.value)}
                            placeholder="e.g. Rent"
                        />
                    </div>
                    <div class="form-field">
                        <label>Generated Status</label>
                        <select value={status()} onChange={e => setStatus(e.currentTarget.value)}>
                            <option value="pending">Pending</option>
                            <option value="posted">Posted</option>
                            <option value="cleared">Cleared</option>
                        </select>
                    </div>
                </div>

                <div class="form-row">
                    <div class="form-field">
                        <label>Schedule</label>
                        <select value={scheduleType()} onChange={e => setScheduleType(e.currentTarget.value as ScheduleType)}>
                            <For each={SCHEDULE_TYPES}>
                                {t => <option value={t.value}>{t.label}</option>}
                            </For>
                        </select>
                    </div>
                    <div class="form-field recurring-number-field">
                        <label>Interval (N)</label>
                        <input
                            type="number"
                            min="1"
                            value={intervalN()}
                            onInput={e => setIntervalN(e.currentTarget.value)}
                        />
                    </div>
                    <Show when={scheduleType() === 'monthly_on_day'}>
                        <div class="form-field recurring-number-field">
                            <label>Day of Month</label>
                            <input
                                type="number"
                                min="1"
                                max="31"
                                value={dayOfMonth()}
                                onInput={e => setDayOfMonth(e.currentTarget.value)}
                            />
                        </div>
                    </Show>
                    <div class="form-field">
                        <label>Start Date</label>
                        <DatePicker value={startDate()} onChange={setStartDate} />
                    </div>
                    <div class="form-field">
                        <label>End Date (optional)</label>
                        <DatePicker value={endDate()} onChange={setEndDate} />
                    </div>
                </div>

                <Show when={isEdit}>
                    <div class="form-field">
                        <label>
                            <input
                                type="checkbox"
                                checked={isActive()}
                                onChange={e => setIsActive(e.currentTarget.checked)}
                                style="margin-right: 8px"
                            />
                            Active (generate transactions on schedule)
                        </label>
                    </div>
                </Show>

                <div class="form-field">
                    <label>Tags</label>
                    <TagInput value={tags()} onChange={setTags} placeholder="key:value" />
                </div>
            </div>

            <div class="recurring-preview">
                <h3>Schedule Preview</h3>
                <SchedulePreview
                    dates={previewDates()}
                    loading={preview.loading}
                    emptyMessage={previewEmptyMessage()}
                />
            </div>

            <div class="postings-section">
                <div class="postings-header">
                    <h3>Postings</h3>
                    <Show when={balance().state === 'balanced' || balance().state === 'unbalanced' || balance().state === 'multi'}>
                        <span class={`balance-indicator ${balance().state === 'balanced' ? 'balanced' : balance().state === 'unbalanced' ? 'unbalanced' : ''}`}>
                            {balance().state === 'balanced'
                                ? '✓ Balanced'
                                : balance().state === 'unbalanced'
                                    ? `Unbalanced: ${balance().diff}`
                                    : 'Multi-currency'}
                        </span>
                    </Show>
                </div>
                <p class="recurring-hint">Every posting needs an existing account and an amount.</p>

                <div class="posting-row-wrapper">
                    <Index each={postings()}>
                        {(posting, i) => (
                            <div class="posting-row">
                                <div class="form-field row-account">
                                    <AutocompleteInput
                                        value={posting().account_name}
                                        options={accountOptions()}
                                        onChange={val => { updatePosting(i, { account_name: val }); searchAccounts(val); }}
                                        placeholder="Account name…"
                                    />
                                </div>

                                <div class="form-field row-currency">
                                    <select
                                        value={posting().currency}
                                        onChange={e => updatePosting(i, { currency: e.currentTarget.value })}
                                    >
                                        <For each={currencyOptions(posting().currency)}>
                                            {c => <option value={c}>{c}</option>}
                                        </For>
                                    </select>
                                </div>

                                <div class="form-field row-amount">
                                    <input
                                        type="text"
                                        inputmode="decimal"
                                        value={posting().amount}
                                        onInput={e => updatePosting(i, { amount: e.currentTarget.value })}
                                        placeholder="0.00"
                                    />
                                </div>

                                <button
                                    class="btn btn-secondary recurring-remove-posting"
                                    type="button"
                                    onClick={() => removePosting(i)}
                                    disabled={postings().length <= 2}
                                >
                                    ✕
                                </button>
                            </div>
                        )}
                    </Index>
                </div>

                <button class="btn btn-secondary recurring-add-posting" type="button" onClick={addPosting}>
                    + Add Posting
                </button>
            </div>

            <div class="form-actions recurring-form-actions">
                <button
                    class="btn btn-primary"
                    onClick={handleSubmit}
                    disabled={saving() || (isEdit && (existing.loading || !!existing.error))}
                >
                    {saving() ? 'Saving…' : isEdit ? 'Save Changes' : 'Create Recurring Transaction'}
                </button>
                <button class="btn btn-secondary" onClick={() => navigate(isEdit ? `/recurring/${params.id}` : '/recurring')}>
                    Cancel
                </button>
            </div>
        </div>
    );
}
