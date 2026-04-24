import { describe, it, expect } from 'vitest';
import { isWithinHours, tenantLocalParts } from '../is-within-hours.js';

function at(iso: string): Date {
  return new Date(iso);
}

describe('tenantLocalParts', () => {
  it('converts a UTC Wednesday 14:00 to IST Wednesday 19:30', () => {
    const parts = tenantLocalParts('Asia/Kolkata', at('2026-04-15T14:00:00Z'));
    expect(parts.day).toBe(3); // Wed
    expect(parts.minutes).toBe(19 * 60 + 30);
  });

  it('crosses midnight boundary correctly (UTC 22:00 Sat → IST 03:30 Sun)', () => {
    const parts = tenantLocalParts('Asia/Kolkata', at('2026-04-18T22:00:00Z'));
    expect(parts.day).toBe(0); // Sun
    expect(parts.minutes).toBe(3 * 60 + 30);
  });
});

describe('isWithinHours', () => {
  const monFriNineToSix = {
    timezone: 'Asia/Kolkata',
    hoursOfOperation: [
      { day: 1, start: '09:00', end: '18:00' },
      { day: 2, start: '09:00', end: '18:00' },
      { day: 3, start: '09:00', end: '18:00' },
      { day: 4, start: '09:00', end: '18:00' },
      { day: 5, start: '09:00', end: '18:00' },
    ],
  };

  it('returns true during a configured weekday window', () => {
    // Wed 11:30 UTC → Wed 17:00 IST → within 09:00-18:00 window
    expect(isWithinHours(monFriNineToSix, at('2026-04-15T11:30:00Z'))).toBe(true);
  });

  it('returns false outside a configured window (late evening)', () => {
    // Wed 15:00 UTC → Wed 20:30 IST → after 18:00 window close
    expect(isWithinHours(monFriNineToSix, at('2026-04-15T15:00:00Z'))).toBe(false);
  });

  it('returns false on a weekend when no weekend windows exist', () => {
    // Sat 09:00 UTC → Sat 14:30 IST, but Sat (day 6) has no window
    expect(isWithinHours(monFriNineToSix, at('2026-04-18T09:00:00Z'))).toBe(false);
  });

  it('returns false when enabled but hoursOfOperation is empty (bot-off state)', () => {
    expect(
      isWithinHours({ timezone: 'UTC', hoursOfOperation: [] }, at('2026-04-15T11:30:00Z')),
    ).toBe(false);
  });

  it('is inclusive at the window start', () => {
    // Wed 03:30 UTC → Wed 09:00 IST, equal to window start
    expect(isWithinHours(monFriNineToSix, at('2026-04-15T03:30:00Z'))).toBe(true);
  });

  it('is exclusive at the window end', () => {
    // Wed 12:30 UTC → Wed 18:00 IST, equal to window end → false
    expect(isWithinHours(monFriNineToSix, at('2026-04-15T12:30:00Z'))).toBe(false);
  });

  it('returns true just before midnight for a late-evening window', () => {
    const schedule = {
      timezone: 'Asia/Kolkata',
      hoursOfOperation: [{ day: 3, start: '22:00', end: '23:59' }],
    };
    // Wed 17:30 UTC → Wed 23:00 IST → within 22:00-23:59
    expect(isWithinHours(schedule, at('2026-04-15T17:30:00Z'))).toBe(true);
  });

  it('returns false just after midnight when no early window is configured', () => {
    const schedule = {
      timezone: 'Asia/Kolkata',
      hoursOfOperation: [{ day: 3, start: '22:00', end: '23:59' }],
    };
    // Wed 18:45 UTC → Thu 00:15 IST. Day flipped to Thu (4); Thu has no window.
    expect(isWithinHours(schedule, at('2026-04-15T18:45:00Z'))).toBe(false);
  });

  it('respects the tenant timezone on DST transitions (America/New_York spring forward)', () => {
    // DST 2026: March 8, 02:00 local → 03:00 local.
    // At 08:30 UTC on Mar 8, NY local = 04:30 (post-DST). Should be within 04:00-10:00 window.
    const schedule = {
      timezone: 'America/New_York',
      hoursOfOperation: [{ day: 0, start: '04:00', end: '10:00' }],
    };
    expect(isWithinHours(schedule, at('2026-03-08T08:30:00Z'))).toBe(true);
    // At 06:30 UTC on Mar 8, NY local = 02:30 of the transition. DST jump means
    // local time "02:30" doesn't exist that Sunday — `Intl.DateTimeFormat`
    // resolves it to 01:30 EST (pre-jump). Either way, it's before 04:00 and
    // should return false; the assertion here guards against a bad hand-rolled
    // offset subtraction mis-classifying this as >=04:00.
    expect(isWithinHours(schedule, at('2026-03-08T06:30:00Z'))).toBe(false);
  });

  it('handles multiple windows on the same day', () => {
    const schedule = {
      timezone: 'UTC',
      hoursOfOperation: [
        { day: 3, start: '09:00', end: '12:00' },
        { day: 3, start: '14:00', end: '18:00' },
      ],
    };
    // 10:30 UTC Wed → inside first window
    expect(isWithinHours(schedule, at('2026-04-15T10:30:00Z'))).toBe(true);
    // 13:00 UTC Wed → lunch gap
    expect(isWithinHours(schedule, at('2026-04-15T13:00:00Z'))).toBe(false);
    // 15:00 UTC Wed → inside second window
    expect(isWithinHours(schedule, at('2026-04-15T15:00:00Z'))).toBe(true);
  });
});
