/**
 * Tests for RecurringTransactionDetail (view-only; creating/editing lives in RecurringTransactionFormPage).
 */
import { render, fireEvent, waitFor } from '@solidjs/testing-library';
import { describe, it, expect, vi, beforeEach } from 'vitest';

const h = vi.hoisted(() => ({
    params: { id: '7' },
    navigate: vi.fn(),
    getRecurringTemplate: vi.fn(),
    deleteRecurringTemplate: vi.fn(),
    previewSchedule: vi.fn(),
}));

vi.mock('@solidjs/router', () => ({
    useParams: () => h.params,
    useNavigate: () => h.navigate,
}));
vi.mock('../api/recurring', () => ({
    getRecurringTemplate: (id: string) => h.getRecurringTemplate(id),
    deleteRecurringTemplate: (id: string) => h.deleteRecurringTemplate(id),
    previewSchedule: (data: any) => h.previewSchedule(data),
}));

import RecurringTransactionDetail from './RecurringTransactionDetail';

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
    is_active: true,
    postings: [
        { id: 1, template_id: 7, account_id: 6, account_full_name: 'Expenses:Rent', currency: 'USD', amount: '1500' },
        { id: 2, template_id: 7, account_id: 5, account_full_name: 'Assets:Checking', currency: 'USD', amount: '-1500' },
    ],
    tags: [{ id: 1, key: 'type', value: 'housing' }],
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
};

const previewTexts = (c: HTMLElement) =>
    Array.from(c.querySelectorAll('.schedule-preview li')).map(li => li.textContent);

beforeEach(() => {
    vi.clearAllMocks();
    h.getRecurringTemplate.mockResolvedValue(TEMPLATE);
    h.deleteRecurringTemplate.mockResolvedValue(undefined);
    h.previewSchedule.mockResolvedValue({ scheduled_dates: ['2026-11-01', '2026-12-01', '2027-01-01'] });
});

describe('RecurringTransactionDetail', () => {
    it('shows the template details', async () => {
        const { findByText, getByText, container } = render(() => <RecurringTransactionDetail />);
        expect(await findByText('Rent')).toBeTruthy();

        expect(h.getRecurringTemplate).toHaveBeenCalledWith('7');
        expect(getByText('Active')).toBeTruthy();
        expect(getByText('Monthly on the 1st')).toBeTruthy();
        expect(getByText('2026-01-01 → ongoing')).toBeTruthy();
        expect(getByText('Expenses:Rent').getAttribute('href')).toBe('/accounts/6');
        expect(getByText('$1,500.00')).toBeTruthy();
        expect(getByText('-$1,500.00')).toBeTruthy();
        expect(container.querySelector('a.tag-chip')!.getAttribute('href')).toBe('/tags/type/housing');
    });

    it('previews from last_generated_date and drops that already-generated date', async () => {
        const { container } = render(() => <RecurringTransactionDetail />);
        await waitFor(() => expect(previewTexts(container)).toEqual(['2026-12-01', '2027-01-01']));

        expect(h.previewSchedule).toHaveBeenCalledWith({
            schedule_type: 'monthly_on_day',
            interval_n: 1,
            day_of_month: 1,
            start_date: '2026-11-01',
            end_date: null,
            count: 9, // 8 upcoming + the dropped already-generated date
        });
    });

    it('previews from the start date, keeping every date, when nothing has been generated yet', async () => {
        h.getRecurringTemplate.mockResolvedValue({ ...TEMPLATE, last_generated_date: null });
        const { container, findByText } = render(() => <RecurringTransactionDetail />);
        expect(await findByText('Not yet')).toBeTruthy();
        await waitFor(() => expect(previewTexts(container)).toEqual(['2026-11-01', '2026-12-01', '2027-01-01']));

        expect(h.previewSchedule).toHaveBeenCalledWith(expect.objectContaining({ start_date: '2026-01-01', count: 8 }));
    });

    it('warns that a paused template will not generate its upcoming dates', async () => {
        h.getRecurringTemplate.mockResolvedValue({ ...TEMPLATE, is_active: false });
        const { findByText, getByText } = render(() => <RecurringTransactionDetail />);
        expect(await findByText('Paused')).toBeTruthy();
        expect(getByText(/none of these dates will be generated/)).toBeTruthy();
    });

    it('survives a null tags list', async () => {
        h.getRecurringTemplate.mockResolvedValue({ ...TEMPLATE, tags: null });
        const { findByText } = render(() => <RecurringTransactionDetail />);
        expect(await findByText('No tags')).toBeTruthy();
    });

    it('opens the edit page', async () => {
        const { findByText } = render(() => <RecurringTransactionDetail />);
        fireEvent.click(await findByText('Edit'));
        expect(h.navigate).toHaveBeenCalledWith('/recurring/7/edit');
    });

    it('deletes after confirmation and returns to the list', async () => {
        const { findByText, getAllByText } = render(() => <RecurringTransactionDetail />);
        await findByText('Rent');

        fireEvent.click(getAllByText('Delete')[0]);
        expect(h.deleteRecurringTemplate).not.toHaveBeenCalled();
        fireEvent.click(getAllByText('Delete')[1]); // confirm button in the dialog

        await waitFor(() => expect(h.deleteRecurringTemplate).toHaveBeenCalledWith('7'));
        await waitFor(() => expect(h.navigate).toHaveBeenCalledWith('/recurring'));
    });

    it('keeps the dialog open and shows the error when deleting fails', async () => {
        h.deleteRecurringTemplate.mockRejectedValue(new Error('database is locked'));
        const { findByText, getAllByText } = render(() => <RecurringTransactionDetail />);
        await findByText('Rent');

        fireEvent.click(getAllByText('Delete')[0]);
        fireEvent.click(getAllByText('Delete')[1]);

        expect(await findByText('database is locked')).toBeTruthy();
        expect(h.navigate).not.toHaveBeenCalled();
    });

    it('shows the error with a Back button when the template cannot be loaded', async () => {
        h.getRecurringTemplate.mockRejectedValue(new Error('template with id 7 not found'));
        const { findByText, getByText } = render(() => <RecurringTransactionDetail />);
        expect(await findByText('template with id 7 not found')).toBeTruthy();

        fireEvent.click(getByText('Back'));
        expect(h.navigate).toHaveBeenCalledWith('/recurring');
    });
});
