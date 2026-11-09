import { fetchApi } from './client';
import { Budget, PaginatedResult } from './types';

export async function getBudgets(params?: {
  period?: string;
  page?: number;
  per_page?: number;
}): Promise<PaginatedResult<Budget>> {
  const url = new URL('/budgets', window.location.origin);
  if (params?.period) url.searchParams.append('period', params.period);
  if (params?.page) url.searchParams.append('page', params.page.toString());
  if (params?.per_page) url.searchParams.append('per_page', params.per_page.toString());
  return fetchApi<PaginatedResult<Budget>>(url.pathname + url.search);
}

export async function getBudget(id: string): Promise<Budget> {
  return fetchApi<Budget>(`/budgets/${id}`);
}

export async function createBudget(data: {
  name: string;
  direction: string;
  period: string;
  currency: string;
  target_amount: string;
  account_ids: number[];
  tag_ids: number[];
}): Promise<Budget> {
  return fetchApi<Budget>('/budgets', {
    method: 'POST',
    body: JSON.stringify(data),
  });
}

export async function updateBudget(id: string, data: {
  name?: string;
  direction?: string;
  period?: string;
  currency?: string;
  target_amount?: string;
  account_ids?: number[];
  tag_ids?: number[];
}): Promise<Budget> {
  return fetchApi<Budget>(`/budgets/${id}`, {
    method: 'PUT',
    body: JSON.stringify(data),
  });
}

export async function deleteBudget(id: string): Promise<void> {
  await fetchApi<void>(`/budgets/${id}`, {
    method: 'DELETE',
  });
}

export async function getBudgetSpending(
  budgetId: string,
  budgetPeriod: string
): Promise<{ current_amount: string, percent: string }> {
  let { start, end } = currentBudgetPeriod(budgetPeriod);
  const url = new URL(`/budgets/${budgetId}/compute-current`, window.location.origin);
  url.searchParams.append('date_from', start);
  url.searchParams.append('date_to', end);
  return fetchApi<{ current_amount: string, percent: string }>(url.pathname + url.search);
}

export function currentBudgetPeriod(budgetPeriod: string) {
  const now = new Date();
  const y = now.getFullYear();
  const m = now.getMonth();
  let mStart, mEnd, dStart, dEnd;
  switch (budgetPeriod) {
    case "weekly": {
      const offset = (now.getDay() + 6) % 7;
      mStart = m;
      dStart = now.getDate() - offset;
      mEnd = m;
      dEnd = now.getDate() - offset + 6;
    }
    case "monthly":
      mStart = m;
      dStart = 1;
      mEnd = m + 1;
      dEnd = 0;
    case "yearly":
      mStart = 0;
      mEnd = 1;
      mEnd = 11;
      dEnd = 31;
    default:
      mStart = m;
      dStart = 1;
      mEnd = m + 1;
      dEnd = 0;
  }
  return {
    start: new Date(y, mStart - 1, dStart).toLocaleDateString("en-CA"),
    end: new Date(y, mEnd - 1, dEnd).toLocaleDateString("en-CA"),
  };
}

