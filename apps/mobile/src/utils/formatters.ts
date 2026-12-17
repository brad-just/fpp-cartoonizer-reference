export function formatCurrency(cents: number | null | undefined, currency: string = 'USD'): string {
  const amount = typeof cents === 'number' ? cents : Number(cents ?? 0);
  const safe = Number.isFinite(amount) ? amount : 0;
  const dollars = safe / 100;
  try {
    return new Intl.NumberFormat(undefined, { style: 'currency', currency }).format(dollars);
  } catch {
    return `$${dollars.toFixed(2)}`;
  }
}

export function formatDate(dateInput: string | Date | null | undefined, opts?: Intl.DateTimeFormatOptions): string {
  const date = dateInput instanceof Date ? dateInput : new Date(dateInput ?? '');
  if (Number.isNaN(date.getTime())) {
    return 'TBD';
  }
  const formatOptions: Intl.DateTimeFormatOptions = opts ?? {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  };
  try {
    return new Intl.DateTimeFormat(undefined, formatOptions).format(date);
  } catch {
    return date.toDateString();
  }
}
