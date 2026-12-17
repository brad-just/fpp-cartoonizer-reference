import { app, HttpRequest, HttpResponseInit, InvocationContext } from '@azure/functions';
import { CartLockedError, addItem } from './db/carts';
import { findProductVariant } from '@petapp/common';
import { AccountResolutionError, requireAccountId } from './util/headers';

type BodyA = { productId: string; variant: string; title: string; price: number; assetUrl?: string; metadata?: any; qty?: number };
type BodyB = { sku: string; size?: string; title: string; price: number; imageUrl?: string; previewUrl?: string; qty?: number; metadata?: any };

function normalize(body: BodyA | BodyB): BodyA | null {
  if (!body) return null as any;
  const anyb: any = body;
  if (anyb.productId) {
    return anyb as BodyA;
  }
  if (anyb.sku) {
    return {
      productId: String(anyb.sku),
      variant: String(anyb.size ?? ''),
      title: String(anyb.title || anyb.sku),
      price: Number(anyb.price),
      assetUrl: String(anyb.imageUrl || anyb.previewUrl || ''),
      metadata: anyb.metadata ?? null,
      qty: anyb.qty ? Number(anyb.qty) : undefined,
    };
  }
  return null;
}

export async function handler(req: HttpRequest, ctx: InvocationContext): Promise<HttpResponseInit> {
  try {
    const accountId = await requireAccountId(req);
    const payload = await req.json().catch(() => ({}));
    const incoming = normalize(payload as any);
    if (!incoming || !incoming.productId || !incoming.variant) {
      return { status: 400, jsonBody: { error: 'productId and variant are required' } };
    }

    if (incoming.qty !== undefined && incoming.qty !== null && !(Number.isInteger(incoming.qty) && incoming.qty > 0)) {
      return { status: 400, jsonBody: { error: 'qty must be a positive whole number' } };
    }

    const catalogEntry = await findProductVariant(String(incoming.productId), String(incoming.variant));
    if (!catalogEntry) {
      return { status: 400, jsonBody: { error: 'Unknown product variant' } };
    }

    const { product, variant } = catalogEntry;
    // The price is the catalog's, never the caller's.
    if (!Number.isFinite(variant.price)) {
      return { status: 400, jsonBody: { error: 'Unavailable product variant' } };
    }
    const priceCents = Number(variant.price);
    const title = incoming.title || `${product.name} - ${variant.label}`;

    const metadata = {
      ...incoming.metadata,
      printful: variant.printful ?? undefined,
    };
    // Print files and the Printful variant come from the catalog only.
    delete metadata.files;
    delete metadata.variantId;
    // These would pull print files and options from another product's mockups.
    delete metadata.mockupBatchId;
    delete metadata.mockupVariantKey;

    if ((variant.printful?.files || []).some((f) => f.useCartAsset) && !incoming.assetUrl) {
      return { status: 400, jsonBody: { error: 'assetUrl required for customizable items' } };
    }

    const cart = await addItem(accountId, {
      productId: String(product.id),
      variant: String(variant.id),
      title,
      price: priceCents,
      qty: incoming?.qty,
      assetUrl: incoming.assetUrl,
      metadata,
    });
    ctx.log('[cartItemsPost] upsert', { accountId, items: cart.items.length });
    return { status: 200, jsonBody: cart };
  } catch (e: any) {
    if (e instanceof AccountResolutionError) {
      return { status: 401, jsonBody: { error: 'unauthorized' } };
    }
    if (e instanceof CartLockedError) {
      return { status: 409, jsonBody: { error: 'cart_locked', orderId: e.orderId } };
    }
    ctx.error('[cartItemsPost]', e);
    return { status: 500, jsonBody: { error: e?.message ?? 'server error' } };
  }
}

app.http('cart-items-post', { route: 'cart/items', methods: ['POST'], authLevel: 'anonymous', handler });
