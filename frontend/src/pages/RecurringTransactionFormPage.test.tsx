/**
 * Tests for RecurringTransactionFormPage (create + edit).
 *
 * Covers the parts that differ from the transaction form:
 * - the backend does not create accounts for template postings, so typed names must resolve to
 *   an existing account id before saving
 * - every posting needs an amount (no auto-inferred last posting)
 * - PUT replaces the whole template, so edit must round-trip is_active
 * - day_of_month is only sent for monthly_on_day
 */
import { render, fireEvent, waitFor } from '@solidjs/testing-library';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { todayLocalDate } from '../state/dates';

const h = vi.hoisted(() => ({
    params: { id: undefined as string | undefined },
    navigate: vi.fn(),
    createRecurringTemplate: vi.fn(),
    updateRecurringTemplate: vi.fn(),
    getRecurringTemplate: vi.fn(),
    previewSchedule: vi.fn(),
    getAccounts: vi.fn(),
}));

vi.mock('@solidjs/router', () => ({
    useParams: () => h.params,
    useNavigate: () => h.navigate,
}));
vi.mock('../api/recurring', () => ({
    createRecurringTemplate: (data: any) => h.createRecurringTemplate(data),
    updateRecurringTemplate: (id: string, data: any) => h.updateRecurringTemplate(id, data),
    getRecurringTemplate: (id: string) => h.getRecurringTemplate(id),
    previewSchedule: (data: any) => h.previewSchedule(data),
}));
vi.mock('../api/account', () => ({
    getAccounts: (params: any) => h.getAccounts(params),
}));
vi.mock('../api/settings', () => ({
    getSettings: vi.fn().mockResolvedValue([
        { key: 'default_currency', value: 'USD' },
        { key: 'available_currencies', value: '["USD","EUR"]' },
    ]),
}));

import RecurringTransactionFormPage from './RecurringTransactionFormPage';

// Backend ids are JSON numbers.
const ACCOUNTS = [
    { id: 5, full_name: 'Assets:Checking' },
    { id: 6, full_name: 'Expenses:Rent' },
];

const TEMPLATE = {
    id: 7,
    description: 'Rent',
    status: 'posted',
    schedule_type: 'monthly_on_day',
    interval_n: 1,
    day_of_month: 1,
    start_date: '2026-01-01',
    end_date: null,
    last_generated_date: '2026-11-01',
    is_active: false,
    postings: [
        { id: 1, template_id: 7, account_id: 6, account_full_name: 'Expenses:Rent', currency: 'USD', amount: '1500' },
        { id: 2, template_id: 7, account_id: 5, account_full_name: 'Assets:Checking', currency: 'USD', amount: '-1500' },
    ],
    tags: [{ id: 1, key: 'type', value: 'housing' }],
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
};

const type = (el: Element, value: string) => fireEvent.input(el, { target: { value } });
const accountInputs = (c: HTMLElement) => Array.from(c.querySelectorAll<HTMLInputElement>('input.autocomplete-input'));
const amountInputs = (c: HTMLElement) => Array.from(c.querySelectorAll<HTMLInputElement>('input[placeholder="0.00"]'));
const dateInputs = (c: HTMLElement) => Array.from(c.querySelectorAll<HTMLInputElement>('input.date-picker-input'));
const submitButton = (c: HTMLElement) => c.querySelector('.form-actions .btn-primary') as HTMLButtonElement;

/** Fills a valid Rent / -Rent pair of postings. */
function fillValidPostings(c: HTMLElement) {
    const [a0, a1] = accountInputs(c);
    const [m0, m1] = amountInputs(c);
    type(a0, 'Expenses:Rent');
    type(m0, '1500.00');
    type(a1, 'Assets:Checking');
    type(m1, '-1500.00');
}

beforeEach(() => {
    vi.clearAllMocks();
    h.params.id = undefined;
    h.createRecurringTemplate.mockResolvedValue({ id: 42 });
    h.updateRecurringTemplate.mockResolvedValue({ id: 7 });
    h.getRecurringTemplate.mockResolvedValue(TEMPLATE);
    h.previewSchedule.mockResolvedValue({ scheduled_dates: ['2026-12-01', '2027-01-01'] });
    h.getAccounts.mockImplementation(async ({ account_name }: { account_name: string }) => ({
        data: ACCOUNTS.filter(a => a.full_name.toLowerCase().includes(account_name.toLowerCase())),
        meta: { page: 1, per_page: 100, total: 0, totalPages: 1 },
    }));
});

describe('RecurringTransactionFormPage — new', () => {
    it('renders the new heading, two empty postings and no Active checkbox', () => {
        const { getByText, container } = render(() => <RecurringTransactionFormPage />);
        expect(getByText('New Recurring Transaction')).toBeTruthy();
        expect(accountInputs(container)).toHaveLength(2);
        expect(container.querySelector('input[type="checkbox"]')).toBeNull();
    });

    it('does not request the template for /recurring/new', () => {
        render(() => <RecurringTransactionFormPage />);
        expect(h.getRecurringTemplate).not.toHaveBeenCalled();
    });

    it('requires a description', async () => {
        const { container, findByText } = render(() => <RecurringTransactionFormPage />);
        fireEvent.click(submitButton(container));
        expect(await findByText('Description is required.')).toBeTruthy();
        expect(h.createRecurringTemplate).not.toHaveBeenCalled();
    });

    it('requires a day of month for monthly_on_day', async () => {
        const { container, findByText, getByPlaceholderText, getByDisplayValue } = render(() => <RecurringTransactionFormPage />);
        type(getByPlaceholderText('e.g. Rent'), 'Rent');
        fireEvent.change(getByDisplayValue('Every N Months'), { target: { value: 'monthly_on_day' } });
        fireEvent.click(submitButton(container));
        expect(await findByText('Day of month must be a whole number from 1 to 31.')).toBeTruthy();
    });

    it('rejects an end date before the start date', async () => {
        const { container, findByText, getByPlaceholderText } = render(() => <RecurringTransactionFormPage />);
        type(getByPlaceholderText('e.g. Rent'), 'Rent');
        const [start, end] = dateInputs(container);
        type(start, '2026-06-01');
        type(end, '2026-05-01');
        fireEvent.click(submitButton(container));
        expect(await findByText('End date must be on or after the start date.')).toBeTruthy();
    });

    it('requires an account on every posting', async () => {
        const { container, findByText, getByPlaceholderText } = render(() => <RecurringTransactionFormPage />);
        type(getByPlaceholderText('e.g. Rent'), 'Rent');
        fireEvent.click(submitButton(container));
        expect(await findByText('All postings must have an account.')).toBeTruthy();
    });

    it('requires an amount on every posting (no auto-inferred last posting)', async () => {
        const { container, findByText, getByPlaceholderText } = render(() => <RecurringTransactionFormPage />);
        type(getByPlaceholderText('e.g. Rent'), 'Rent');
        const [a0, a1] = accountInputs(container);
        type(a0, 'Expenses:Rent');
        type(a1, 'Assets:Checking');
        type(amountInputs(container)[0], '1500.00'); // second amount left blank
        fireEvent.click(submitButton(container));
        expect(await findByText('Every posting needs a numeric amount.')).toBeTruthy();
        expect(h.createRecurringTemplate).not.toHaveBeenCalled();
    });

    it('shows the balance indicator and blocks unbalanced single-currency postings', async () => {
        const { container, findByText, getByPlaceholderText } = render(() => <RecurringTransactionFormPage />);
        type(getByPlaceholderText('e.g. Rent'), 'Rent');
        const [a0, a1] = accountInputs(container);
        const [m0, m1] = amountInputs(container);
        type(a0, 'Expenses:Rent');
        type(a1, 'Assets:Checking');

        type(m0, '50.00');
        type(m1, '-30.00');
        expect(await findByText('Unbalanced: 20')).toBeTruthy();
        fireEvent.click(submitButton(container));
        expect(await findByText('Postings do not balance. Difference: 20')).toBeTruthy();
        expect(h.createRecurringTemplate).not.toHaveBeenCalled();

        type(m1, '-50.00');
        expect(await findByText('✓ Balanced')).toBeTruthy();
    });

    it('refuses an account that does not exist instead of sending account_id 0', async () => {
        const { container, findByText, getByPlaceholderText } = render(() => <RecurringTransactionFormPage />);
        type(getByPlaceholderText('e.g. Rent'), 'Rent');
        const [a0, a1] = accountInputs(container);
        const [m0, m1] = amountInputs(container);
        type(a0, 'Assets:Nope');
        type(a1, 'Expenses:Rent');
        type(m0, '-50');
        type(m1, '50');
        fireEvent.click(submitButton(container));
        expect(await findByText(/Account "Assets:Nope" does not exist/)).toBeTruthy();
        expect(h.createRecurringTemplate).not.toHaveBeenCalled();
    });

    it('creates the template with resolved account ids and navigates to its detail page', async () => {
        const { container, getByPlaceholderText, getByDisplayValue } = render(() => <RecurringTransactionFormPage />);
        type(getByPlaceholderText('e.g. Rent'), 'Rent');
        fireEvent.change(getByDisplayValue('Every N Months'), { target: { value: 'monthly_on_day' } });
        type(container.querySelector('input[max="31"]')!, '1');
        fillValidPostings(container);

        fireEvent.click(submitButton(container));

        await waitFor(() => expect(h.createRecurringTemplate).toHaveBeenCalledTimes(1));
        expect(h.createRecurringTemplate).toHaveBeenCalledWith({
            description: 'Rent',
            status: 'pending',
            schedule_type: 'monthly_on_day',
            interval_n: 1,
            day_of_month: 1,
            start_date: todayLocalDate(),
            end_date: null,
            postings: [
                { account_id: 6, currency: 'USD', amount: '1500.00' },
                { account_id: 5, currency: 'USD', amount: '-1500.00' },
            ],
            tags: [],
        });
        await waitFor(() => expect(h.navigate).toHaveBeenCalledWith('/recurring/42'));
    });

    it('sends day_of_month null when the schedule type is not monthly_on_day, even after typing a day', async () => {
        const { container, getByPlaceholderText, getByDisplayValue } = render(() => <RecurringTransactionFormPage />);
        type(getByPlaceholderText('e.g. Rent'), 'Rent');

        fireEvent.change(getByDisplayValue('Every N Months'), { target: { value: 'monthly_on_day' } });
        type(container.querySelector('input[max="31"]')!, '15');
        fireEvent.change(getByDisplayValue('Monthly on Day'), { target: { value: 'every_n_weeks' } });
        fillValidPostings(container);

        fireEvent.click(submitButton(container));

        await waitFor(() => expect(h.createRecurringTemplate).toHaveBeenCalledTimes(1));
        const body = h.createRecurringTemplate.mock.calls[0][0];
        expect(body.schedule_type).toBe('every_n_weeks');
        expect(body.day_of_month).toBeNull();
    });

    it('shows the backend error message when saving fails', async () => {
        h.createRecurringTemplate.mockRejectedValue(new Error('invalid status: nope'));
        const { container, findByText, getByPlaceholderText } = render(() => <RecurringTransactionFormPage />);
        type(getByPlaceholderText('e.g. Rent'), 'Rent');
        fillValidPostings(container);
        fireEvent.click(submitButton(container));
        expect(await findByText('invalid status: nope')).toBeTruthy();
        expect(h.navigate).not.toHaveBeenCalled();
    });
});

describe('RecurringTransactionFormPage — schedule preview', () => {
    it('previews the schedule from the form values', async () => {
        const { findByText } = render(() => <RecurringTransactionFormPage />);
        expect(await findByText('2026-12-01')).toBeTruthy();
        expect(h.previewSchedule).toHaveBeenCalledWith({
            schedule_type: 'every_n_months',
            interval_n: 1,
            day_of_month: null,
            start_date: todayLocalDate(),
            end_date: null,
            count: 8,
        });
    });

    it('does not call the backend while the schedule is incomplete', async () => {
        const { findByText, getByDisplayValue } = render(() => <RecurringTransactionFormPage />);
        await findByText('2026-12-01');
        h.previewSchedule.mockClear();

        fireEvent.change(getByDisplayValue('Every N Months'), { target: { value: 'monthly_on_day' } }); // no day yet
        expect(await findByText('Complete the schedule to preview its dates.')).toBeTruthy();
        expect(h.previewSchedule).not.toHaveBeenCalled();
    });
});

describe('RecurringTransactionFormPage — edit', () => {
    beforeEach(() => { h.params.id = '7'; });

    it('populates every field from the existing template', async () => {
        const { container, getByText, findByDisplayValue } = render(() => <RecurringTransactionFormPage />);
        expect(await findByDisplayValue('Rent')).toBeTruthy();

        expect(getByText('Edit Recurring Transaction')).toBeTruthy();
        expect(h.getRecurringTemplate).toHaveBeenCalledWith('7');
        expect(accountInputs(container).map(i => i.value)).toEqual(['Expenses:Rent', 'Assets:Checking']);
        expect(amountInputs(container).map(i => i.value)).toEqual(['1500', '-1500']);
        expect(container.querySelector<HTMLInputElement>('input[type="checkbox"]')!.checked).toBe(false);
        expect(container.textContent).toContain('type:housing');
    });

    it('saves with PUT semantics: full body, is_active preserved, ids taken from the loaded postings', async () => {
        const { container, findByDisplayValue } = render(() => <RecurringTransactionFormPage />);
        await findByDisplayValue('Rent');

        fireEvent.click(submitButton(container));

        await waitFor(() => expect(h.updateRecurringTemplate).toHaveBeenCalledTimes(1));
        expect(h.updateRecurringTemplate).toHaveBeenCalledWith('7', {
            description: 'Rent',
            status: 'posted',
            schedule_type: 'monthly_on_day',
            interval_n: 1,
            day_of_month: 1,
            start_date: '2026-01-01',
            end_date: null,
            is_active: false,
            postings: [
                { account_id: 6, currency: 'USD', amount: '1500' },
                { account_id: 5, currency: 'USD', amount: '-1500' },
            ],
            tags: [{ key: 'type', value: 'housing' }],
        });
        expect(h.getAccounts).not.toHaveBeenCalled();
        await waitFor(() => expect(h.navigate).toHaveBeenCalledWith('/recurring/7'));
    });

    it('can reactivate a paused template', async () => {
        const { container, findByDisplayValue } = render(() => <RecurringTransactionFormPage />);
        await findByDisplayValue('Rent');

        fireEvent.click(container.querySelector('input[type="checkbox"]')!);
        fireEvent.click(submitButton(container));

        await waitFor(() => expect(h.updateRecurringTemplate).toHaveBeenCalledTimes(1));
        expect(h.updateRecurringTemplate.mock.calls[0][1].is_active).toBe(true);
    });

    it('shows the load error and disables saving when the template cannot be loaded', async () => {
        h.getRecurringTemplate.mockRejectedValue(new Error('template with id 7 not found'));
        const { container, findByText } = render(() => <RecurringTransactionFormPage />);
        expect(await findByText('template with id 7 not found')).toBeTruthy();
        expect(submitButton(container).disabled).toBe(true);
    });

    it('cancels back to the detail page', async () => {
        const { getByText, findByDisplayValue } = render(() => <RecurringTransactionFormPage />);
        await findByDisplayValue('Rent');
        fireEvent.click(getByText('Cancel'));
        expect(h.navigate).toHaveBeenCalledWith('/recurring/7');
    });
});
