import { test } from 'node:test';
import assert from 'node:assert/strict';
import { formatBytes } from '../src/format.js';

test('bytes below one KiB stay in bytes', () => {
  assert.equal(formatBytes(0), '0 B');
  assert.equal(formatBytes(512), '512 B');
  assert.equal(formatBytes(1023), '1023 B');
});

test('exactly one KiB is shown as KiB', () => {
  assert.equal(formatBytes(1024), '1.0 KiB');
});

test('fractions keep one decimal', () => {
  assert.equal(formatBytes(1536), '1.5 KiB');
  assert.equal(formatBytes(5 * 1024 * 1024 * 1024), '5.0 GiB');
});

test('exactly one MiB is shown as MiB', () => {
  assert.equal(formatBytes(1024 * 1024), '1.0 MiB');
});

test('a value that rounds up to 1024 moves to the next unit', () => {
  assert.equal(formatBytes(1024 * 1024 - 1), '1.0 MiB');
  assert.equal(formatBytes(1024 * 1024 * 1024 - 1), '1.0 GiB');
});

test('negative and non-numeric input is rejected', () => {
  assert.throws(() => formatBytes(-1), RangeError);
  assert.throws(() => formatBytes(Number.NaN), RangeError);
});
