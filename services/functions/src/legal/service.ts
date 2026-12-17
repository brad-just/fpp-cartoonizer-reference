import { getAccountLegal, setAccountLegalAcceptance } from '../db/accountLegal';
import { getSession, setSessionLegalAcceptance } from '../db/sessions';
import { listLegalDocuments } from '../db/legalDocuments';
import type {
  LegalDocumentId,
  LegalAcceptancePublicRecord,
  LegalDocumentResponseItem,
  LegalAcceptanceRecord,
  LegalDocumentDefinition,
} from './types';

type RecordAcceptanceParams = {
  accountId: string;
  docIds: LegalDocumentId[];
  source?: string;
  captureScreenOverrides?: Record<LegalDocumentId, string | undefined>;
  userId?: string;
  sessionId?: string;
  ip?: string;
  userAgent?: string;
};

let cachedDocs: { docs: LegalDocumentDefinition[]; fetchedAt: number } | null = null;
const DOC_CACHE_TTL_MS = 5 * 60 * 1000;

export function sanitizeAcceptance(
  record?: LegalAcceptanceRecord | null
): LegalAcceptancePublicRecord | null {
  if (!record) return null;
  return {
    version: record.version,
    acceptedAt: record.acceptedAt,
    source: record.source,
    captureScreenId: record.captureScreenId,
  };
}

async function loadLegalDocuments(): Promise<LegalDocumentDefinition[]> {
  const now = Date.now();
  const shouldCache = (process.env.NODE_ENV || '').toLowerCase() !== 'test';
  if (shouldCache && cachedDocs && now - cachedDocs.fetchedAt < DOC_CACHE_TTL_MS) {
    return cachedDocs.docs;
  }
  try {
    const docs = await listLegalDocuments();
    const normalized = docs.map((doc) => ({
      ...doc,
      id: doc.id || doc.title || 'legal',
      title: doc.title || 'Legal',
      version: doc.version || 'v1',
      captureScreenId: doc.captureScreenId || `legal-${doc.id || 'doc'}`,
      descriptionBlocks: Array.isArray(doc.descriptionBlocks) ? doc.descriptionBlocks : [],
      previewBullets: Array.isArray(doc.previewBullets)
        ? doc.previewBullets.map((item) => String(item)).filter(Boolean)
        : undefined,
    }));
    if (shouldCache) {
      cachedDocs = { docs: normalized, fetchedAt: now };
    }
    return normalized;
  } catch (err) {
    console.warn('[legal] failed to load documents from cosmos', err);
    cachedDocs = null;
    return [];
  }
}

export function invalidateLegalDocumentCache() {
  cachedDocs = null;
}

export async function composeLegalDocumentResponse(
  accountId: string,
  sessionId?: string
): Promise<LegalDocumentResponseItem[]> {
  const [accountDoc, sessionDoc, documents] = await Promise.all([
    accountId ? getAccountLegal(accountId).catch(() => null) : Promise.resolve(null),
    accountId && sessionId ? getSession(accountId, sessionId).catch(() => null) : Promise.resolve(null),
    loadLegalDocuments(),
  ]);

  return documents.map((doc) => ({
    ...doc,
    acceptance: {
      account: sanitizeAcceptance(accountDoc && accountDoc.legal ? accountDoc.legal[doc.id] : undefined),
      session: sanitizeAcceptance(sessionDoc && sessionDoc.legal ? sessionDoc.legal[doc.id] : undefined),
    },
  }));
}

export async function recordLegalAcceptance(params: RecordAcceptanceParams): Promise<void> {
  const {
    accountId,
    docIds,
    source,
    captureScreenOverrides,
    userId,
    sessionId,
    ip,
    userAgent,
  } = params;
  if (!accountId) {
    throw new Error('accountId required for recording acceptance');
  }
  const catalog = await loadLegalDocuments();
  const catalogMap = new Map<LegalDocumentId, LegalDocumentDefinition>(
    catalog.map((doc) => [doc.id as LegalDocumentId, doc])
  );
  const docs = docIds
    .map((docId) => ({ docId, definition: catalogMap.get(docId) }))
    .filter((entry): entry is { docId: LegalDocumentId; definition: LegalDocumentDefinition } => !!entry.definition);

  if (!docs.length) return;

  const now = new Date().toISOString();
  const sourceLabel = source?.slice(0, 64) || 'mobile-app';

  for (const { docId, definition } of docs) {
    const captureScreenId =
      captureScreenOverrides?.[docId] || definition.captureScreenId || 'legal-mobile';
    const record: LegalAcceptanceRecord = {
      version: definition.version,
      acceptedAt: now,
      source: sourceLabel,
      captureScreenId,
      acceptedByAccountId: accountId,
      acceptedBySessionId: sessionId,
      acceptedByUserId: userId,
      acceptedIp: ip,
      userAgent,
    };

    if (sessionId) {
      await setSessionLegalAcceptance(accountId, sessionId, docId, record);
    }
    await setAccountLegalAcceptance(accountId, docId, record);
  }
}
