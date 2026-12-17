import * as React from 'react';

import {
  fetchLegalDocuments,
  acceptLegalDocuments,
  type LegalDocument,
  type LegalDocumentsResponse,
} from '@/lib/legalApi';
import { ensureGuestSession } from '@/lib/session';

type AcceptArgs = {
  documentIds: string[];
  captureScreenOverrides?: Record<string, string | undefined>;
};

export function useLegalDocuments() {
  const [documents, setDocuments] = React.useState<LegalDocument[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);

  const load = React.useCallback(async () => {
    setLoading(true);
    setError(null);

    const loadOnce = async (): Promise<LegalDocumentsResponse> => {
      const res = await fetchLegalDocuments();
      setDocuments(res.documents || []);
      return res;
    };

    try {
      return await loadOnce();
    } catch (err: any) {
      const msg = err?.message || '';
      // Retry once after ensuring a guest session if account/auth failures occur.
      if (/account|unauthor/i.test(msg)) {
        try {
          await ensureGuestSession(true);
          return await loadOnce();
        } catch (retryErr: any) {
          setError(retryErr?.message || msg || 'Unable to load legal terms');
          return { documents: [] } satisfies LegalDocumentsResponse;
        }
      }
      setError(msg || 'Unable to load legal terms');
      return { documents: [] } satisfies LegalDocumentsResponse;
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    load();
  }, [load]);

  const accept = React.useCallback(
    async ({ documentIds, captureScreenOverrides }: AcceptArgs) => {
      if (!documentIds.length) {
        return { documents };
      }
      const payloadDocs = documents
        .filter((doc) => documentIds.includes(doc.id))
        .map((doc) => ({
          id: doc.id,
          captureScreenId: captureScreenOverrides?.[doc.id] || doc.captureScreenId,
        }));
      if (!payloadDocs.length) {
        return { documents };
      }
      const res = await acceptLegalDocuments(payloadDocs);
      setDocuments(res.documents || []);
      return res;
    },
    [documents]
  );

  return {
    documents,
    loading,
    error,
    refresh: load,
    accept,
  };
}
