import { app, InvocationContext } from '@azure/functions';
import { setTimeout as sleep } from 'node:timers/promises';
import { listOrdersNeedingPrintfulSync, replaceOrder } from './db/orders';
import { applyPrintfulSnapshot } from './util/printfulSync';
import { ensureShippoTracking } from './util/shippo';
import { getOrder as getPrintfulOrder } from './vendors/printful';

const SYNC_SCHEDULE = process.env.PRINTFUL_SYNC_SCHEDULE || '0 */5 * * * *';
const SYNC_LIMIT = Math.max(1, Number(process.env.PRINTFUL_SYNC_LIMIT || 15));
const SYNC_STALE_MINUTES = Math.max(1, Number(process.env.PRINTFUL_SYNC_STALE_MINUTES || 10));
const SYNC_DELAY_MS = Math.max(0, Number(process.env.PRINTFUL_SYNC_RATE_MS || 400));

app.timer('printful-sync', {
  schedule: SYNC_SCHEDULE,
  handler: async (_timer, ctx: InvocationContext) => {
    let orders;
    try {
      orders = await listOrdersNeedingPrintfulSync(SYNC_LIMIT, SYNC_STALE_MINUTES);
    } catch (err: any) {
      ctx.error?.('[printful-sync] failed to fetch orders needing sync', err?.message || err);
      return;
    }

    if (!orders?.length) {
      ctx.log?.('[printful-sync] no orders require syncing');
      return;
    }

    ctx.log?.('[printful-sync] syncing orders', { count: orders.length });

    for (const order of orders) {
      const identifier = order.printful?.id ?? (order.printful?.externalId ? `@${order.printful.externalId}` : null);
      if (!identifier) {
        ctx.log?.('[printful-sync] skipping order without printful identifier', { orderId: order.id });
        continue;
      }

      try {
        const snapshot = await getPrintfulOrder(identifier);
        applyPrintfulSnapshot(order, snapshot, { source: 'printful' });
        await ensureShippoTracking(order, ctx);
        await replaceOrder(order);
      } catch (err: any) {
        ctx.error?.('[printful-sync] failed to sync order', {
          orderId: order.id,
          identifier,
          message: err?.message || err,
        });
      }

      if (SYNC_DELAY_MS > 0) {
        await sleep(SYNC_DELAY_MS);
      }
    }
  },
});
