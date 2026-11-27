const UNITS = ['B', 'KiB', 'MiB', 'GiB', 'TiB'];

// Turns a byte count into a short human-readable size, such as "1.5 KiB".
export function formatBytes(bytes) {
  if (!Number.isFinite(bytes) || bytes < 0) {
    throw new RangeError('bytes must be a non-negative number');
  }
  let value = bytes;
  let unit = 0;
  // For KiB and above, compare the value as it will be displayed, so that
  // e.g. 1023.99 KiB (shown as "1024.0 KiB") moves up to the next unit.
  while (
    unit < UNITS.length - 1 &&
    (unit === 0 ? value >= 1024 : Number(value.toFixed(1)) >= 1024)
  ) {
    value /= 1024;
    unit++;
  }
  return unit === 0 ? `${value} B` : `${value.toFixed(1)} ${UNITS[unit]}`;
}
