import { expect, test } from 'vitest';
import { scheduleTimes } from '../src/lib/schedule.js';

const keys = (...now) => scheduleTimes(new Date(...now)).map(({ key }) => key);

test('offers the times still ahead today, tomorrow and on Monday', () => {
  // Wednesday, December 30, 2026.
  expect(keys(2026, 11, 30, 0, 30)).toEqual(['thisMorning', 'thisAfternoon', 'tomorrowMorning', 'tomorrowAfternoon', 'mondayMorning']);
  expect(keys(2026, 11, 30, 12, 55)).toContain('thisAfternoon');
  expect(keys(2026, 11, 30, 12, 56)).toEqual(['tomorrowMorning', 'tomorrowAfternoon', 'mondayMorning']);
  expect(scheduleTimes(new Date(2026, 11, 30, 15)).map(({ date }) => date)).toEqual([new Date(2026, 11, 31, 8), new Date(2026, 11, 31, 13), new Date(2027, 0, 4, 8)]);
});

test('leaves Monday out on a Sunday and means the next one on a Monday', () => {
  expect(keys(2027, 0, 3, 15)).toEqual(['tomorrowMorning', 'tomorrowAfternoon']);
  expect(scheduleTimes(new Date(2027, 0, 4, 15)).at(-1).date).toEqual(new Date(2027, 0, 11, 8));
});
