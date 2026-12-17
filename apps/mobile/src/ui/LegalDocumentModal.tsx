import * as React from 'react';
import { Modal, View, Text, StyleSheet, TouchableOpacity, ScrollView } from 'react-native';

import type { LegalDocument } from '@/lib/legalApi';
import { DescriptionBlocks } from './DescriptionBlocks';
import { Colors } from './colors';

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
  const filteredDocuments = React.useMemo(
    () => documents.filter((doc) => doc.id !== 'cookies-notice'),
    [documents]
  );

  React.useEffect(() => {
    if (visible) {
      setInternalDocId(activeDocumentId || filteredDocuments[0]?.id || null);
    }
  }, [visible, activeDocumentId, filteredDocuments]);

  const currentDoc =
    filteredDocuments.find((doc) => doc.id === (activeDocumentId || internalDocId)) ||
    filteredDocuments[0] ||
    null;

  const handleSelect = (docId: string) => {
    setInternalDocId(docId);
    onSelectDocument?.(docId);
  };

  return (
    <Modal
      visible={visible}
      animationType="slide"
      transparent
      onRequestClose={onDismiss}
      presentationStyle="overFullScreen"
      statusBarTranslucent
    >
      <View style={styles.overlay}>
        <View style={styles.sheet}>
          <View style={styles.sheetHeader}>
            <Text style={styles.sheetTitle}>Content & IP Rules</Text>
            <TouchableOpacity onPress={onDismiss} style={styles.closeBtn}>
              <Text style={styles.closeText}>Close</Text>
            </TouchableOpacity>
          </View>
          <View style={styles.tabRow}>
            {filteredDocuments.map((doc) => {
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
          <ScrollView
            style={styles.content}
            contentContainerStyle={styles.contentBody}
            showsVerticalScrollIndicator={false}
          >
            {currentDoc ? (
              <>
                <Text style={styles.version}>
                  Version {currentDoc.version}
                  {currentDoc.updatedAt ? ` • Updated ${currentDoc.updatedAt}` : ''}
                </Text>
                <DescriptionBlocks
                  blocks={currentDoc.descriptionBlocks}
                  fallbackText=""
                  wrapperStyle={{ marginTop: 12 }}
                />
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
    gap: 6,
    marginBottom: 12,
  },
  tab: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
    backgroundColor: '#F3F4F6',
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
    flexGrow: 0,
  },
  contentBody: {
    paddingBottom: 24,
    paddingHorizontal: 16,
  },
  version: {
    color: Colors.dim,
    fontSize: 13,
  },
  placeholder: {
    textAlign: 'center',
    color: Colors.dim,
    marginTop: 20,
  },
});
