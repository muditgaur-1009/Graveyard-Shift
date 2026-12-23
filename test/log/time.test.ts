import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isoLocal } from '../../src/log/time.ts';

test('isoLocal formats date with offset for Asia/Kolkata', () => {
  const date = new Date('2024-12-21T10:00:00Z');
  const formatted = isoLocal(date, 'Asia/Kolkata');
  // 10:00 UTC is 15:30 IST (+5:30)
  assert.equal(formatted, '2024-12-21T15:30:00+05:30');
});

test('isoLocal formats date with offset for UTC', () => {
  const date = new Date('2024-12-21T10:00:00Z');
  const formatted = isoLocal(date, 'UTC');
  assert.equal(formatted, '2024-12-21T10:00:00+00:00');
});

// Added by Claude (tests first): a zone behind UTC, and seconds kept.
test('isoLocal formats a negative offset and keeps seconds', () => {
  assert.equal(isoLocal(new Date('2026-12-21T17:41:07Z'), 'America/New_York'), '2026-12-21T12:41:07-05:00');
});
