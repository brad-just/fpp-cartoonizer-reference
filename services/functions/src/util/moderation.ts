import OpenAI from 'openai';
import { logModeration } from '../db/moderationLogs';
import type { ModerationSummary } from '../types';
import type { ModerationMultiModalInput } from 'openai/resources/moderations';

type ModerationInput = string | string[] | ModerationMultiModalInput[];

export interface RunModerationParams {
  openai: OpenAI;
  accountId: string;
  jobId?: string;
  petId?: string;
  sourceBlobName?: string;
  type: 'prompt' | 'image';
  context: string;
  input: ModerationInput;
}

export interface ModerationOutcome {
  flagged: boolean;
  categories: string[];
  summary: ModerationSummary;
}

const MODEL = process.env.OPENAI_MODERATION_MODEL || 'omni-moderation-latest';

export async function runModeration({
  openai,
  accountId,
  jobId,
  petId,
  sourceBlobName,
  type,
  context,
  input,
}: RunModerationParams): Promise<ModerationOutcome> {
  const response = await openai.moderations.create({
    model: MODEL,
    input,
  });

  const result = response.results?.[0];
  const categoriesRecord = toBooleanRecord(result?.categories);
  const categoryScoresRecord = toNumberRecord((result as any)?.category_scores);
  const categories = Object.entries(categoriesRecord)
    .filter(([, value]) => !!value)
    .map(([key]) => key);
  const flagged = !!result?.flagged;

  await logModeration({
    accountId,
    jobId,
    petId,
    sourceBlobName,
    type,
    context,
    inputSummary: summarizeInput(input),
    model: response.model,
    flagged,
    categories: categoriesRecord,
    categoryScores: categoryScoresRecord,
    rawResult: response,
  });

  const summary: ModerationSummary = {
    id: response.id,
    model: response.model,
    flagged,
    categories,
    categoryScores: categoryScoresRecord,
    createdAt: new Date().toISOString(),
    reason: categories.length ? `Flagged categories: ${categories.join(', ')}` : undefined,
  };

  return { flagged, categories, summary };
}

function summarizeInput(input: ModerationInput): string | undefined {
  if (!input) return undefined;
  if (typeof input === 'string') {
    return input;
  }
  if (Array.isArray(input)) {
    return input
      .map((item) => {
        if (typeof item === 'string') return item;
        const entry = item as ModerationMultiModalInput;
        if (entry.type === 'text') {
          return entry.text ?? '';
        }
        if (entry.type === 'image_url') {
          const url = entry.image_url?.url || '';
          if (url.startsWith('data:')) return 'data-url';
          return url.slice(0, 200);
        }
        return '[unknown]';
      })
      .join(' • ');
  }
  return undefined;
}

function toBooleanRecord(value: unknown): Record<string, boolean> {
  if (!value || typeof value !== 'object') return {};
  return Object.entries(value as Record<string, unknown>).reduce<Record<string, boolean>>((acc, [key, val]) => {
    acc[key] = Boolean(val);
    return acc;
  }, {});
}

function toNumberRecord(value: unknown): Record<string, number> | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const entries = Object.entries(value as Record<string, unknown>).map<[string, number]>(([key, val]) => [
    key,
    typeof val === 'number' ? val : Number(val) || 0,
  ]);
  return entries.length ? Object.fromEntries(entries) : undefined;
}
