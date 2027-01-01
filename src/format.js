// Shared display-only USD formatter. Raw API numbers remain untouched.
const exact = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 });
const fixed = (value, digits) => {
  const scaled = value * 10 ** digits;
  const rounded = Math.round(scaled + Number.EPSILON * Math.max(1, Math.abs(scaled)));
  return (rounded / 10 ** digits).toFixed(digits);
};

export function formatUsd(value) {
  const amount = Number(value);
  if (!Number.isFinite(amount) || amount < 0) return '—';
  if (amount < 10_000) return `$${exact.format(amount)}`;
  if (amount <= 1_000_000) return `$${fixed(amount / 1_000, 1)}K`;
  return `$${fixed(amount / 1_000_000, 2)}M`;
}
