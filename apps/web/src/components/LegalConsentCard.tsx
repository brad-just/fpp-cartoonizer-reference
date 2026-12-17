import * as React from 'react';
import { View, Text, StyleSheet, TouchableOpacity, ActivityIndicator } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import type { LegalDocument } from '@shared/lib/legalApi';
import { Colors } from '@shared/ui/colors';

type Props = {
  documents: LegalDocument[];
  pendingDocuments: LegalDocument[];
  selections: Record<string, boolean>;
  onToggle: (docId: string) => void;
  onViewDocument: (docId?: string) => void;
  loading?: boolean;
  error?: string | null;
  disabled?: boolean;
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
  singleAttestation = false,
  attestationText,
}: Props) {
  const combinedBullets = React.useMemo(() => {
    const seen = new Set<string>();
    documents.forEach((doc) => {
      (doc.previewBullets || []).forEach((bullet) => {
        const text = (bullet || '').trim();
        if (text) seen.add(text);
      });
    });
    return Array.from(seen).slice(0, 3);
  }, [documents]);

  const acknowledged = documents.length && !pendingDocuments.length;
  const filteredPending = pendingDocuments.filter((doc) => doc.id !== 'cookies-notice');
  const pendingAccepted = filteredPending.every((doc) => selections[doc.id]);
  const showSingleAttestation = singleAttestation && filteredPending.length > 0;
  const attestationLabel =
    attestationText ||
    filteredPending.find((doc) => doc.acknowledgementText)?.acknowledgementText ||
    (filteredPending[0] ? `I agree to ${filteredPending[0].title}` : 'I agree to the Content & IP Rules');

  const handleAttestationToggle = React.useCallback(() => {
    if (disabled) return;
    const next = !pendingAccepted;
    pendingDocuments.forEach((doc) => {
      const checked = !!selections[doc.id];
      if (next && !checked) {
        onToggle(doc.id);
      } else if (!next && checked) {
        onToggle(doc.id);
      }
    });
  }, [disabled, pendingAccepted, pendingDocuments, selections, onToggle]);

  return (
    <View style={styles.card}>
      <View style={styles.header}>
        <View style={styles.iconWrap}>
          <Ionicons name="shield-checkmark" size={20} color="#fff" />
        </View>
        <View style={styles.headerText}>
          <Text style={styles.title}>Content & IP safety</Text>
          <Text style={styles.subtitle}>Keep logos, famous characters, and other people’s art out of your uploads.</Text>
        </View>
      </View>

      {error ? <Text style={styles.error}>{error}</Text> : null}

      {loading ? (
        <ActivityIndicator style={styles.loader} />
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
            <CheckboxRow
              label={attestationLabel}
              checked={pendingAccepted}
              onPress={handleAttestationToggle}
              disabled={disabled}
            />
          ) : (
            filteredPending.map((doc) => (
              <CheckboxRow
                key={doc.id}
                label={doc.acknowledgementText || `I agree to ${doc.title}`}
                checked={!!selections[doc.id]}
                onPress={() => onToggle(doc.id)}
                disabled={disabled}
              />
            ))
          )}

          {acknowledged ? (
            <Text style={styles.successText}>Thanks for agreeing to the latest Terms and Content Rules.</Text>
          ) : null}

          <TouchableOpacity style={styles.linkRow} onPress={() => onViewDocument()} activeOpacity={0.8}>
            <Text style={styles.linkText}>Review full rules</Text>
            <Ionicons name="chevron-forward" size={16} color={Colors.primary} />
          </TouchableOpacity>
        </>
      )}
    </View>
  );
}

function CheckboxRow({
  label,
  checked,
  onPress,
  disabled,
}: {
  label: string;
  checked: boolean;
  onPress: () => void;
  disabled?: boolean;
}) {
  return (
    <TouchableOpacity onPress={onPress} activeOpacity={0.8} style={styles.checkboxRow} disabled={disabled}>
      <View style={[styles.checkbox, checked && styles.checkboxActive]}>
      {checked ? <Ionicons name="checkmark" size={14} color="#fff" /> : null}
      </View>
      <Text style={styles.checkboxLabel}>{label}</Text>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: '#fff',
    borderRadius: 14,
    padding: 16,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: '#e5e7eb',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 12,
  },
  iconWrap: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: Colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },
  headerText: {
    flex: 1,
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
    marginBottom: 8,
  },
  loader: {
    marginVertical: 12,
  },
  bulletWrap: {
    marginBottom: 12,
  },
  bulletRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    marginBottom: 6,
  },
  bulletDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: Colors.primary,
    marginTop: 7,
    marginRight: 8,
  },
  bulletText: {
    fontSize: 14,
    color: Colors.text,
    flex: 1,
  },
  checkboxRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 10,
  },
  checkbox: {
    width: 22,
    height: 22,
    borderRadius: 4,
    borderWidth: 2,
    borderColor: Colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 10,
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
    marginBottom: 8,
  },
  linkRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 4,
  },
  linkText: {
    color: Colors.primary,
    fontWeight: '700',
    fontSize: 14,
    marginRight: 6,
  },
});

export default LegalConsentCard;
