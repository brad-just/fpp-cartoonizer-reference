import * as React from 'react';
import {
  ActivityIndicator,
  Dimensions,
  FlatList,
  NativeScrollEvent,
  NativeSyntheticEvent,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';

import { Colors } from '@/ui/colors';
import { hasCompletedOnboarding, markOnboardingComplete } from '@/lib/onboarding';

type Slide = {
  key: string;
  title: string;
  subtitle: string;
  icon: React.ComponentProps<typeof Ionicons>['name'];
  tint: string;
};

const SLIDES: Slide[] = [
  {
    key: 'upload',
    title: 'Upload your pet photo',
    subtitle: 'Snap or import your buddy to start a new cartoon.',
    icon: 'cloud-upload-outline',
    tint: '#DBEAFE',
  },
  {
    key: 'cartoonize',
    title: 'Cartoonize your pet with AI',
    subtitle: 'Our models add playful personality in seconds.',
    icon: 'sparkles-outline',
    tint: '#FEF3C7',
  },
  {
    key: 'merch',
    title: 'Personalize merchandise',
    subtitle: 'Put the cartoon on tees, and more.',
    icon: 'shirt-outline',
    tint: '#F3E8FF',
  },
];

const { width: SCREEN_WIDTH } = Dimensions.get('window');

export default function OnboardingScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const listRef = React.useRef<FlatList<Slide>>(null);
  const [index, setIndex] = React.useState(0);
  const [booting, setBooting] = React.useState(true);

  React.useEffect(() => {
    let cancelled = false;

    (async () => {
      const seen = await hasCompletedOnboarding();
      if (cancelled) return;
      if (seen) {
        router.replace('/login');
      } else {
        setBooting(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [router]);

  const complete = React.useCallback(async () => {
    await markOnboardingComplete();
    router.replace('/login');
  }, [router]);

  const handleNext = React.useCallback(() => {
    if (index >= SLIDES.length - 1) {
      complete();
      return;
    }
    const nextIndex = index + 1;
    listRef.current?.scrollToIndex({ index: nextIndex, animated: true });
    setIndex(nextIndex);
  }, [index, complete]);

  const handleSkip = React.useCallback(() => {
    complete();
  }, [complete]);

  const onMomentumScrollEnd = React.useCallback(
    (event: NativeSyntheticEvent<NativeScrollEvent>) => {
      const next = Math.round(event.nativeEvent.contentOffset.x / SCREEN_WIDTH);
      setIndex(next);
    },
    [],
  );

  if (booting) {
    return (
      <View style={[styles.container, styles.loading]}>
        <ActivityIndicator />
      </View>
    );
  }

  return (
    <View style={[styles.container, { paddingTop: insets.top, paddingBottom: insets.bottom }]}>
      <View style={styles.header}>
        <TouchableOpacity onPress={handleSkip} hitSlop={12}>
          <Text style={styles.skip}>Skip</Text>
        </TouchableOpacity>
      </View>

      <FlatList
        ref={listRef}
        data={SLIDES}
        keyExtractor={(item) => item.key}
        horizontal
        pagingEnabled
        showsHorizontalScrollIndicator={false}
        onMomentumScrollEnd={onMomentumScrollEnd}
        renderItem={({ item }) => <SlideCard slide={item} />}
        getItemLayout={(_, i) => ({
          index: i,
          length: SCREEN_WIDTH,
          offset: SCREEN_WIDTH * i,
        })}
      />

      <View style={styles.footer}>
        <View style={styles.dots}>
          {SLIDES.map((slide, dotIndex) => (
            <View
              key={slide.key}
              style={[
                styles.dot,
                dotIndex === index && styles.dotActive,
              ]}
            />
          ))}
        </View>

        <TouchableOpacity style={styles.primaryCta} onPress={handleNext} activeOpacity={0.9}>
          <Text style={styles.primaryLabel}>
            {index === SLIDES.length - 1 ? 'Get started' : 'Next'}
          </Text>
          <Ionicons
            name={index === SLIDES.length - 1 ? 'arrow-forward-circle' : 'arrow-forward'}
            size={22}
            color="#fff"
          />
        </TouchableOpacity>
      </View>
    </View>
  );
}

function SlideCard({ slide }: { slide: Slide }) {
  return (
    <View style={[styles.slide, { width: SCREEN_WIDTH }]}>
      <View style={[styles.card, { backgroundColor: slide.tint }]}>
        <View style={styles.iconWrap}>
          <Ionicons name={slide.icon} size={72} color={Colors.primary ?? '#2E6CF6'} />
        </View>
        <Text style={styles.title}>{slide.title}</Text>
        <Text style={styles.subtitle}>{slide.subtitle}</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Colors?.bg ?? '#F8FAFF',
  },
  loading: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  header: {
    paddingHorizontal: 20,
    height: 52,
    alignItems: 'flex-end',
    justifyContent: 'center',
  },
  skip: {
    color: Colors?.text ?? '#0F172A',
    fontWeight: '600',
    fontSize: 16,
  },
  slide: {
    paddingHorizontal: 24,
    justifyContent: 'center',
    alignItems: 'center',
  },
  card: {
    width: SCREEN_WIDTH - 64,
    borderRadius: 28,
    paddingVertical: 48,
    paddingHorizontal: 28,
    alignItems: 'center',
    gap: 18,
    shadowColor: '#000',
    shadowOpacity: 0.08,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 6 },
    elevation: 3,
  },
  iconWrap: {
    width: 118,
    height: 118,
    borderRadius: 32,
    backgroundColor: '#fff',
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000',
    shadowOpacity: 0.12,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 6 },
    elevation: 4,
  },
  title: {
    fontSize: 22,
    fontWeight: '800',
    textAlign: 'center',
    color: Colors?.text ?? '#0F172A',
  },
  subtitle: {
    fontSize: 16,
    lineHeight: 22,
    textAlign: 'center',
    color: '#4B5563',
  },
  footer: {
    paddingHorizontal: 24,
    paddingBottom: 32,
    gap: 24,
  },
  dots: {
    flexDirection: 'row',
    justifyContent: 'center',
    gap: 10,
  },
  dot: {
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: '#D1D5DB',
  },
  dotActive: {
    backgroundColor: Colors?.primary ?? '#2E6CF6',
    width: 20,
  },
  primaryCta: {
    height: 56,
    borderRadius: 18,
    backgroundColor: Colors?.primary ?? '#2E6CF6',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  primaryLabel: {
    color: '#fff',
    fontSize: 18,
    fontWeight: '700',
  },
});
