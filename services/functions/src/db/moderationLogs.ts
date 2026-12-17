import { v4 as uuidv4 } from 'uuid';
import type { Container } from '@azure/cosmos';
import { getContainers } from '@petapp/common';

export type ModerationLogEntry = {
  id?: string;
  accountId: string;
  jobId?: string;
  petId?: string;
  sourceBlobName?: string;
  type: 'prompt' | 'image';
  context?: string;
  inputSummary?: string;
  model: string;
  flagged: boolean;
  categories?: Record<string, boolean>;
  categoryScores?: Record<string, number>;
  rawResult?: unknown;
  createdAt?: string;
};

let containerPromise: Promise<Container> | null = null;

async function getModerationContainer(): Promise<Container> {
  if (!containerPromise) {
    containerPromise = (async () => {
      const { moderationLogs } = await getContainers();
      return moderationLogs;
    })();
  }
  return containerPromise;
}

export async function logModeration(entry: ModerationLogEntry): Promise<void> {
  try {
    const container = await getModerationContainer();
    const now = new Date().toISOString();
    const doc = {
      id: entry.id || uuidv4(),
      accountId: entry.accountId,
      jobId: entry.jobId,
      petId: entry.petId,
      sourceBlobName: entry.sourceBlobName,
      type: entry.type,
      context: entry.context,
      inputSummary: entry.inputSummary,
      model: entry.model,
      flagged: entry.flagged,
      categories: entry.categories,
      categoryScores: entry.categoryScores,
      rawResult: entry.rawResult,
      createdAt: entry.createdAt || now,
      updatedAt: now,
    };
    await container.items.upsert(doc);
  } catch (err) {
    console.warn('[moderationLogs] failed to log moderation result', (err as any)?.message || err);
  }
}
