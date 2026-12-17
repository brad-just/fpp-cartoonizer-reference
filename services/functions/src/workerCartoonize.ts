// services/functions/src/workerCartoonize.ts
import { app, type InvocationContext } from '@azure/functions';
import OpenAI from 'openai';
import { BlobServiceClient, BlockBlobClient, BlobClient } from '@azure/storage-blob';
import { QueueClient } from '@azure/storage-queue';
import { toFile } from 'openai/uploads';

import { getJob, updateJob } from './db/jobs';
import { upsertPetAsset } from '@petapp/common';
import { runModeration } from './util/moderation';
import type { JobModeration, ModerationSummary } from './types';
import { detectBrands, type BrandDetectionResult } from './vendors/azureVision';
import type { LegalAcceptanceMarker } from './legal/types';

/** Sizes the OpenAI SDK accepts for images.edit */
type AllowedSize =
  | '256x256'
  | '512x512'
  | '1024x1024'
  | '1536x1024'
  | '1024x1536'
  | 'auto';

/** Queue payload (we normalize/validate at runtime) */
type QueueMessage = {
  jobId: string;
  accountId: string;
  petId: string;
  /** original upload blob name in UPLOADS_CONTAINER */
  sourceBlobName: string;
  /** optional; we normalize to an AllowedSize */
  size?: AllowedSize | '768x768' | string;
  styleHint?: string;
  style?: string;
  petName?: string; 
  species?: string;
  /** Optional add-on text from Regenerate/Edit (already supported). */
  userPrompt?: string;
  contentIpAcceptance?: LegalAcceptanceMarker;
};

const OPENAI_API_KEY = process.env.OPENAI_API_KEY!;
const STORAGE_CONN   = process.env.STORAGE_CONN!;
const UPLOADS        = process.env.UPLOADS_CONTAINER || 'pet-images';
const ASSETS         = process.env.ASSETS_CONTAINER  || 'pet-assets';
const QUEUE_NAME     = process.env.CARTOONIZE_QUEUE  || 'cartoonize';
const STORE_MOCKUP_QUEUE = process.env.STORE_MOCKUP_INIT_QUEUE || 'store-mockup-init';

/** Normalize env default size once; fall back to 1024x1024 */
const DEFAULT_SIZE: AllowedSize = normalizeSize(process.env.IMAGE_SIZE);

const blobService = BlobServiceClient.fromConnectionString(STORAGE_CONN);
const openai = new OpenAI({ apiKey: OPENAI_API_KEY });


app.storageQueue('worker-cartoonize', {
  queueName: QUEUE_NAME,
  connection: 'AzureWebJobsStorage',
  handler: async (queueEntry: unknown, context: InvocationContext) => {
    const msg = normalizeQueueMessage(queueEntry);
    if (!msg) {
      context.log('[worker] Invalid queue message; dropping.');
      return;
    }

    const { jobId, petId, sourceBlobName, petName, accountId } = msg;
    let species = typeof msg.species === 'string' ? msg.species.trim() : undefined;
    const size: AllowedSize = normalizeSize(msg.size || DEFAULT_SIZE);
    const brandChecks: { source?: BrandDetectionResult | null; output?: BrandDetectionResult | null } = {};

    // Pull job doc to update status along the way
    const job = await getJob(jobId, accountId).catch(() => null);
    if (job) {
      (job as any).status = 'running';
      (job as any).startedAt = (job as any).startedAt || new Date().toISOString();
      (job as any).updatedAt = new Date().toISOString();
      if (!species && typeof (job as any).species === 'string') {
        species = String((job as any).species).trim();
      } else if (species && !(job as any).species) {
        (job as any).species = species;
      }
      await updateJob(job).catch(() => {});
    }

    if (species) {
      species = species.slice(0, 80);
    }

    try {
      const markModerated = async (
        reason: string,
        details: { prompt?: ModerationSummary; image?: ModerationSummary }
      ) => {
        if (job) {
          const moderationRecord: JobModeration = {
            blocked: true,
            reason,
            prompt: details.prompt,
            image: details.image,
            createdAt: new Date().toISOString(),
          };
          (job as any).status = 'moderated';
          (job as any).err = reason;
          (job as any).moderation = moderationRecord;
          (job as any).updatedAt = new Date().toISOString();
          (job as any).resultBlobName = undefined;
          (job as any).assetUrl = undefined;
          (job as any).finishedAt = new Date().toISOString();
          await updateJob(job).catch(() => {});
        }
      };

      let promptModerationSummary: ModerationSummary | undefined;

      // 1) Download original from Blob      
      let srcBuf: Buffer;
      let inputBlob: BlobClient;
      let dl: any;
      let sourceContainer: 'uploads' | 'assets' = 'uploads';
      try {
        // Try uploads container first (back-compat, first render)
        inputBlob = blobService.getContainerClient(UPLOADS).getBlobClient(msg.sourceBlobName);
        dl = await inputBlob.download();
        if (!dl.readableStreamBody) throw new Error('Missing blob stream');
        srcBuf = await streamToBuffer(dl.readableStreamBody);
        context.log(`[worker] source loaded from images container`);
      } catch (e1: any) {
        // If not found there, regenerate likely points at an asset blob
        context.log(`[worker] not in images container, trying assets container...`);
        try {
          inputBlob = blobService.getContainerClient(ASSETS).getBlobClient(msg.sourceBlobName);
          dl = await inputBlob.download();
          if (!dl.readableStreamBody) throw new Error('Missing blob stream');
          srcBuf = await streamToBuffer(dl.readableStreamBody);
          sourceContainer = 'assets';
          context.log(`[worker] source loaded from assets container`);
        } catch (e2: any) {
          // Preserve Azure error semantics for easier diagnosis
          context.log(`[worker] failed in assets container`);
          throw e2;
        }
      }

      // Optional: run Azure Vision brand detection on the upload
      try {
        brandChecks.source = await detectBrands(srcBuf, { context: 'source' });
        if (brandChecks.source?.flagged) {
          context.log('[worker] brand detection flagged source upload', {
            jobId,
            accountId,
            brands: brandChecks.source.brands,
          });
        }
      } catch (scanErr: any) {
        context.warn?.('[worker] source brand detection failed', scanErr?.message || scanErr);
      }

      // Determine correct MIME type (avoid application/octet-stream)
      const contentType =
        (dl as any).contentType ||
        (await inputBlob.getProperties().then(p => p.contentType).catch(() => undefined)) ||
        detectMime(srcBuf);

      const ext = contentType.includes('png')
        ? 'png'
        : contentType.includes('webp')
        ? 'webp'
        : 'jpg';

      // 2) Prompt. The base is always built here; callers only fill short, moderated fields.
      const MAX_NAME = 60;
      const MAX_STYLE = 80;
      const MAX_SPECIES = 40;
      const MAX_USER = 600; // chars
      const safeName = (petName ?? '').trim().slice(0, MAX_NAME) || undefined;
      const safeStyle = (msg.styleHint || msg.style || '').trim().slice(0, MAX_STYLE) || undefined;
      const safeSpecies = typeof species === 'string' ? species.trim().slice(0, MAX_SPECIES) || undefined : undefined;
      const safeBase = buildServerBasePrompt({
        mode: sourceContainer === 'assets' ? 'cartoon' : 'photo',
        styleHint: safeStyle,
        petName: safeName,
        species: safeSpecies,
      });

      // Append optional user add-on (from Regenerate/Edit) without breaking existing jobs
      const userAddOn = (msg.userPrompt ?? '').trim().slice(0, MAX_USER) || undefined;
      const finalPrompt = [safeBase, userAddOn].filter(Boolean).join(' ');

      // Every caller-supplied string that reaches the prompt is moderated.
      const userTextSegments = [safeName, safeSpecies, safeStyle, userAddOn].filter((v): v is string => !!v);

      if (userTextSegments.length > 0) {
        const moderationInput = userTextSegments.length === 1 ? userTextSegments[0] : userTextSegments;
        const promptModeration = await runModeration({
          openai,
          accountId,
          jobId,
          petId,
          sourceBlobName,
          type: 'prompt',
          context: 'cartoonize.prompt.user',
          input: moderationInput,
        });
        promptModerationSummary = promptModeration.summary;
        if (promptModeration.flagged) {
          context.log('[worker] prompt blocked by moderation', {
            jobId,
            accountId,
            categories: promptModeration.summary.categories,
          });
          await markModerated(promptModeration.summary.reason || 'Prompt blocked by moderation', {
            prompt: promptModeration.summary,
          });
          return;
        }
      }

      // 3) OpenAI image edit (image -> cartoon)
      const file = await toFile(srcBuf, `input.${ext}`, { type: contentType as any });

      const res = await openai.images.edit({
        model: 'gpt-image-1',
        image: file,
        prompt: finalPrompt,
        background: 'transparent',
        output_format: 'png',
        size, // normalized to an AllowedSize
        n: 1,
        // background: 'transparent', // optional; try if you want PNG alpha and your account supports it
      });

      const b64 = res.data?.[0]?.b64_json;
      if (!b64) throw new Error('OpenAI returned no image data');
      const outBuf = Buffer.from(b64, 'base64');

      try {
        brandChecks.output = await detectBrands(outBuf, { context: 'output' });
        if (brandChecks.output?.flagged) {
          context.log('[worker] brand detection flagged output', {
            jobId,
            accountId,
            brands: brandChecks.output.brands,
          });
        }
      } catch (scanErr: any) {
        context.warn?.('[worker] output brand detection failed', scanErr?.message || scanErr);
      }

      const outName = `${petId}/${jobId}.png`;

      const imageModeration = await runModeration({
        openai,
        accountId,
        jobId,
        petId,
        sourceBlobName: outName,
        type: 'image',
        context: 'cartoonize.output',
        input: [
          {
            type: 'image_url',
            image_url: {
              url: `data:image/png;base64,${b64}`,
            },
          },
        ],
      });
      if (imageModeration.flagged) {
        context.log('[worker] output blocked by moderation', {
          jobId,
          accountId,
          categories: imageModeration.summary.categories,
        });
        await markModerated(
          imageModeration.summary.reason || 'Output blocked by moderation',
          {
            prompt: promptModerationSummary,
            image: imageModeration.summary,
          }
        );
        return;
      }

      // 4) Upload the cartoon PNG to Blob
      const outContainer = blobService.getContainerClient(ASSETS);
      await outContainer.createIfNotExists();
      const outBlob: BlockBlobClient = outContainer.getBlockBlobClient(outName);
      await outBlob.uploadData(outBuf, {
        blobHTTPHeaders: {
          blobContentType: 'image/png',
          blobCacheControl: 'public, max-age=31536000',
        },
      });
      const assetUrl = outBlob.url;
      context.log(`[worker] uploaded asset: ${assetUrl}`);

      const MAX_PROMPT_CHARS = 3500;
      const cap = (s?: string) => (s ?? '').slice(0, MAX_PROMPT_CHARS);

      // 5) Upsert asset + finish job
      const assetDoc = await upsertPetAsset({
        id: jobId,            // tie asset to job
        accountId,
        petId,
        petName: petName,
        species,
        type: 'cartoon',
        assetUrl,
        blobName: outName,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        meta: {
          promptBase: cap(safeBase),            // server-built base
          promptUser: userAddOn ? cap(userAddOn) : undefined,
          promptFinal: cap(finalPrompt),        // the exact prompt sent to OpenAI
          species: safeSpecies,
          brandDetection: {
            source: brandChecks.source,
            output: brandChecks.output,
          },
        },
        contentIpAcceptance: msg.contentIpAcceptance,
      }).catch(() => {});

      if (assetDoc) {
        await enqueueStoreMockupInit(accountId, assetDoc.id).catch(() => {});
      }

      if (job) {
        (job as any).status = 'done'; // align with your JobStatus union
        (job as any).assetUrl = assetUrl;
        (job as any).resultBlobName = outName;
        if (species) (job as any).species = species;
        (job as any).finishedAt = new Date().toISOString();
        (job as any).updatedAt = new Date().toISOString();
        await updateJob(job).catch(() => {});
      }

      context.log('[worker] cartoonize finished', { jobId, petId, accountId });
    } catch (err: any) {
      const friendlyError = resolveFriendlyError(err);
      const rawMessage = err?.message || String(err);
      const userMessage = friendlyError?.message || rawMessage;
      if (job) {
        (job as any).status = 'failed';
        (job as any).err = userMessage;
        (job as any).updatedAt = new Date().toISOString();
        await updateJob(job).catch(() => {});
      }
      context.log('[worker] error:', rawMessage);
      if (friendlyError?.message && friendlyError.message !== rawMessage) {
        context.log('[worker] user-facing error:', friendlyError.message);
      }
      if (friendlyError?.tag === 'safety') {
        context.log('[worker] safety rejection', {
          jobId,
          accountId,
          petId,
          status: err?.status || err?.error?.status || err?.code,
          openaiCode: err?.error?.code,
        });
      }
    }
  },
});

// ---------- helpers ----------

async function enqueueStoreMockupInit(accountId: string, assetId: string) {
  if (!accountId || !assetId) return;
  try {
    const client = new QueueClient(STORAGE_CONN, STORE_MOCKUP_QUEUE);
    await client.createIfNotExists();
    await client.sendMessage(
      JSON.stringify({
        accountId,
        assetId,
      })
    );
  } catch (err) {
    console.warn('[workerCartoonize] failed to enqueue store mockup init', err);
  }
}

function isQueueMessage(x: any): x is QueueMessage {
  return !!x
    && typeof x.jobId === 'string'
    && typeof x.accountId === 'string'
    && typeof x.petId === 'string'
    && typeof x.sourceBlobName === 'string'
    && (typeof x.petName === 'string' || typeof x.petName === 'undefined');
}

function buildServerBasePrompt(params: { mode: 'photo' | 'cartoon'; styleHint?: string; petName?: string; species?: string }) {
  const name = (params.petName || '').trim();
  const subject = name || 'the pet';
  const possessive = name
    ? name.endsWith('s')
      ? `${name}'`
      : `${name}'s`
    : "the pet's";

  const species = (params.species || '').trim();
  const speciesFragment = species ? species : 'pet';
  const speciesLine = species
    ? `Keep the character unmistakably a ${speciesFragment}, retaining real ${speciesFragment} anatomy and traits.`
    : 'Keep the character unmistakably the same species with accurate anatomy and traits.';

  const brandLookLine =
    'Keep the FPP Cartoonizer brand look: clean bold outlines, bright playful colors, soft gradient shading, and a transparent background.';
  const lines = params.mode === 'photo'
    ? [
        brandLookLine,
        `Turn this real photo of ${subject} into an FPP Cartoonizer illustration.`,
        species
          ? `Highlight that ${subject} is a ${speciesFragment}. Preserve ${possessive} species, colors, markings, and pose.`
          : `Preserve ${possessive} species, colors, markings, and pose.`,
        'Make the character irresistibly cute and polished.',
      ]
    : [
        brandLookLine,
        `Refresh this existing FPP Cartoonizer illustration of ${subject} without changing the species or anatomy.`,
        speciesLine,
        'Maintain the original silhouette, body proportions, facial features, and any accessories so the pet stays recognizable.',
        'Apply gentle enhancements for clarity and cuteness without redesigning the character.',
        'Make sure uncommon species (like bats, walruses, elephants, etc.) remain accurate to their real-world traits.',
      ];

  if (params.styleHint) lines.push(`Style hint: ${params.styleHint}`);
  return lines.filter(Boolean).join(' ');
}

function normalizeQueueMessage(entry: unknown): QueueMessage | null {
  try {
    if (isQueueMessage(entry)) {
      return {
        ...entry,
        accountId: entry.accountId.trim(),
        species: typeof entry.species === 'string' ? entry.species.trim() : entry.species,
        contentIpAcceptance: sanitizeAcceptanceMarker(entry.contentIpAcceptance),
      };
    }
    if (typeof entry === 'string') {
      const obj = JSON.parse(entry);
      if (isQueueMessage(obj)) {
        return {
          ...obj,
          accountId: obj.accountId.trim(),
          species: typeof obj.species === 'string' ? obj.species.trim() : obj.species,
          contentIpAcceptance: sanitizeAcceptanceMarker(obj.contentIpAcceptance),
        };
      }
      return null;
    }
    return null;
  } catch {
    return null;
  }
}

async function streamToBuffer(readable: NodeJS.ReadableStream) {
  const chunks: Buffer[] = [];
  for await (const c of readable) chunks.push(Buffer.from(c));
  return Buffer.concat(chunks);
}

function normalizeSize(s?: string): AllowedSize {
  const v = (s || '').toLowerCase();
  switch (v) {
    case '256x256':
    case '512x512':
    case '1024x1024':
    case '1536x1024':
    case '1024x1536':
    case 'auto':
      return v as AllowedSize;
    case '768x768': // common request — map to nearest supported
      return '1024x1024';
    default:
      return '1024x1024';
  }
}

function detectMime(buf: Buffer): 'image/png' | 'image/jpeg' | 'image/webp' {
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (buf.length > 8 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) {
    return 'image/png';
  }
  // JPEG: FF D8 FF
  if (buf.length > 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return 'image/jpeg';
  }
  // WEBP: "RIFF" .... "WEBP"
  if (
    buf.length > 12 &&
    buf[0] === 0x52 && buf[1] === 0x49 && buf[2] === 0x46 && buf[3] === 0x46 &&
    buf[8] === 0x57 && buf[9] === 0x45 && buf[10] === 0x42 && buf[11] === 0x50
  ) {
    return 'image/webp';
  }
  // default safely to png
  return 'image/png';
}

function sanitizeAcceptanceMarker(value: any): LegalAcceptanceMarker | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const documentId = typeof value.documentId === 'string' ? value.documentId : undefined;
  const version = typeof value.version === 'string' ? value.version : undefined;
  if (!documentId || !version) return undefined;
  const marker: LegalAcceptanceMarker = { documentId: documentId as any, version };
  if (typeof value.acceptedAt === 'string') marker.acceptedAt = value.acceptedAt;
  if (value.scope === 'account' || value.scope === 'session') marker.scope = value.scope;
  return marker;
}

type FriendlyError = {
  message: string;
  tag?: 'safety' | string;
};

function resolveFriendlyError(err: any): FriendlyError | undefined {
  const messageCandidates = [
    typeof err?.error?.message === 'string' ? err.error.message : undefined,
    typeof err?.message === 'string' ? err.message : undefined,
  ].filter(Boolean) as string[];
  const normalized = messageCandidates.map((m) => m.toLowerCase());
  const status = err?.status || err?.error?.status || err?.code;
  const code = typeof err?.error?.code === 'string' ? err.error.code.toLowerCase() : undefined;
  const safetyRejected = normalized.some((msg) => msg.includes('rejected by the safety system'));
  const safetyCode = code && code.includes('content_policy');

  if ((status === 400 && safetyRejected) || safetyRejected || safetyCode) {
    return {
      message:
        'We could not finish this request because it conflicts with our creative safety rules. Remove any references to real-world logos, text, or characters and try again.',
      tag: 'safety',
    };
  }

  return undefined;
}
