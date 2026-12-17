import { fetchLegalDocuments } from './legalApi';
import type { LegalDocument } from './legalApi';
import { isDocumentAccepted } from './legalHelpers';
import { clearUserAuthTokens } from './session';

type EnsureTermsOptions = {
  allowPending?: boolean;
};

export type EnsureTermsResult = {
  ok: boolean;
  pendingDocuments: LegalDocument[];
};

let lastEnforcedKey: string | null = null;
let inflight: Promise<EnsureTermsResult> | null = null;

function signature(docs: LegalDocument[]): string {
  return docs
    .map((doc) => `${doc.id}:${doc.version}:${doc.acceptance?.account?.version ?? ''}:${doc.acceptance?.session?.version ?? ''}`)
    .join('|');
}

async function forceLegalSignOut() {
  await clearUserAuthTokens('legal_required');
}

async function runEnsure(options: EnsureTermsOptions = {}): Promise<EnsureTermsResult> {
  try {
    const { documents = [] } = await fetchLegalDocuments();
    const pending = documents.filter(
      (doc) => doc.id !== 'cookies-notice' && !isDocumentAccepted(doc)
    );
    if (!pending.length) {
      lastEnforcedKey = null;
      return { ok: true, pendingDocuments: [] };
    }

    if (options.allowPending) {
      return { ok: false, pendingDocuments: pending };
    }

    const pendingKey = signature(pending);
    if (pendingKey === lastEnforcedKey) {
      return { ok: false, pendingDocuments: pending };
    }

    lastEnforcedKey = pendingKey;
    await forceLegalSignOut();
    return { ok: false, pendingDocuments: pending };
  } catch (err) {
    console.warn('[legal] ensureTerms failed', err);
    return { ok: true, pendingDocuments: [] };
  }
}

export function ensureTerms(options: EnsureTermsOptions = {}): Promise<EnsureTermsResult> {
  if (!inflight) {
    inflight = runEnsure(options).finally(() => {
      inflight = null;
    });
  }
  return inflight;
}
