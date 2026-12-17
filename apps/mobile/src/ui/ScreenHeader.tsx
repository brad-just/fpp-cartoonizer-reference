// apps/mobile/src/ui/ScreenHeader.tsx
import * as React from 'react';
import { View, Text, TouchableOpacity } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';

type Props = {
  title: string;
  onBack?: () => void;          // existing
  right?: React.ReactNode;      // NEW: right-side accessory
};

export function ScreenHeader({ title, onBack, right }: Props) {
  const insets = useSafeAreaInsets();
  return (
    <View style={{ backgroundColor: '#4DA1FF', paddingTop: insets.top + 6 }}>
      <View style={{ height: 48, justifyContent: 'center', alignItems: 'center' }}>
        {onBack && (
          <TouchableOpacity
            onPress={onBack}
            style={{ position: 'absolute', left: 16, top: '50%', marginTop: -16, padding: 8, borderRadius: 20 }}
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          >
            <Ionicons name="arrow-back" size={22} color="#fff" />
          </TouchableOpacity>
        )}

        {/* NEW: right-side accessory (e.g., profile) */}
        {right ? (
          <View
            style={{
              position: 'absolute',
              right: 16,
              top: '50%',
              marginTop: -22, // was -16 → raises the icon slightly
            }}
          >
            {right}
          </View>
        ) : null}

        <Text style={{ color: '#fff', fontSize: 22, fontWeight: '800' }}>{title}</Text>
      </View>
    </View>
  );
}
