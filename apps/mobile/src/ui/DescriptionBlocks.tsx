import * as React from 'react';
import { View, Text, StyleSheet, type TextStyle, type ViewStyle } from 'react-native';

import type { DescriptionBlock } from '@/lib/shopApi';

type Props = {
  blocks?: DescriptionBlock[] | null;
  fallbackText?: string;
  wrapperStyle?: ViewStyle | ViewStyle[];
  textStyle?: TextStyle;
  headingStyle?: TextStyle;
  listStyle?: ViewStyle | ViewStyle[];
  bulletStyle?: ViewStyle | ViewStyle[];
};

export function DescriptionBlocks({
  blocks,
  fallbackText,
  wrapperStyle,
  textStyle,
  headingStyle,
  listStyle,
  bulletStyle,
}: Props) {
  const normalized = Array.isArray(blocks) ? blocks : null;

  if (normalized?.length) {
    return (
      <View style={[styles.wrap, wrapperStyle]}>
        {normalized.map((block, idx) => {
          const key = `desc-block-${idx}`;
          const type = (block?.type || 'paragraph').toLowerCase();
          if (type === 'list' && Array.isArray((block as any).items)) {
            return (
              <View key={key} style={[styles.list, listStyle]}>
                {(block as any).items.map((item: string, itemIdx: number) => (
                  <View key={`${key}-${itemIdx}`} style={styles.listItem}>
                    <View style={[styles.bullet, bulletStyle]} />
                    <Text style={[styles.text, styles.listItemText, textStyle]}>{item}</Text>
                  </View>
                ))}
              </View>
            );
          }
          if (type === 'heading' && typeof (block as any).text === 'string') {
            return (
              <Text key={key} style={[styles.heading, headingStyle]}>
                {(block as any).text}
              </Text>
            );
          }
          if (typeof (block as any).text === 'string') {
            return (
              <Text key={key} style={[styles.text, textStyle]}>
                {(block as any).text}
              </Text>
            );
          }
          return null;
        })}
      </View>
    );
  }

  if (typeof fallbackText === 'string' && fallbackText.trim()) {
    return <Text style={[styles.text, textStyle]}>{fallbackText.trim()}</Text>;
  }
  return null;
}

const styles = StyleSheet.create({
  wrap: {
    gap: 8,
  },
  text: {
    color: '#1F2937',
    fontSize: 14,
  },
  heading: {
    fontSize: 15,
    fontWeight: '700',
    color: '#111827',
  },
  list: {
    gap: 4,
  },
  listItem: {
    flexDirection: 'row',
    gap: 8,
    alignItems: 'flex-start',
  },
  listItemText: {
    flex: 1,
    flexShrink: 1,
  },
  bullet: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: '#2563EB',
    marginTop: 7,
  },
});
