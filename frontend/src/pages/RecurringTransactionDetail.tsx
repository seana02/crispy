import { createResource, createSignal, Show, For, Match, Switch } from 'solid-js';
import { useParams, useNavigate, A } from '@solidjs/router';
import { getRecurringTemplate, deleteRecurringTemplate, previewSchedule } from '../api/recurring';
import { ConfirmDialog } from '../components/layout/ConfirmDialog';
import { SchedulePreview } from '../components/lists/SchedulePreview';
import { describeSchedule } from '../state/recurring';
import { formatCurrency } from '../state/decimal';
import './RecurringTransactionDetail.css';

const UPCOMING_COUNT = 8;

export default function RecurringTransactionDetail() {
    const params = useParams<{ id: string }>();
    const navigate = useNavigate();

    const [isDeleteDialogOpen, setIsDeleteDialogOpen] = createSignal(false);
    const [deleteError, setDeleteError] = createSignal<string | null>(null);

    const [template] = createResource(() => params.id, getRecurringTemplate);

    // The backend generates the next transaction one step after last_generated_date (or on
    // start_date if nothing has been generated yet), so preview from there. The preview
    // always includes its own start date as the first entry, which is already generated
    // when last_generated_date is set, so drop it.
    const [upcoming] = createResource(
        () => (template.state === 'ready' ? template() : undefined),
        async (t) => {
            const skipFirst = !!t.last_generated_date;
            const result = await previewSchedule({
                schedule_type: t.schedule_type,
                interval_n: t.interval_n,
                day_of_month: t.schedule_type === 'every_n_months' ? Number(t.start_date.slice(8, 10)) : t.day_of_month,
                start_date: t.last_generated_date ?? t.start_date,
                end_date: t.end_date,
                count: UPCOMING_COUNT + (skipFirst ? 1 : 0),
            });
            const dates = result.scheduled_dates ?? [];
            return skipFirst ? dates.slice(1) : dates;
        },
    );
    const upcomingDates = () => (upcoming.error ? [] : (upcoming() ?? []));

    const handleDelete = async () => {
        setDeleteError(null);
        try {
            await deleteRecurringTemplate(params.id);
            setIsDeleteDialogOpen(false);
            navigate('/recurring');
        } catch (e: any) {
            setDeleteError(e?.message ?? 'Failed to delete recurring transaction.');
        }
    }

    const closeDeleteDialog = () => {
        setIsDeleteDialogOpen(false);
        setDeleteError(null);
    }
    return (
        <div class="recurring-detail">
            <Switch fallback={<p class="recurring-detail-muted">Loading...</p>}>
                <Match when={template.error}>
                    <div class="recurring-detail-error">
                        {template.error?.message ?? 'Failed to load recurring transaction.'}
                    </div>
                    <div class="recurring-detail-actions">
                        <button class="btn btn-secondary" onClick={() => navigate('/recurring')}>Back</button>
                    </div>
                </Match>
                <Match when={template()}>
                    {(t) => (
                        <>
                            <div class="recurring-detail-header">
                                <h1 class="recurring-detail-title">
                                    {t().description}
                                    <span class={`status-badge ${t().is_active ? 'posted' : 'pending'}`}>
                                        {t().is_active ? 'Active' : 'Paused'}
                                    </span>
                                </h1>
                                <div class="recurring-detail-actions">
                                    <button class="btn btn-primary" onClick={() => navigate(`/recurring/${t().id}/edit`)}>Edit</button>
                                    <button class="btn btn-danger" onClick={() => setIsDeleteDialogOpen(true)}>Delete</button>
                                    <button class="btn btn-secondary" onClick={() => navigate('/recurring')}>Back</button>
                                </div>
                            </div>
                            <div class="recurring-detail-stats">
                                <div class="recurring-detail-stat">
                                    <div class="recurring-detail-label">Schedule</div>
                                    <div class="recurring-detail-value">{describeSchedule(t())}</div>
                                </div>
                                <div class="recurring-detail-stat">
                                    <div class="recurring-detail-label">Period</div>
                                    <div class="recurring-detail-value">{t().start_date} → {t().end_date ?? 'ongoing'}</div>
                                </div>
                                <div class="recurring-detail-stat">
                                    <div class="recurring-detail-label">Last generated</div>
                                    <div class="recurring-detail-value">{t().last_generated_date ?? 'Not yet'}</div>
                                </div>
                                <div class="recurring-detail-stat">
                                    <div class="recurring-detail-label">Generated as</div>
                                    <div class="recurring-detail-value">
                                        <span class={`status-badge ${t().status}`}>{t().status}</span>
                                    </div>
                                </div>
                            </div>
                            <div class="recurring-detail-card">
                                <div class="recurring-detail-label">Tags</div>
                                <Show
                                    when={(t().tags ?? []).length > 0}
                                    fallback={<span class="recurring-detail-muted">No tags</span>}
                                >
                                    <div class="recurring-detail-tags">
                                        <For each={t().tags}>
                                            {(tag) => (
                                                <a class="tag-chip" href={`/tags/${encodeURIComponent(tag.key)}/${encodeURIComponent(tag.value)}`}>
                                                    {tag.key}:{tag.value}
                                                </a>
                                            )}
                                        </For>
                                    </div>
                                </Show>
                            </div>
                            <div class="recurring-detail-card">
                                <h3>Postings</h3>
                                <div class="recurring-detail-postings">
                                    <For each={t().postings ?? []}>
                                        {(posting) => (
                                            <div class="recurring-detail-posting">
                                                <a class="recurring-detail-posting-account" href={`/accounts/${posting.account_id}`}>
                                                    {posting.account_full_name || posting.account_id}
                                                </a>
                                                <span class="amount">{formatCurrency(posting.amount, posting.currency)}</span>
                                            </div>
                                        )}
                                    </For>
                                </div>
                            </div>

                            <div class="recurring-detail-card">
                                <h3>Upcoming</h3>
                                <Show when={!t().is_active}>
                                    <p class="recurring-detail-muted recurring-detail-note">
                                        This template is paused, so none of these dates will be generated until it is reactivated.
                                    </p>
                                </Show>
                                <SchedulePreview
                                    dates={upcomingDates()}
                                    loading={upcoming.loading}
                                    emptyMessage={upcoming.error ? 'Could not load the schedule preview.' : 'No upcoming occurrences.'}
                                />
                            </div>
                        </>
                    )}
                </Match>
            </Switch>

            <ConfirmDialog
                isOpen={isDeleteDialogOpen()}
                title="Delete Recurring Transaction"
                message="Are you sure you want to delete this recurring transaction? Transactions it already generated are kept."
                variant="danger"
                confirmText="Delete"
                cancelText="Cancel"
                error={deleteError()}
                onConfirm={handleDelete}
                onCancel={closeDeleteDialog}
            />
        </div>
    );
}
