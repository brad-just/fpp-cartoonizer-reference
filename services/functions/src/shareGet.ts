import { app, type HttpRequest, type HttpResponseInit, type InvocationContext } from '@azure/functions';
import {
  BlobSASPermissions,
  SASProtocol,
  StorageSharedKeyCredential,
  generateBlobSASQueryParameters,
} from '@azure/storage-blob';
import { getJob } from './db/jobs';
import { getShareLink } from './db/shareLinks';

const ASSETS_CONTAINER = process.env.ASSETS_CONTAINER || 'pet-assets';
const BRAND_NAME = process.env.SHARE_BRAND || 'Furrywise';
const IMAGE_SAS_MINUTES = 7 * 24 * 60;
const SHARE_APP_BASE = process.env.SHARE_APP_BASE || '';

function storageCreds() {
  const account = process.env.STORAGE_ACCOUNT;
  const key = process.env.STORAGE_KEY;
  if (account && key) return { account, key };
  const conn = process.env.STORAGE_CONN || process.env.AzureWebJobsStorage || '';
  const parts = Object.fromEntries(
    conn
      .split(';')
      .filter(Boolean)
      .map((kv) => {
        const [k, ...r] = kv.split('=');
        return [k, r.join('=')];
      })
  ) as Record<string, string>;
  if (parts.AccountName && parts.AccountKey) return { account: String(parts.AccountName), key: String(parts.AccountKey) };
  throw new Error('No storage credentials');
}

function buildImageUrl(blobName: string, minutes = IMAGE_SAS_MINUTES) {
  const { account, key } = storageCreds();
  const cred = new StorageSharedKeyCredential(account, key);
  const now = Date.now();
  const startsOn = new Date(now - 60_000);
  const expiresOn = new Date(now + minutes * 60 * 1000);
  const sas = generateBlobSASQueryParameters(
    {
      containerName: ASSETS_CONTAINER,
      blobName,
      permissions: BlobSASPermissions.parse('r'),
      protocol: SASProtocol.Https,
      startsOn,
      expiresOn,
    },
    cred
  ).toString();
  return `https://${account}.blob.core.windows.net/${ASSETS_CONTAINER}/${encodeURIComponent(blobName)}?${sas}`;
}

function escapeHtml(value: string) {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function normalizeText(value: string | null | undefined, fallback: string) {
  const trimmed = (value || '').trim();
  if (!trimmed) return fallback;
  return trimmed.length > 80 ? `${trimmed.slice(0, 77)}...` : trimmed;
}

function safeAppUrl(value: string | null) {
  if (!value) return undefined;
  try {
    const url = new URL(value);
    if (url.protocol === 'http:' || url.protocol === 'https:') {
      return url.toString();
    }
  } catch {}
  return undefined;
}

function safeOrigin(value: string | null | undefined) {
  if (!value) return '';
  try {
    const url = new URL(value);
    if (url.protocol === 'http:' || url.protocol === 'https:') {
      return url.origin;
    }
  } catch {}
  return '';
}

function safeRedirectPath(value: string | null) {
  if (!value) return '';
  const trimmed = value.trim();
  if (!trimmed || !trimmed.startsWith('/')) return '';
  if (trimmed.startsWith('//')) return '';
  return trimmed;
}

function canonicalRequestUrl(req: HttpRequest) {
  const url = new URL(req.url);
  const forwardedHost =
    req.headers.get('x-forwarded-host')?.split(',')[0]?.trim() ||
    req.headers.get('x-original-host')?.split(',')[0]?.trim();
  const forwardedProto = req.headers.get('x-forwarded-proto')?.split(',')[0]?.trim();
  if (forwardedHost) {
    url.host = forwardedHost;
    if (forwardedProto) url.protocol = `${forwardedProto}:`;
  }
  return url.toString();
}

function htmlResponse(status: number, body: string, cacheControl = 'no-store'): HttpResponseInit {
  return {
    status,
    body,
    headers: {
      'content-type': 'text/html; charset=utf-8',
      'cache-control': cacheControl,
      'x-content-type-options': 'nosniff',
    },
  };
}

app.http('share-get', {
  route: 'share/{id}',
  methods: ['GET'],
  authLevel: 'anonymous',
  handler: async (req: HttpRequest, ctx: InvocationContext): Promise<HttpResponseInit> => {
    try {
      const id = (req.params as any)['id'];
      if (!id) {
        return htmlResponse(400, '<!doctype html><title>Missing id</title><p>Missing id.</p>');
      }

      const url = new URL(req.url);
      const petName = normalizeText(url.searchParams.get('name'), 'your pet');
      const species = normalizeText(url.searchParams.get('species'), '');
      const appUrl = safeAppUrl(url.searchParams.get('app'));
      const envAppBase = safeAppUrl(SHARE_APP_BASE);
      const appPath = safeRedirectPath(url.searchParams.get('path'));

      const shareLink = await getShareLink(id);
      if (!shareLink || shareLink.revokedAt) {
        return htmlResponse(404, '<!doctype html><title>Not found</title><p>Not found.</p>');
      }
      if (shareLink.expiresAt) {
        const expiresAt = Date.parse(shareLink.expiresAt);
        if (!Number.isNaN(expiresAt) && Date.now() > expiresAt) {
          return htmlResponse(404, '<!doctype html><title>Not found</title><p>Not found.</p>');
        }
      }

      const job = await getJob(shareLink.jobId, shareLink.accountId);
      if (!job || job.status !== 'done' || !job.resultBlobName) {
        return htmlResponse(404, '<!doctype html><title>Not found</title><p>Not found.</p>');
      }

      const imageUrl = buildImageUrl(job.resultBlobName);
      const title = `${BRAND_NAME} cartoon of ${petName}`;
      const description = `${petName} transformed into a cartoon.`;

      const safeTitle = escapeHtml(title);
      const safeDescription = escapeHtml(description);
      const safeImage = escapeHtml(imageUrl);
      const canonicalUrl = canonicalRequestUrl(req);
      const safeUrl = escapeHtml(canonicalUrl);
      const safeBrand = escapeHtml(BRAND_NAME);
      const ctaBase = appUrl || envAppBase || (() => {
        try {
          const parsed = new URL(canonicalUrl);
          return `${parsed.protocol}//${parsed.host}`;
        } catch {
          return '';
        }
      })();
      const ctaPath = appPath || '/pets/new';
      const ctaUrl = ctaBase
        ? (() => {
            const target = new URL(ctaBase);
            target.pathname = ctaPath;
            target.searchParams.set('share', id);
            return target.toString();
          })()
        : '';
      const safeCta = ctaUrl ? escapeHtml(ctaUrl) : '';
      const faviconBase = safeOrigin(envAppBase || appUrl);
      const faviconHref = faviconBase ? `${faviconBase}/favicon.ico?v=2` : '/favicon.ico?v=2';
      const favicon32Href = faviconBase ? `${faviconBase}/favicon-32.png?v=2` : '/favicon-32.png?v=2';
      const safeLogo = escapeHtml(favicon32Href);

      const html = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>${safeTitle}</title>
    <meta name="description" content="${safeDescription}" />
    <meta name="robots" content="noindex, nofollow" />
    <link rel="icon" href="${faviconHref}" sizes="any" type="image/x-icon" />
    <link rel="icon" href="${favicon32Href}" sizes="32x32" type="image/png" />
    <link rel="apple-touch-icon" href="${favicon32Href}" />
    <meta property="og:type" content="website" />
    <meta property="og:site_name" content="${safeBrand}" />
    <meta property="og:title" content="${safeTitle}" />
    <meta property="og:description" content="${safeDescription}" />
    <meta property="og:url" content="${safeUrl}" />
    <meta property="og:image" content="${safeImage}" />
    <meta property="og:image:alt" content="${safeTitle}" />
    <meta name="twitter:card" content="summary_large_image" />
    <meta name="twitter:title" content="${safeTitle}" />
    <meta name="twitter:description" content="${safeDescription}" />
    <meta name="twitter:image" content="${safeImage}" />
    <meta name="twitter:image:alt" content="${safeTitle}" />
  </head>
  <body style="margin:0;padding:0;background:#ffffff;color:#0f172a;">
    <main style="max-width:820px;margin:0 auto;padding:32px 24px;font-family:Arial, sans-serif;">
      <div style="display:flex;align-items:center;gap:12px;margin-bottom:18px;">
        <div style="width:40px;height:40px;border-radius:999px;background:#ffffff;display:flex;align-items:center;justify-content:center;overflow:hidden;border:1px solid rgba(15,23,42,0.15);">
          <img src="${safeLogo}" alt="${safeBrand} logo" style="width:100%;height:100%;object-fit:cover;display:block;" />
        </div>
        <div>
          <div style="font-size:12px;letter-spacing:0.2em;text-transform:uppercase;color:#2563eb;">${safeBrand}</div>
          <div style="font-size:22px;font-weight:700;">${safeTitle}</div>
        </div>
      </div>
      <p style="margin:0 0 18px;font-size:16px;line-height:1.6;color:#334155;">${safeDescription}</p>
      <div style="background:linear-gradient(135deg, rgba(37,99,235,0.12), rgba(249,115,22,0.12));border-radius:22px;padding:14px;border:1px solid rgba(148,163,184,0.35);">
        <div style="background:#ffffff;border-radius:18px;padding:14px;box-shadow:0 18px 40px rgba(15,23,42,0.08);">
          <img src="${safeImage}" alt="${safeTitle}" style="width:100%;border-radius:12px;display:block;" />
        </div>
      </div>
      <div style="margin-top:20px;display:flex;flex-wrap:wrap;gap:12px;align-items:center;">
        ${safeCta ? `<a href="${safeCta}" style="background:#f97316;color:#0f172a;padding:12px 18px;border-radius:999px;text-decoration:none;font-weight:700;box-shadow:0 12px 24px rgba(249,115,22,0.22);">Cartoonify a Photo</a>` : ''}
        <button id="copy-link" type="button" style="background:none;border:none;color:#2563eb;text-decoration:none;font-weight:600;padding:0;cursor:pointer;">Copy this link</button>
      </div>
      <p style="margin:16px 0 0;font-size:12px;color:#64748b;">Made with ${safeBrand}</p>
    </main>
    <script>
      (function () {
        var copyButton = document.getElementById('copy-link');
        var urlToCopy = ${JSON.stringify(canonicalUrl)};
        if (!copyButton || !urlToCopy) return;
        copyButton.addEventListener('click', function () {
          var fallback = function () {
            var area = document.createElement('textarea');
            area.value = urlToCopy;
            area.setAttribute('readonly', '');
            area.style.position = 'absolute';
            area.style.left = '-9999px';
            document.body.appendChild(area);
            area.select();
            try {
              document.execCommand('copy');
              copyButton.textContent = 'Copied!';
            } catch (err) {
              window.prompt('Copy this link', urlToCopy);
            }
            document.body.removeChild(area);
          };
          if (navigator.clipboard && navigator.clipboard.writeText) {
            navigator.clipboard.writeText(urlToCopy).then(function () {
              copyButton.textContent = 'Copied!';
            }).catch(fallback);
          } else {
            fallback();
          }
          window.setTimeout(function () {
            copyButton.textContent = 'Copy this link';
          }, 2000);
        });
      })();
    </script>
  </body>
</html>`;

      return htmlResponse(200, html, 'public, max-age=300');
    } catch (err: any) {
      ctx.error?.('[share-get] error', err?.message || err);
      return htmlResponse(500, '<!doctype html><title>Error</title><p>Server error.</p>');
    }
  },
});
