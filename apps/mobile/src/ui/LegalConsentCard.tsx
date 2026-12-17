import * as React from 'react';
import { View, Text, StyleSheet, TouchableOpacity, ActivityIndicator } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

import type { LegalDocument } from '@/lib/legalApi';
import { Colors } from './colors';

type Props = {
  documents: LegalDocument[];
  pendingDocuments: LegalDocument[];
  selections: Record<string, boolean>;
  onToggle: (docId: string) => void;
  onViewDocument: (docId?: string) => void;
  loading?: boolean;
  error?: string | null;
  disabled?: boolean;
  variant?: 'default' | 'compact';
  singleAttestation?: boolean;
  attestationText?: string;
};

export function LegalConsentCard({
  documents,
  pendingDocuments,
  selections,
  onToggle,
  onViewDocument,
  loading,
  error,
  disabled,
  variant = 'default',
  singleAttestation = false,
  attestationText,
}: Props) {
  const filteredDocuments = React.useMemo(
    () => documents.filter((doc) => doc.id !== 'cookies-notice'),
    [documents]
  );
  const filteredPending = React.useMemo(
    () => pendingDocuments.filter((doc) => doc.id !== 'cookies-notice'),
    [pendingDocuments]
  );
  const combinedBullets = React.useMemo(() => {
    const seen = new Set<string>();
    filteredDocuments.forEach((doc) => {
      (doc.previewBullets || []).forEach((bullet) => {
        const text = (bullet || '').trim();
        if (text) seen.add(text);
      });
    });
    return Array.from(seen).slice(0, 3);
  }, [filteredDocuments]);

  const acknowledged = filteredDocuments.length && !filteredPending.length;
  const pendingAccepted = filteredPending.every((doc) => selections[doc.id]);
  const showSingleAttestation = singleAttestation && filteredPending.length > 0;
  const attestationLabel =
    attestationText ||
    filteredPending.find((doc) => doc.acknowledgementText)?.acknowledgementText ||
    (filteredPending[0]
      ? `I agree to ${filteredPending[0].title}`
      : 'I agree to the Content & IP Rules');

  const handleAttestationToggle = React.useCallback(() => {
    if (disabled) return;
    const next = !pendingAccepted;
    filteredPending.forEach((doc) => {
      const checked = !!selections[doc.id];
      if (next && !checked) {
        onToggle(doc.id);
      } else if (!next && checked) {
        onToggle(doc.id);
      }
    });
  }, [disabled, pendingAccepted, filteredPending, selections, onToggle]);

  return (
    <View style={[styles.card, variant === 'compact' && styles.cardCompact]}>
      <View style={styles.header}>
        <View style={styles.iconWrap}>
          <Ionicons name="shield-checkmark" size={20} color="#fff" />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={styles.title}>Content & IP safety</Text>
          <Text style={styles.subtitle}>
            Keep logos, famous characters, and other people’s art out of your uploads.
          </Text>
        </View>
      </View>

      {error ? <Text style={styles.error}>{error}</Text> : null}

      {loading ? (
        <ActivityIndicator style={{ marginVertical: 12 }} />
      ) : (
        <>
          {combinedBullets.length ? (
            <View style={styles.bulletWrap}>
              {combinedBullets.map((bullet) => (
                <View key={bullet} style={styles.bulletRow}>
                  <View style={styles.bulletDot} />
                  <Text style={styles.bulletText}>{bullet}</Text>
                </View>
              ))}
            </View>
          ) : null}

          {showSingleAttestation ? (
            <TouchableOpacity
              onPress={handleAttestationToggle}
              activeOpacity={0.8}
              style={styles.checkboxRow}
              disabled={disabled}
            >
              <View style={[styles.checkbox, pendingAccepted && styles.checkboxActive]}>
                {pendingAccepted ? <Ionicons name="checkmark" size={14} color="#fff" /> : null}
              </View>
              <Text style={styles.checkboxLabel}>{attestationLabel}</Text>
            </TouchableOpacity>
          ) : (
            filteredPending.map((doc) => {
              const checked = !!selections[doc.id];
              return (
                <TouchableOpacity
                  key={doc.id}
                  onPress={() => onToggle(doc.id)}
                  activeOpacity={0.8}
                  style={styles.checkboxRow}
                  disabled={disabled}
                >
                  <View style={[styles.checkbox, checked && styles.checkboxActive]}>
                    {checked ? <Ionicons name="checkmark" size={14} color="#fff" /> : null}
                  </View>
                  <Text style={styles.checkboxLabel}>
                    {doc.acknowledgementText || `I agree to ${doc.title}`}
                  </Text>
                </TouchableOpacity>
              );
            })
          )}

          {acknowledged ? (
            <Text style={styles.successText}>
              Thanks for agreeing to the latest Terms and Content Rules.
            </Text>
          ) : null}

          <TouchableOpacity
            style={styles.linkRow}
            onPress={() => onViewDocument()}
            activeOpacity={0.8}
          >
            <Text style={styles.linkText}>Review full rules</Text>
            <Ionicons name="chevron-forward" size={16} color={Colors.primary} />
          </TouchableOpacity>
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: '#fff',
    borderRadius: 14,
    padding: 14,
    gap: 12,
    shadowColor: '#000',
    shadowOpacity: 0.05,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 2 },
  },
  cardCompact: {
    padding: 12,
  },
  header: {
    flexDirection: 'row',
    gap: 10,
    alignItems: 'center',
  },
  iconWrap: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: Colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: {
    fontWeight: '800',
    color: Colors.text,
  },
  subtitle: {
    color: Colors.dim,
    fontSize: 13,
    marginTop: 2,
  },
  error: {
    color: Colors.error ?? '#B00020',
    fontWeight: '700',
  },
  bulletWrap: {
    gap: 6,
  },
  bulletRow: {
    flexDirection: 'row',
    gap: 8,
    alignItems: 'flex-start',
  },
  bulletDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: Colors.primary,
    marginTop: 7,
  },
  bulletText: {
    fontSize: 14,
    color: Colors.text,
    flex: 1,
  },
  checkboxRow: {
    flexDirection: 'row',
    gap: 10,
    alignItems: 'center',
  },
  checkbox: {
    width: 22,
    height: 22,
    borderRadius: 4,
    borderWidth: 2,
    borderColor: Colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#fff',
  },
  checkboxActive: {
    backgroundColor: Colors.primary,
  },
  checkboxLabel: {
    flex: 1,
    color: Colors.text,
    fontSize: 14,
  },
  successText: {
    color: '#047857',
    fontWeight: '600',
    fontSize: 13,
  },
  linkRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 4,
  },
  linkText: {
    color: Colors.primary,
    fontWeight: '700',
    fontSize: 14,
  },
});
