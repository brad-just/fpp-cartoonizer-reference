import { app, type HttpRequest, type InvocationContext } from '@azure/functions';
import { requireIdentity } from './http/withAuth';
import type { AnyIdentity } from './auth/identity';
import { requireAccountId } from './util/headers';
import { getRouteParam } from './util/http';
import { getOrder, initiateReturn } from './db/orders';
import { getBusinessSettings } from './db/settings';
import { createReturnLabel } from './util/shippo';
import { makeReadUrl } from '@petapp/common';
import { accountCanAccessBlob } from './util/blobAccess';
import { checkReturnEligibility } from './util/returnEligibility';
import { enforceLimits, limitFromEnv } from './util/rateLimit';

type ReturnRequestBody = {
  reason: string;
  note?: string;
  items?: Array<{ lineItemId: string; quantity: number; note?: string }>;
  attachments?: Array<{ blobName: string }>;
};

async function handler(req: HttpRequest, ctx: InvocationContext, _identity: AnyIdentity) {
  const accountId = await requireAccountId(req);
  const orderId = getRouteParam(req, ctx, 'orderId');
  if (!orderId) {
    return { status: 400, jsonBody: { error: 'order_id_required' } };
  }

  const order = await getOrder(accountId, orderId);
  if (!order) {
    return { status: 404, jsonBody: { error: 'order_not_found' } };
  }

  const body = (await req.json().catch(() => ({}))) as ReturnRequestBody;
  if (!body.reason) {
    return { status: 400, jsonBody: { error: 'reason_required' } };
  }

  const settings = await getBusinessSettings();
  if (!settings?.returnAddress) {
    return { status: 500, jsonBody: { error: 'return_address_missing' } };
  }

  const parcel = settings.returnParcel ?? {
    length: 10,
    width: 8,
    height: 2,
    distanceUnit: 'in' as const,
    weight: 2,
    massUnit: 'lb' as const,
  };

  let attachments: Array<{ blobName: string; url: string }> = [];
  if (Array.isArray(body.attachments)) {
    try {
      attachments = await Promise.all(
        body.attachments.map(async (attachment) => {
          if (!attachment?.blobName) {
            throw new Error('attachment_blob_required');
          }
          const container = process.env.RETURNS_CONTAINER || 'pet-returns';
          if (!(await accountCanAccessBlob(accountId, attachment.blobName, container))) {
            throw new Error('attachment_not_allowed');
          }
          // Always sign here; a URL sent by the caller is never stored or forwarded.
          const url = await makeReadUrl(container, attachment.blobName, 60 * 24 * 7);
          return {
            blobName: attachment.blobName,
            url,
          };
        })
      );
    } catch (err: any) {
      ctx.error?.('[returns] attachment resolve failed', err?.message || err);
      return { status: 400, jsonBody: { error: 'attachment_invalid' } };
    }
  }

  // Everything that can refuse the return runs before we pay for a label.
  try {
    checkReturnEligibility(order, { reason: body.reason, items: body.items || [], attachments });
  } catch (err: any) {
    return { status: 400, jsonBody: { error: err?.message || 'return_not_allowed' } };
  }
  // Parallel requests can all pass the check above, so also cap labels per order.
  const refused = await enforceLimits([
    { key: `return:order:${orderId}`, max: limitFromEnv('LIMIT_RETURN_LABELS_PER_ORDER_DAY', 5), windowSeconds: 24 * 60 * 60 },
  ]);
  if (refused) return refused;

  const returnId = `ret_${Math.random().toString(36).slice(2, 10)}`;

  let label;
  try {
    const from = order.shippingAddress;
    if (!from.address1 || !from.city || !(from.stateCode || from.countryCode) || !from.zip || !from.countryCode) {
      return { status: 400, jsonBody: { error: 'return_address_incomplete' } };
    }

    label = await createReturnLabel({
      orderId,
      accountId,
      returnId,
      addressFrom: {
        name: from.name ?? from.email ?? 'Customer',
        street1: from.address1,
        street2: from.address2,
        city: from.city,
        state: from.stateCode ?? from.countryCode,
        zip: from.zip,
        country: from.countryCode,
        phone: from.phone,
        email: from.email,
      },
      addressTo: {
        name: settings.returnAddress.name,
        company: settings.returnAddress.company,
        street1: settings.returnAddress.street1,
        street2: settings.returnAddress.street2,
        city: settings.returnAddress.city,
        state: settings.returnAddress.state,
        zip: settings.returnAddress.zip,
        country: settings.returnAddress.country,
        phone: settings.returnAddress.phone,
        email: settings.returnAddress.email,
      },
      parcel,
    });
  } catch (err: any) {
    ctx.error?.('[returns] shippo label failed', err?.message || err);
    return { status: 502, jsonBody: { error: 'return_label_failed' } };
  }

  const { order: updatedOrder, entry } = await initiateReturn(accountId, orderId, {
    reason: body.reason,
    note: body.note,
    items: (body.items || []).map((item) => ({
      lineItemId: item.lineItemId,
      quantity: Math.max(1, item.quantity),
      note: item.note,
    })),
    attachments,
    label: {
      carrier: label.carrier,
      trackingNumber: label.trackingNumber,
      labelUrl: label.labelUrl ?? (label as any)?.label_url ?? (label as any)?.label_file ?? '',
      shippoObjectId: label.shippoObjectId,
    },
    returnId,
  });

  return {
    status: 201,
    jsonBody: {
      return: entry,
      order: updatedOrder,
    },
  };
}

app.http('orders-return', {
  route: 'orders/{orderId}/returns',
  methods: ['POST'],
  authLevel: 'anonymous',
  handler: requireIdentity(handler),
});
