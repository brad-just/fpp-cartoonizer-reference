import * as React from 'react';
import { View, Text, StyleSheet, TouchableOpacity } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

import { Colors } from './colors';

type Props = {
  text: string;
  checked: boolean;
  onToggle: () => void;
  onViewRules?: () => void;
  disabled?: boolean;
};

export function IpConsentReminder({ text, checked, onToggle, onViewRules, disabled }: Props) {
  return (
    <View style={styles.wrapper}>
      <TouchableOpacity
        style={styles.checkboxRow}
        onPress={onToggle}
        activeOpacity={0.8}
        disabled={disabled}
      >
        <View style={[styles.checkbox, checked && styles.checkboxActive]}>
          {checked ? <Ionicons name="checkmark" size={14} color="#fff" /> : null}
        </View>
        <Text style={styles.label}>{text}</Text>
      </TouchableOpacity>
      {onViewRules ? (
        <TouchableOpacity onPress={onViewRules} activeOpacity={0.8} disabled={disabled}>
          <Text style={styles.link}>Review full rules</Text>
        </TouchableOpacity>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    padding: 12,
    borderRadius: 14,
    backgroundColor: '#F9FAFB',
    gap: 8,
  },
  checkboxRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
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
  label: {
    flex: 1,
    color: Colors.text,
    fontSize: 14,
  },
  link: {
    color: Colors.primary,
    fontWeight: '600',
  },
});
