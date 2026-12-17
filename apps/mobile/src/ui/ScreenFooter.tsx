// ui/ScreenFooter.tsx
import * as React from 'react';
import { View, TouchableOpacity, StyleSheet, Text } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { usePathname, useRouter } from 'expo-router';
import { useCartBoot } from '@/stores/cart';

const BASE_HEIGHT = 58;

export function useFooterHeight() {
  const insets = useSafeAreaInsets();
  return BASE_HEIGHT + insets.bottom;
}

export function FooterSpacer() {
  const h = useFooterHeight();
  return <View style={{ height: h }} />;
}

export function ScreenFooter() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const pathname = (usePathname() || '');
  const { ready, count, refresh } = useCartBoot();

  React.useEffect(() => {
    if (!ready) {
      refresh().catch(() => {});
    }
  }, [ready, refresh]);

  const active: 'home' | 'gallery' | 'store' | 'cart' | null =
    pathname.startsWith('/(tabs)/cart') ? 'cart' :
    pathname.startsWith('/(tabs)/store') ? 'store' :
    pathname.startsWith('/(tabs)/gallery') ? 'gallery' :
    pathname.startsWith('/(tabs)/pets') ? 'home' :
    null;

  const Item = ({
    onPress,
    isActive,
    icon,
    iconActive,
    badge,
  }: { onPress: () => void; isActive: boolean; icon: any; iconActive: any; badge?: number }) => {
    const hasBadge = typeof badge === 'number' && badge > 0;
    return (
      <TouchableOpacity
        onPress={onPress}
        style={styles.item}
        accessibilityRole="button"
        accessibilityState={{ selected: isActive }}
      >
        <View>
          <Ionicons name={isActive ? iconActive : icon} size={24} color={isActive ? '#2563EB' : '#64748B'} />
          {hasBadge ? (
            <View style={styles.badge}>
              <Text style={styles.badgeText}>{badge > 99 ? '99+' : String(badge)}</Text>
            </View>
          ) : null}
        </View>
      </TouchableOpacity>
    );
  };

  return (
    <View style={[styles.wrap, { paddingBottom: insets.bottom }]}>
      <Item
        onPress={() => router.replace('/(tabs)/pets')}
        isActive={active === 'home'}
        icon="home-outline"
        iconActive="home"
      />
      <Item
        onPress={() => router.replace('/(tabs)/gallery')}
        isActive={active === 'gallery'}
        icon="images-outline"
        iconActive="images"
      />
      <Item
        onPress={() => router.replace('/(tabs)/store')}
        isActive={active === 'store'}
        icon="pricetags-outline"
        iconActive="pricetags"
      />
      <Item
        onPress={() => router.replace('/(tabs)/cart')}
        isActive={active === 'cart'}
        icon="cart-outline"
        iconActive="cart"
        badge={count}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    position: 'absolute',
    left: 0, right: 0, bottom: 0,
    backgroundColor: '#fff',
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: '#E5E7EB',
    flexDirection: 'row',
  },
  item: {
    flex: 1,
    height: BASE_HEIGHT,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badge: {
    position: 'absolute',
    top: -6,
    right: -10,
    backgroundColor: '#EF4444',
    borderRadius: 999,
    minWidth: 18,
    paddingHorizontal: 4,
    paddingVertical: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeText: {
    color: '#fff',
    fontSize: 10,
    fontWeight: '700',
  },
});
