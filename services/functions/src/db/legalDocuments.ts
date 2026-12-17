import type { Container } from '@azure/cosmos';

import { getContainers } from '@petapp/common';
import type { LegalDocumentDefinition, LegalDocumentId } from '../legal/types';

export type LegalDocumentDoc = LegalDocumentDefinition & {
  id: string;
  order?: number;
  active?: boolean;
};

let cached: Container | null = null;

async function legalDocumentsContainer(): Promise<Container> {
  if (!cached) {
    const { legalDocuments } = await getContainers();
    cached = legalDocuments;
  }
  return cached;
}

const DEFAULT_COOKIES_DOC_ID: LegalDocumentId = 'cookies-notice';
const DEFAULT_COOKIES_DOC: LegalDocumentDoc = {
  id: DEFAULT_COOKIES_DOC_ID,
  title: 'Cookie preferences',
  version: 'v2',
  updatedAt: '2024-08-01T00:00:00.000Z',
  captureScreenId: 'cookies-banner',
  acknowledgementText: 'I accept the selected cookie preferences.',
  descriptionBlocks: [
    {
      type: 'paragraph',
      text: 'We use essential cookies to run this site and keep you signed in. You can also allow marketing and analytics cookies.',
    },
    {
      type: 'paragraph',
      text: 'You can change your preferences later in your browser settings.',
    },
  ],
  previewBullets: [
    'Essential cookies keep the site running',
    'Marketing cookies help us to measure ad performance',
    'Analytics cookies help us improve the experience',
  ],
};

export async function listLegalDocuments(): Promise<LegalDocumentDoc[]> {
  const container = await legalDocumentsContainer();
  const iterator = container.items.query<LegalDocumentDoc>({
    query: 'SELECT * FROM c WHERE NOT IS_DEFINED(c.active) OR c.active = true',
  });
  const docs: LegalDocumentDoc[] = [];
  for await (const page of iterator.getAsyncIterator()) {
    for (const doc of page.resources || []) {
      docs.push(doc);
    }
  }
  const hasCookies = docs.some((d) => d.id === DEFAULT_COOKIES_DOC_ID);
  if (!hasCookies) {
    try {
      await container.items.upsert(DEFAULT_COOKIES_DOC, { disableAutomaticIdGeneration: true });
      docs.push(DEFAULT_COOKIES_DOC);
    } catch (err) {
      // best-effort; ignore
    }
  }
  docs.sort((a, b) => {
    const orderA = Number.isFinite(a.order) ? Number(a.order) : Number.MAX_SAFE_INTEGER;
    const orderB = Number.isFinite(b.order) ? Number(b.order) : Number.MAX_SAFE_INTEGER;
    if (orderA !== orderB) return orderA - orderB;
    return a.id.localeCompare(b.id);
  });
  return docs;
}

export async function getCookiesDocument(): Promise<LegalDocumentDoc> {
  const container = await legalDocumentsContainer();
  try {
    const { resource } = await container.item(DEFAULT_COOKIES_DOC_ID, DEFAULT_COOKIES_DOC_ID).read<LegalDocumentDoc>();
    if (resource) return resource;
  } catch {
    // ignore and fall back
  }
  await container.items.upsert(DEFAULT_COOKIES_DOC, { disableAutomaticIdGeneration: true }).catch(() => {});
  return DEFAULT_COOKIES_DOC;
}
