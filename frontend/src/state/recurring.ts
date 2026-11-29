import { ScheduleType } from '../api/types';

export const SCHEDULE_TYPES: { value: ScheduleType; label: string }[] = [
    { value: 'every_n_days', label: 'Every N Days' },
    { value: 'every_n_weeks', label: 'Every N Weeks' },
    { value: 'every_n_months', label: 'Every N Months' },
    { value: 'monthly_on_day', label: 'Monthly on Day' },
];

const UNITS: Record<ScheduleType, { singular: string; adverb: string }> = {
    every_n_days: { singular: 'day', adverb: 'Daily' },
    every_n_weeks: { singular: 'week', adverb: 'Weekly' },
    every_n_months: { singular: 'month', adverb: 'Monthly' },
    monthly_on_day: { singular: 'month', adverb: 'Monthly' },
};

/** 1 → "1st", 2 → "2nd", 11 → "11th", 22 → "22nd" */
export function ordinal(n: number): string {
    const lastTwo = n % 100;
    if (lastTwo >= 11 && lastTwo <= 13) return `${n}th`;
    switch (n % 10) {
        case 1: return `${n}st`;
        case 2: return `${n}nd`;
        case 3: return `${n}rd`;
        default: return `${n}th`;
    }
}

/** Human-readable schedule, e.g. "Monthly", "Every 2 weeks", "Every 3 months on the 15th". */
export function describeSchedule(t: {
    schedule_type: ScheduleType;
    interval_n: number;
    day_of_month: number | null;
}): string {
    const unit = UNITS[t.schedule_type];
    if (!unit) return `${String(t.schedule_type).replace(/_/g, ' ')} (${t.interval_n})`;

    const base = t.interval_n === 1 ? unit.adverb : `Every ${t.interval_n} ${unit.singular}s`;
    if (t.schedule_type === 'monthly_on_day' && t.day_of_month) {
        return `${base} on the ${ordinal(t.day_of_month)}`;
    }
    return base;
}
