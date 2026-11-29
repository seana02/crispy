import { describe, it, expect } from 'vitest';
import { describeSchedule, ordinal } from './recurring';

describe('ordinal', () => {
    it.each([
        [1, '1st'], [2, '2nd'], [3, '3rd'], [4, '4th'],
        [11, '11th'], [12, '12th'], [13, '13th'],
        [21, '21st'], [22, '22nd'], [23, '23rd'], [31, '31st'],
    ])('%i → %s', (n, expected) => {
        expect(ordinal(n)).toBe(expected);
    });
});

describe('describeSchedule', () => {
    it('uses a single word when the interval is 1', () => {
        expect(describeSchedule({ schedule_type: 'every_n_days', interval_n: 1, day_of_month: null })).toBe('Daily');
        expect(describeSchedule({ schedule_type: 'every_n_weeks', interval_n: 1, day_of_month: null })).toBe('Weekly');
        expect(describeSchedule({ schedule_type: 'every_n_months', interval_n: 1, day_of_month: null })).toBe('Monthly');
    });

    it('pluralises the unit when the interval is greater than 1', () => {
        expect(describeSchedule({ schedule_type: 'every_n_days', interval_n: 10, day_of_month: null })).toBe('Every 10 days');
        expect(describeSchedule({ schedule_type: 'every_n_weeks', interval_n: 2, day_of_month: null })).toBe('Every 2 weeks');
        expect(describeSchedule({ schedule_type: 'every_n_months', interval_n: 3, day_of_month: null })).toBe('Every 3 months');
    });

    it('adds the day of month for monthly_on_day', () => {
        expect(describeSchedule({ schedule_type: 'monthly_on_day', interval_n: 1, day_of_month: 1 })).toBe('Monthly on the 1st');
        expect(describeSchedule({ schedule_type: 'monthly_on_day', interval_n: 3, day_of_month: 15 })).toBe('Every 3 months on the 15th');
    });

    it('ignores a stale day_of_month for other schedule types', () => {
        expect(describeSchedule({ schedule_type: 'every_n_months', interval_n: 1, day_of_month: 15 })).toBe('Monthly');
    });

    it('falls back gracefully for an unknown schedule type', () => {
        expect(describeSchedule({ schedule_type: 'every_other_blue_moon' as any, interval_n: 2, day_of_month: null }))
            .toBe('every other blue moon (2)');
    });
});
