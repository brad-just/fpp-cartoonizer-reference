import * as React from 'react';
import { ScrollView, View, Text, StyleSheet, ActivityIndicator, TouchableOpacity } from 'react-native';
import { fetchPublicLegalDocuments, type LegalDocument } from '@shared/lib/legalApi';
import { Colors } from '@shared/ui/colors';

type Props = {
  pageTitle: string;
  pageSubtitle?: string;
  idCandidates: string[];
  titleKeywords: string[];
};

function pickDocument(
  documents: LegalDocument[],
  idCandidates: string[],
  titleKeywords: string[]
): LegalDocument | null {
  if (!documents.length) return null;
  const byId = idCandidates
    .map((id) => documents.find((doc) => doc.id === id))
    .find(Boolean);
  if (byId) return byId || null;
  const keywords = titleKeywords.map((keyword) => keyword.toLowerCase());
  const byTitle = documents.find((doc) => {
    const title = (doc.title || '').toLowerCase();
    return keywords.every((keyword) => title.includes(keyword));
  });
  if (byTitle) return byTitle;
  const byLooseId = documents.find((doc) => {
    const id = (doc.id || '').toLowerCase();
    return keywords.some((keyword) => id.includes(keyword));
  });
  return byLooseId || null;
}

function renderBlocks(blocks?: any[]) {
  if (!Array.isArray(blocks)) return null;
  return blocks.map((block, idx) => {
    const key = `doc-block-${idx}`;
    const type = (block?.type || 'paragraph').toLowerCase();
    if (type === 'list' && Array.isArray(block?.items)) {
      return (
        <View key={key} style={styles.list}>
          {block.items.map((item: string, itemIdx: number) => (
            <View key={`${key}-${itemIdx}`} style={styles.listItem}>
              <View style={styles.bullet} />
              <Text style={styles.listText}>{item}</Text>
            </View>
          ))}
        </View>
      );
    }
    if (type === 'heading' && typeof block?.text === 'string') {
      return (
        <Text key={key} style={styles.heading}>
          {block.text}
        </Text>
      );
    }
    if (typeof block?.text === 'string') {
      return (
        <Text key={key} style={styles.paragraph}>
          {block.text}
        </Text>
      );
    }
    return null;
  });
}

export function LegalDocumentPage({ pageTitle, pageSubtitle, idCandidates, titleKeywords }: Props) {
  const [documents, setDocuments] = React.useState<LegalDocument[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);

  const load = React.useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetchPublicLegalDocuments();
      setDocuments(res.documents || []);
    } catch (err: any) {
      setError(err?.message || 'Unable to load legal document');
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    load();
  }, [load]);

  const doc = React.useMemo(
    () => pickDocument(documents, idCandidates, titleKeywords),
    [documents, idCandidates, titleKeywords]
  );

  return (
    <ScrollView contentContainerStyle={styles.wrap}>
      <Text style={styles.pageTitle}>{pageTitle}</Text>
      {pageSubtitle ? <Text style={styles.pageSubtitle}>{pageSubtitle}</Text> : null}
      <View style={styles.card}>
        {loading ? (
          <ActivityIndicator style={styles.loader} />
        ) : error ? (
          <View style={styles.errorBlock}>
            <Text style={styles.errorText}>{error}</Text>
            <TouchableOpacity style={styles.retryButton} onPress={load}>
              <Text style={styles.retryText}>Try again</Text>
            </TouchableOpacity>
          </View>
        ) : doc ? (
          <>
            <Text style={styles.docTitle}>{doc.title || pageTitle}</Text>
            <Text style={styles.version}>
              Version {doc.version}
              {doc.updatedAt ? ` • Updated ${doc.updatedAt}` : ''}
            </Text>
            <View style={styles.blocks}>{renderBlocks(doc.descriptionBlocks)}</View>
          </>
        ) : (
          <Text style={styles.placeholder}>No legal document available.</Text>
        )}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  wrap: {
    padding: 24,
    paddingBottom: 48,
    gap: 12,
  },
  pageTitle: {
    fontSize: 32,
    fontWeight: '800',
    color: Colors.text,
  },
  pageSubtitle: {
    color: Colors.dim,
    marginBottom: 12,
  },
  card: {
    backgroundColor: '#fff',
    borderRadius: 20,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: '#e5e7eb',
    padding: 18,
  },
  docTitle: {
    fontSize: 20,
    fontWeight: '700',
    color: Colors.text,
    marginBottom: 6,
  },
  version: {
    color: Colors.dim,
    fontSize: 13,
    marginBottom: 12,
  },
  blocks: {
    paddingRight: 8,
  },
  heading: {
    fontSize: 15,
    fontWeight: '700',
    color: Colors.text,
    marginTop: 12,
    marginBottom: 6,
  },
  paragraph: {
    color: Colors.text,
    fontSize: 14,
    marginBottom: 10,
  },
  list: {
    marginBottom: 12,
  },
  listItem: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    marginBottom: 6,
  },
  listText: {
    flex: 1,
    color: Colors.text,
    fontSize: 14,
  },
  bullet: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: Colors.primary,
    marginTop: 7,
    marginRight: 8,
  },
  placeholder: {
    textAlign: 'center',
    color: Colors.dim,
    marginTop: 12,
  },
  loader: {
    marginVertical: 12,
  },
  errorBlock: {
    gap: 12,
  },
  errorText: {
    color: Colors.error ?? '#B00020',
    fontWeight: '700',
  },
  retryButton: {
    alignSelf: 'flex-start',
    backgroundColor: Colors.primary,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 999,
  },
  retryText: {
    color: '#fff',
    fontWeight: '700',
  },
});

export default LegalDocumentPage;
