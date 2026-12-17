import * as React from 'react';
import { View, Text, StyleSheet, Image, TouchableOpacity, useWindowDimensions, ScrollView } from 'react-native';
import { useRouter } from 'expo-router';
import { Colors } from '@shared/ui/colors';
import { listSpotlightComments, type ProductComment } from '@shared/lib/commentsApi';
import { RemoteImage } from '@web/ui/RemoteImage';

const HERO_IMAGE = require('../assets/icon.jpg');
const TRANSFORM_BEFORE = require('../assets/original-art.jpg');
const TRANSFORM_AFTER = require('../assets/cartoon-art.jpg');

const PRODUCTS = [
  {
    title: 'Custom Stickers',
    source: require('../assets/sticker-3x3-demo.jpg'),
    description: 'Fun vinyl stickers in 3x3", 4x4", and 5.5x5.5" sizes',
  },
  {
    title: 'Matte Posters',
    source: require('../assets/poster-02.jpg'),
    description: 'Museum-quality prints on thick Japanese matte paper',
  },
  {
    title: 'Framed Prints',
    source: require('../assets/print-02.jpg'),
    description: 'Ready-to-hang 10x10" framed artwork for your walls',
  },
  {
    title: 'T-Shirts',
    source: require('../assets/shirt-02.jpg'),
    description: 'Soft Bella + Canvas tees featuring your pet\'s portrait',
  },
];

const FEATURES = [
  {
    title: 'Upload Any Photo',
    description: 'Upload your favorite pet photo and we\'ll transform it into art automatically. It\'s completely self-service',
  },
  {
    title: 'Custom Cartoon Style',
    description: 'Each portrait is uniquely created to capture your pet\'s personality',
  },
  {
    title: 'Premium Products',
    description: 'High-quality materials that look great and last for years',
  },
  {
    title: 'Fast Turnaround',
    description: 'Get your custom products delivered right to your door',
  },
];

const MAX_STARS = 5;

function renderStars(value: number) {
  const safe = Math.max(0, Math.min(MAX_STARS, Math.round(value)));
  return `${'★'.repeat(safe)}${'☆'.repeat(MAX_STARS - safe)}`;
}

function initialsFrom(name: string) {
  const trimmed = (name || '').trim();
  if (!trimmed) return '?';
  const parts = trimmed.split(/\s+/).filter(Boolean);
  const first = parts[0]?.[0] ?? '';
  const last = parts.length > 1 ? parts[parts.length - 1]?.[0] ?? '' : '';
  return `${first}${last}`.toUpperCase() || '?';
}

export default function Landing() {
  const router = useRouter();
  const { width } = useWindowDimensions();
  const [spotlights, setSpotlights] = React.useState<ProductComment[]>([]);

  const isMobile = width < 640;
  const isTablet = width >= 640 && width < 1024;
  const pagePadding = isMobile ? 16 : 32;
  const heroImageSize = width > 0
    ? (isMobile ? width - pagePadding * 2 : Math.min(380, width * 0.35))
    : 300;
  const spotlightColumns = isMobile ? 1 : isTablet ? 2 : 3;

  React.useEffect(() => {
    listSpotlightComments({ limit: 6 })
      .then((data) => {
        setSpotlights(Array.isArray(data.items) ? data.items : []);
      })
      .catch(() => {});
  }, []);

  return (
    <ScrollView contentContainerStyle={styles.scroll}>
      {/* Hero Section */}
      <View style={[styles.hero, isMobile && styles.heroMobile]}>
        <View style={[styles.heroContent, isMobile && styles.heroContentMobile]}>
          <Text style={styles.overline}>CARTOONIFY YOUR PET</Text>
          <Text style={[styles.title, isMobile && styles.titleMobile]}>
            Turn pet photos into adorable cartoon portraits
          </Text>
          <Text style={[styles.subtitle, isMobile && styles.subtitleMobile]}>
            Upload your favorite pet photo and we'll transform it into a custom cartoon portrait. Then pick from stickers, posters, prints, and t-shirts to show off your furry friend.
          </Text>
          <View style={styles.heroButtons}>
            <TouchableOpacity
              style={styles.ctaPrimary}
              onPress={() => router.push('/pets/new')}
            >
              <Text style={styles.ctaPrimaryText}>Get Started</Text>
            </TouchableOpacity>
          </View>
        </View>
        <View style={[styles.heroImageWrap, { width: heroImageSize, height: heroImageSize }]}>
          <Image source={HERO_IMAGE} style={styles.heroImage} resizeMode="cover" />
        </View>
      </View>

      {/* How It Works Section */}
      <View style={[styles.section, styles.sectionAlt, { paddingHorizontal: pagePadding }]}>
        <Text style={styles.sectionTitle}>How It Works</Text>
        <Text style={styles.sectionSubtitle}>From photo to custom product in 3 simple steps</Text>
        <View style={[styles.transformRow, isMobile && styles.transformRowMobile]}>
          <View style={styles.transformStep}>
            <View style={[styles.transformImageFrame, { width: isMobile ? 120 : 160, height: isMobile ? 120 : 160 }]}>
              <Image source={TRANSFORM_BEFORE} style={styles.transformImage} resizeMode="cover" />
            </View>
            <Text style={styles.transformLabel}>1. Upload your photo</Text>
          </View>
          <Text style={[styles.transformArrow, isMobile && styles.transformArrowMobile]}>→</Text>
          <View style={styles.transformStep}>
            <View style={[styles.transformImageFrame, { width: isMobile ? 120 : 160, height: isMobile ? 120 : 160 }]}>
              <Image source={TRANSFORM_AFTER} style={styles.transformImage} resizeMode="cover" />
            </View>
            <Text style={styles.transformLabel}>2. We cartoonify it</Text>
          </View>
          <Text style={[styles.transformArrow, isMobile && styles.transformArrowMobile]}>→</Text>
          <View style={styles.transformStep}>
            <View style={[styles.transformImageFrame, { width: isMobile ? 120 : 160, height: isMobile ? 120 : 160 }]}>
              <Image source={require('../assets/print.jpg')} style={styles.transformImage} resizeMode="cover" />
            </View>
            <Text style={styles.transformLabel}>3. Get your product</Text>
          </View>
        </View>
      </View>

      {/* Products Section */}
      <View style={[styles.section, { paddingHorizontal: pagePadding }]}>
        <Text style={styles.sectionTitle}>Our Products</Text>
        <Text style={styles.sectionSubtitle}>Premium quality items featuring your pet's portrait</Text>
        <View style={[styles.productsGrid, isMobile && styles.productsGridMobile]}>
          {PRODUCTS.map((product) => (
            <View key={product.title} style={[styles.productCard, isMobile && styles.productCardMobile]}>
              <View style={styles.productImageWrap}>
                <Image source={product.source} style={styles.productImage} resizeMode="contain" />
              </View>
              <View style={styles.productBody}>
                <Text style={styles.productTitle}>{product.title}</Text>
                <Text style={styles.productDescription}>{product.description}</Text>
              </View>
            </View>
          ))}
        </View>
        <TouchableOpacity
          style={[styles.ctaPrimary, { marginTop: 32 }]}
          onPress={() => router.push('/pets/new')}
        >
          <Text style={styles.ctaPrimaryText}>Create Your Portrait</Text>
        </TouchableOpacity>
      </View>

      {/* Features Section */}
      <View style={[styles.section, styles.sectionAlt, { paddingHorizontal: pagePadding }]}>
        <Text style={styles.sectionTitle}>Why You'll Love It</Text>
        <View style={[styles.featuresGrid, isMobile && styles.featuresGridMobile]}>
          {FEATURES.map((feature) => (
            <View key={feature.title} style={[styles.featureCard, isMobile && styles.featureCardMobile]}>
              <Text style={styles.featureTitle}>{feature.title}</Text>
              <Text style={styles.featureDescription}>{feature.description}</Text>
            </View>
          ))}
        </View>
      </View>

      {/* Reviews Section */}
      {spotlights.length > 0 && (
        <View style={[styles.section, { paddingHorizontal: pagePadding }]}>
          <Text style={styles.sectionTitle}>What Customers Say</Text>
          <View style={[styles.spotlightGrid, { gap: isMobile ? 16 : 24 }]}>
            {spotlights.map((comment) => {
              const image = comment.images?.find((img) => img?.viewUrl)?.viewUrl;
              const name = comment.name || 'Anonymous';
              const rating = typeof comment.rating === 'number' ? comment.rating : 0;
              return (
                <View
                  key={comment.id}
                  style={[
                    styles.spotlightCard,
                    { width: spotlightColumns === 1 ? '100%' : 320 },
                  ]}
                >
                  {image ? (
                    <RemoteImage
                      source={{ uri: image }}
                      style={styles.spotlightImage}
                      contentFit="cover"
                    />
                  ) : (
                    <View style={styles.spotlightImageFallback}>
                      <Text style={styles.spotlightInitials}>{initialsFrom(name)}</Text>
                    </View>
                  )}
                  <View style={styles.spotlightBody}>
                    <View style={styles.spotlightTopRow}>
                      <Text style={styles.spotlightName}>{name}</Text>
                      <Text style={styles.spotlightRating}>{renderStars(rating)}</Text>
                    </View>
                    <Text style={styles.spotlightComment} numberOfLines={4}>
                      {comment.comment || ''}
                    </Text>
                  </View>
                </View>
              );
            })}
          </View>
        </View>
      )}

      {/* Final CTA */}
      <View style={[styles.finalCta, styles.sectionAlt, { paddingHorizontal: pagePadding }]}>
        <Text style={styles.finalCtaTitle}>Ready to cartoonify your pet?</Text>
        <Text style={styles.finalCtaSubtitle}>
          Upload a photo and we'll turn your furry friend into a custom cartoon portrait.
        </Text>
        <TouchableOpacity
          style={styles.ctaPrimary}
          onPress={() => router.push('/pets/new')}
        >
          <Text style={styles.ctaPrimaryText}>Get Started</Text>
        </TouchableOpacity>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  scroll: {
    paddingBottom: 64,
    overflow: 'hidden',
  },
  hero: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 64,
    paddingHorizontal: 32,
    gap: 48,
    flexWrap: 'wrap',
  },
  heroMobile: {
    flexDirection: 'column',
    paddingVertical: 40,
    paddingHorizontal: 0,
    gap: 32,
  },
  heroContent: {
    flex: 1,
    minWidth: 300,
    maxWidth: 520,
  },
  heroContentMobile: {
    minWidth: 0,
    flexShrink: 1,
    alignItems: 'center',
  },
  overline: {
    color: Colors.primary,
    fontWeight: '700',
    letterSpacing: 2,
    marginBottom: 12,
    fontSize: 12,
  },
  title: {
    fontSize: 42,
    fontWeight: '800',
    color: Colors.text,
    marginBottom: 16,
  },
  titleMobile: {
    fontSize: 32,
    textAlign: 'center',
  },
  subtitle: {
    fontSize: 18,
    lineHeight: 28,
    color: Colors.dim,
    marginBottom: 24,
  },
  subtitleMobile: {
    fontSize: 16,
    lineHeight: 24,
    textAlign: 'center',
  },
  heroButtons: {
    flexDirection: 'row',
    gap: 12,
  },
  ctaPrimary: {
    backgroundColor: Colors.primary,
    paddingVertical: 16,
    paddingHorizontal: 32,
    borderRadius: 999,
  },
  ctaPrimaryText: {
    color: '#fff',
    fontWeight: '700',
    fontSize: 16,
  },
  heroImageWrap: {
    borderRadius: 24,
    backgroundColor: '#fff',
    shadowColor: '#0f172a',
    shadowOpacity: 0.12,
    shadowRadius: 24,
    shadowOffset: { width: 0, height: 12 },
    overflow: 'hidden',
  },
  heroImage: {
    width: '100%',
    height: '100%',
  },
  section: {
    paddingVertical: 64,
    alignItems: 'center',
  },
  sectionAlt: {
    backgroundColor: '#f8fafc',
  },
  sectionTitle: {
    fontSize: 28,
    fontWeight: '800',
    color: Colors.text,
    marginBottom: 8,
    textAlign: 'center',
  },
  sectionSubtitle: {
    fontSize: 16,
    color: Colors.dim,
    marginBottom: 32,
    textAlign: 'center',
  },
  transformRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 24,
    flexWrap: 'wrap',
  },
  transformRowMobile: {
    gap: 16,
  },
  transformStep: {
    alignItems: 'center',
    gap: 12,
  },
  transformImageFrame: {
    borderRadius: 20,
    backgroundColor: '#fff',
    shadowColor: '#0f172a',
    shadowOpacity: 0.1,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 6 },
    overflow: 'hidden',
  },
  transformImage: {
    width: '100%',
    height: '100%',
  },
  transformLabel: {
    fontSize: 14,
    fontWeight: '600',
    color: Colors.text,
  },
  transformArrow: {
    fontSize: 32,
    fontWeight: '800',
    color: Colors.dim,
  },
  transformArrowMobile: {
    fontSize: 24,
  },
  productsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    width: '100%',
    maxWidth: 1000,
    gap: 20,
  },
  productsGridMobile: {
    flexDirection: 'column',
  },
  productCard: {
    backgroundColor: '#fff',
    borderRadius: 16,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: '#e5e7eb',
    overflow: 'hidden',
    width: '47%',
  },
  productCardMobile: {
    width: '100%',
  },
  productImageWrap: {
    width: '100%',
    height: 200,
    alignItems: 'center',
    justifyContent: 'center',
  },
  productImage: {
    width: '100%',
    height: '100%',
  },
  productBody: {
    padding: 16,
    gap: 6,
  },
  productTitle: {
    fontSize: 18,
    fontWeight: '700',
    color: Colors.text,
  },
  productDescription: {
    fontSize: 14,
    lineHeight: 22,
    color: Colors.dim,
  },
  featuresGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    width: '100%',
    maxWidth: 900,
    gap: 20,
  },
  featuresGridMobile: {
    flexDirection: 'column',
  },
  featureCard: {
    backgroundColor: '#fff',
    borderRadius: 16,
    padding: 24,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: '#e5e7eb',
    width: '47%',
  },
  featureCardMobile: {
    width: '100%',
  },
  featureTitle: {
    fontSize: 18,
    fontWeight: '700',
    color: Colors.text,
    marginBottom: 8,
  },
  featureDescription: {
    fontSize: 14,
    lineHeight: 22,
    color: Colors.dim,
  },
  spotlightGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    width: '100%',
  },
  spotlightCard: {
    borderRadius: 18,
    backgroundColor: '#fff',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: '#e5e7eb',
    overflow: 'hidden',
  },
  spotlightImage: {
    width: '100%',
    height: 180,
  },
  spotlightImageFallback: {
    width: '100%',
    height: 180,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#f1f5f9',
  },
  spotlightInitials: {
    fontSize: 32,
    fontWeight: '800',
    color: Colors.primary,
  },
  spotlightBody: {
    padding: 16,
    gap: 8,
  },
  spotlightTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  spotlightName: {
    fontSize: 16,
    fontWeight: '800',
    color: Colors.text,
    flex: 1,
  },
  spotlightRating: {
    color: Colors.primary,
    fontWeight: '700',
  },
  spotlightComment: {
    color: Colors.dim,
    fontSize: 14,
    lineHeight: 20,
  },
  finalCta: {
    paddingVertical: 64,
    alignItems: 'center',
    gap: 16,
  },
  finalCtaTitle: {
    fontSize: 28,
    fontWeight: '800',
    color: Colors.text,
    textAlign: 'center',
  },
  finalCtaSubtitle: {
    fontSize: 16,
    color: Colors.dim,
    textAlign: 'center',
    maxWidth: 400,
    marginBottom: 8,
  },
});
