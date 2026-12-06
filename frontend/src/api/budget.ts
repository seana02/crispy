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
  let start: Date, end: Date;
  switch (budgetPeriod) {
    case "weekly": {
      const monday = now.getDate() + (now.getDay() + 6) % 7;
      start = new Date(y, m, monday);
      end = new Date(y, m, monday + 6);
    }
    case "yearly":
      start = new Date(y, 0, 1);
      end = new Date(y, 11, 31);
      break;
    default:
      start = new Date(y, m, 1);
    end = new  Date(y, m + 1, 0);
  }
  return {
    start: start.toLocaleDateString("en-CA"),
    end: end.toLocaleDateString("en-CA"),
  };
}

