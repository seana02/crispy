import { fetchApi } from './client';
import { RecurringTemplate, RecurringTemplateInput, RecurringTemplateUpdate, ScheduleType, PaginatedResult } from './types';

export async function getRecurringTemplates(params?: {
  page?: number;
  per_page?: number;
}): Promise<PaginatedResult<RecurringTemplate>> {
  const url = new URL('/recurring-templates', window.location.origin);
  if (params?.page) url.searchParams.append('page', params.page.toString());
  if (params?.per_page) url.searchParams.append('per_page', params.per_page.toString());
  return fetchApi<PaginatedResult<RecurringTemplate>>(url.pathname + url.search);
}

export async function getRecurringTemplate(id: string): Promise<RecurringTemplate> {
  return fetchApi<RecurringTemplate>(`/recurring-templates/${id}`);
}

export async function createRecurringTemplate(data: RecurringTemplateInput): Promise<RecurringTemplate> {
  return fetchApi<RecurringTemplate>('/recurring-templates', {
    method: 'POST',
    body: JSON.stringify(data),
  });
}

export async function updateRecurringTemplate(
  id: string,
  data: RecurringTemplateUpdate
): Promise<RecurringTemplate> {
  return fetchApi<RecurringTemplate>(`/recurring-templates/${id}`, {
    method: 'PUT',
    body: JSON.stringify(data),
  });
}

export async function deleteRecurringTemplate(id: string): Promise<void> {
  await fetchApi<void>(`/recurring-templates/${id}`, {
    method: 'DELETE',
  });
}

export async function generateDueTransactions(asOfDate: string): Promise<{ generated: number }> {
  return fetchApi<{ generated: number }>('/recurring-templates/generate', {
    method: 'POST',
    body: JSON.stringify({ as_of_date: asOfDate }),
  });
}

export async function previewSchedule(data: {
  schedule_type: ScheduleType;
  interval_n: number;
  day_of_month?: number | null;
  start_date: string;
  end_date?: string | null;
  count?: number;
}): Promise<{ scheduled_dates: string[] | null }> {
  return fetchApi<{ scheduled_dates: string[] | null }>('/recurring-templates/preview', {
    method: 'POST',
    body: JSON.stringify(data),
  });
}
