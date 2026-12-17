export type BrandMatch = {
  name: string;
  confidence: number;
};

export type BrandDetectionResult = {
  status: 'skipped' | 'succeeded' | 'failed';
  brands?: BrandMatch[];
  flagged?: boolean;
  reason?: string;
};

const ENDPOINT = (process.env.AZURE_VISION_ENDPOINT || '').replace(/\/+$/, '');
const KEY = process.env.AZURE_VISION_KEY || '';

type FetchFn = (input: any, init?: any) => Promise<any>;

export async function detectBrands(
  image: Buffer,
  options?: { minConfidence?: number; context?: string }
): Promise<BrandDetectionResult> {
  if (!ENDPOINT || !KEY) {
    return { status: 'skipped', reason: 'vision_not_configured' };
  }
  const fetchFn: FetchFn | undefined = (globalThis as any).fetch;
  if (typeof fetchFn !== 'function') {
    return { status: 'skipped', reason: 'fetch_unavailable' };
  }

  try {
    const url = `${ENDPOINT}/vision/v3.2/analyze?visualFeatures=Brands&language=en`;
    const res = await fetchFn(url, {
      method: 'POST',
      headers: {
        'Ocp-Apim-Subscription-Key': KEY,
        'Content-Type': 'application/octet-stream',
      },
      body: image,
    });

    if (!res?.ok) {
      const detail = typeof res?.text === 'function' ? await res.text() : '';
      return {
        status: 'failed',
        reason: detail ? detail.slice(0, 200) : `vision_http_${res?.status}`,
      };
    }

    const payload = typeof res?.json === 'function' ? await res.json() : {};
    const rawBrands = Array.isArray(payload?.brands) ? payload.brands : [];
    const brands: BrandMatch[] = rawBrands
      .map((entry: any) => ({
        name: typeof entry?.name === 'string' ? entry.name : '',
        confidence: typeof entry?.confidence === 'number' ? entry.confidence : Number(entry?.confidence) || 0,
      }))
      .filter((item: BrandMatch) => Boolean(item.name));

    const envConfidence = Number(process.env.AZURE_VISION_BRAND_CONFIDENCE);
    const minConfidence =
      options?.minConfidence ?? (Number.isFinite(envConfidence) ? envConfidence : 0.8);

    const flagged = brands.some((brand) => brand.confidence >= minConfidence);

    return {
      status: 'succeeded',
      brands,
      flagged,
    };
  } catch (err: any) {
    return { status: 'failed', reason: err?.message || 'vision_error' };
  }
}
