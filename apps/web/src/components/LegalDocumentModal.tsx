import * as React from 'react';
import { Modal, View, Text, StyleSheet, TouchableOpacity, ScrollView } from 'react-native';
import type { LegalDocument } from '@shared/lib/legalApi';
import { Colors } from '@shared/ui/colors';

type Props = {
  visible: boolean;
  documents: LegalDocument[];
  activeDocumentId?: string | null;
  onSelectDocument?: (docId: string) => void;
  onDismiss: () => void;
};

export function LegalDocumentModal({
  visible,
  documents,
  activeDocumentId,
  onSelectDocument,
  onDismiss,
}: Props) {
  const [internalDocId, setInternalDocId] = React.useState<string | null>(null);
  const filteredDocs = React.useMemo(
    () => documents.filter((doc) => doc.id !== 'cookies-notice'),
    [documents]
  );

  React.useEffect(() => {
    if (visible) {
      setInternalDocId(activeDocumentId || filteredDocs[0]?.id || null);
    }
  }, [visible, activeDocumentId, filteredDocs]);

  const currentDoc =
    filteredDocs.find((doc) => doc.id === (activeDocumentId || internalDocId)) || filteredDocs[0] || null;

  const handleSelect = (docId: string) => {
    setInternalDocId(docId);
    onSelectDocument?.(docId);
  };

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onDismiss}>
      <View style={styles.overlay}>
        <View style={styles.sheet}>
          <View style={styles.sheetHeader}>
            <Text style={styles.sheetTitle}>Content & IP Rules</Text>
            <TouchableOpacity onPress={onDismiss} style={styles.closeBtn}>
              <Text style={styles.closeText}>Close</Text>
            </TouchableOpacity>
          </View>
          <View style={styles.tabRow}>
            {filteredDocs.map((doc) => {
              const active = currentDoc?.id === doc.id;
              return (
                <TouchableOpacity
                  key={doc.id}
                  style={[styles.tab, active && styles.tabActive]}
                  onPress={() => handleSelect(doc.id)}
                >
                  <Text style={[styles.tabText, active && styles.tabTextActive]}>{doc.title}</Text>
                </TouchableOpacity>
              );
            })}
          </View>
          <ScrollView contentContainerStyle={styles.content}>
            {currentDoc ? (
              <>
                <Text style={styles.version}>
                  Version {currentDoc.version}
                  {currentDoc.updatedAt ? ` • Updated ${currentDoc.updatedAt}` : ''}
                </Text>
                <View style={styles.blocks}>
                  {renderBlocks(currentDoc.descriptionBlocks)}
                </View>
              </>
            ) : (
              <Text style={styles.placeholder}>No legal documents available.</Text>
            )}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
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

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.45)',
    justifyContent: 'center',
    padding: 18,
  },
  sheet: {
    backgroundColor: '#fff',
    borderRadius: 18,
    padding: 18,
    maxHeight: '90%',
  },
  sheetHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
  },
  sheetTitle: {
    fontWeight: '800',
    fontSize: 18,
    color: Colors.text,
  },
  closeBtn: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
    backgroundColor: Colors.primary,
  },
  closeText: {
    color: '#fff',
    fontWeight: '700',
  },
  tabRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    marginHorizontal: -4,
    marginBottom: 12,
  },
  tab: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
    backgroundColor: '#F3F4F6',
    marginHorizontal: 4,
    marginBottom: 8,
  },
  tabActive: {
    backgroundColor: Colors.primary,
  },
  tabText: {
    color: Colors.text,
    fontSize: 13,
    fontWeight: '600',
  },
  tabTextActive: {
    color: '#fff',
  },
  content: {
    paddingBottom: 24,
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
    marginTop: 20,
  },
});

export default LegalDocumentModal;
