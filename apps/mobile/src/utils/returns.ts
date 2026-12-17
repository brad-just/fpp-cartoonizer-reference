import type { OrderReturn } from '@/stores/orders';

const RETURN_STATUS_LABELS: Record<OrderReturn['status'], string> = {
  requested: 'Return Requested',
  label_created: 'Return Started',
  in_transit: 'Return In Transit',
  received: 'Return Received',
  completed: 'Return Successful',
  canceled: 'Return Canceled',
};

function toTitleCase(input: string): string {
  if (!input) return '';
  const cleaned = input.replace(/[_-]/g, ' ').trim();
  if (!cleaned) return '';
  return cleaned.charAt(0).toUpperCase() + cleaned.slice(1);
}

export function formatReturnStatus(status: OrderReturn['status']): string {
  return RETURN_STATUS_LABELS[status] ?? toTitleCase(status);
}

export function getActiveReturn(returns?: OrderReturn[] | null): OrderReturn | null {
  if (!Array.isArray(returns) || !returns.length) return null;
  return (
    [...returns]
      .filter((entry) => entry && entry.status !== 'canceled')
      .sort((a, b) => {
        const aTime = new Date(a.updatedAt ?? a.createdAt ?? 0).getTime();
        const bTime = new Date(b.updatedAt ?? b.createdAt ?? 0).getTime();
        return bTime - aTime;
      })[0] ?? null
  );
}
