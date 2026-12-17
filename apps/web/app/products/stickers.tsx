import * as React from 'react';
import {
  View,
  Text,
  StyleSheet,
  Image,
  TouchableOpacity,
  useWindowDimensions,
  ScrollView,
} from 'react-native';
import { useRouter } from 'expo-router';
import { Colors } from '@shared/ui/colors';
import { listSpotlightComments, type ProductComment } from '@shared/lib/commentsApi';
import { RemoteImage } from '@web/ui/RemoteImage';

const HERO_IMAGE = require('../../assets/sticker-3x3-demo.jpg');
const TRANSFORM_BEFORE = require('../../assets/original-art.jpg');
const TRANSFORM_AFTER = require('../../assets/cartoon-art.jpg');

const SIZES = [
  { size: '3×3"', description: 'Perfect for phone cases and small items' },
  { size: '4×4"', description: 'Great for laptops and water bottles' },
  { size: '5.5×5.5"', description: 'Ideal for larger surfaces and notebooks' },
];

const FEATURES = [
  {
    title: 'Multiple Sizes',
    description: 'Choose the perfect size for your laptop, phone case, and more',
  },
  {
    title: 'Vibrant Colors',
    description: 'High-quality sticker that brings your pet to life',
  },
  {
    title: 'Easy Application',
    description: 'Smooth application on any clean, flat surface',
  },
  {
    title: 'Repositionable',
    description: 'Carefully remove and reapply if needed',
  },
];

const INSTRUCTIONS = [
  'Apply the sticker to a clean, dust-free, oil-free, and moisture-free surface.',
  'After application, press the sticker down with a clean cloth to maximize adhesion and avoid air bubbles.',
  'Make sure that the sticker is applied correctly the first time. With every reapplication, the sticker\'s ability to stick will decrease.',
  'Apply the sticker to a flat surface only. If applied on items that bend, are round, or in a cylinder form, we can\'t guarantee its ability to hold.',
];

const FAQ = [
  {
    question: 'Can I remove and reapply a sticker?',
    answer: 'Stickers can be carefully removed, but adhesion decreases with each reapplication. We recommend applying it correctly the first time.',
  },
  {
    question: 'What surfaces work best?',
    answer: 'Clean, flat, smooth surfaces work best—laptops, phone cases, notebooks, and refrigerators are all great options.',
  },
  {
    question: 'How long do the stickers last?',
    answer: 'With proper application on a suitable surface, our stickers maintain their vibrant colors and adhesion for years.',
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

export default function StickersLanding() {
  const router = useRouter();
  const { width } = useWindowDimensions();
  const [spotlights, setSpotlights] = React.useState<ProductComment[]>([]);
  const [expandedFaq, setExpandedFaq] = React.useState<number | null>(null);

  const isMobile = width < 640;
  const isTablet = width >= 640 && width < 1024;
  const pagePadding = isMobile ? 16 : 32;
  const heroImageSize = width > 0
    ? (isMobile ? width - pagePadding * 2 : Math.min(400, width * 0.4))
    : 300;
  const featureColumns = isMobile ? 1 : isTablet ? 2 : 4;
  const spotlightColumns = isMobile ? 1 : isTablet ? 2 : 3;

  React.useEffect(() => {
    listSpotlightComments({ limit: 3, productId: 'sticker' })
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
          <Text style={styles.overline}>CUSTOM PET STICKERS</Text>
          <Text style={[styles.title, isMobile && styles.titleMobile]}>
            Turn your pet into a sticker
          </Text>
          <Text style={[styles.subtitle, isMobile && styles.subtitleMobile]}>
            Stick it onto your laptop, water bottle, phone case, or anywhere else you want to show off your furry friend.
          </Text>
          <View style={styles.heroButtons}>
            <TouchableOpacity
              style={styles.ctaPrimary}
              onPress={() => router.push('/pets/new')}
            >
              <Text style={styles.ctaPrimaryText}>Create Your Sticker</Text>
            </TouchableOpacity>
          </View>
        </View>
        <View style={[styles.heroImageWrap, { width: heroImageSize, height: heroImageSize }]}>
          <Image source={HERO_IMAGE} style={styles.heroImage} resizeMode="contain" />
        </View>
      </View>

      {/* Sizes Section */}
      <View style={[styles.section, { paddingHorizontal: pagePadding }]}>
        <Text style={styles.sectionTitle}>Available Sizes</Text>
        <Text style={styles.sectionSubtitle}>Choose the perfect size for your surface</Text>
        <View style={[styles.sizesGrid, isMobile && styles.sizesGridMobile]}>
          {SIZES.map((item) => (
            <View key={item.size} style={[styles.sizeCard, isMobile && styles.sizeCardMobile]}>
              <Text style={styles.sizeValue}>{item.size}</Text>
              <Text style={styles.sizeDescription}>{item.description}</Text>
            </View>
          ))}
        </View>
      </View>

      {/* How It Works Section */}
      <View style={[styles.section, styles.sectionAlt, { paddingHorizontal: pagePadding }]}>
        <Text style={styles.sectionTitle}>How It Works</Text>
        <Text style={styles.sectionSubtitle}>From photo to sticker in 3 simple steps</Text>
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
              <Image source={HERO_IMAGE} style={styles.transformImage} resizeMode="cover" />
            </View>
            <Text style={styles.transformLabel}>3. Get your sticker</Text>
          </View>
        </View>
      </View>

      {/* Features Section */}
      <View style={[styles.section, { paddingHorizontal: pagePadding }]}>
        <Text style={styles.sectionTitle}>Why You'll Love It</Text>
        <View style={[styles.featuresGrid, { gap: isMobile ? 16 : 24 }]}>
          {FEATURES.map((feature, index) => (
            <View
              key={feature.title}
              style={[
                styles.featureCard,
                { width: featureColumns === 1 ? '100%' : `${100 / featureColumns - 2}%` },
              ]}
            >
              <Text style={styles.featureTitle}>{feature.title}</Text>
              <Text style={styles.featureDescription}>{feature.description}</Text>
            </View>
          ))}
        </View>
      </View>

      {/* Application Instructions */}
      <View style={[styles.section, styles.sectionAlt, { paddingHorizontal: pagePadding }]}>
        <Text style={styles.sectionTitle}>Application Tips</Text>
        <Text style={styles.sectionSubtitle}>Get the best results with your sticker</Text>
        <View style={styles.instructionsList}>
          {INSTRUCTIONS.map((instruction, index) => (
            <View key={index} style={styles.instructionItem}>
              <View style={styles.instructionNumber}>
                <Text style={styles.instructionNumberText}>{index + 1}</Text>
              </View>
              <Text style={styles.instructionText}>{instruction}</Text>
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

      {/* FAQ Section */}
      <View style={[styles.section, styles.sectionAlt, { paddingHorizontal: pagePadding }]}>
        <Text style={styles.sectionTitle}>Frequently Asked Questions</Text>
        <View style={styles.faqList}>
          {FAQ.map((item, index) => (
            <TouchableOpacity
              key={index}
              style={styles.faqItem}
              onPress={() => setExpandedFaq(expandedFaq === index ? null : index)}
              activeOpacity={0.7}
            >
              <View style={styles.faqHeader}>
                <Text style={styles.faqQuestion}>{item.question}</Text>
                <Text style={styles.faqToggle}>{expandedFaq === index ? '−' : '+'}</Text>
              </View>
              {expandedFaq === index && (
                <Text style={styles.faqAnswer}>{item.answer}</Text>
              )}
            </TouchableOpacity>
          ))}
        </View>
      </View>

      {/* Final CTA */}
      <View style={[styles.finalCta, { paddingHorizontal: pagePadding }]}>
        <Text style={styles.finalCtaTitle}>Ready to create your sticker?</Text>
        <Text style={styles.finalCtaSubtitle}>
          Upload a photo of your pet and we'll turn it into a custom cartoon sticker.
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
    maxWidth: 500,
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
  sizesGrid: {
    flexDirection: 'row',
    gap: 16,
    justifyContent: 'center',
    flexWrap: 'wrap',
  },
  sizesGridMobile: {
    flexDirection: 'column',
    width: '100%',
  },
  sizeCard: {
    backgroundColor: '#fff',
    borderRadius: 16,
    padding: 24,
    alignItems: 'center',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: '#e5e7eb',
    minWidth: 160,
  },
  sizeCardMobile: {
    width: '100%',
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  sizeValue: {
    fontSize: 32,
    fontWeight: '800',
    color: Colors.primary,
    marginBottom: 8,
  },
  sizeDescription: {
    fontSize: 14,
    color: Colors.dim,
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
  featuresGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    width: '100%',
    maxWidth: 1000,
  },
  featureCard: {
    backgroundColor: '#fff',
    borderRadius: 16,
    padding: 24,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: '#e5e7eb',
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
  instructionsList: {
    width: '100%',
    maxWidth: 600,
    gap: 16,
  },
  instructionItem: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 16,
  },
  instructionNumber: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: Colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  instructionNumberText: {
    color: '#fff',
    fontWeight: '700',
    fontSize: 14,
  },
  instructionText: {
    flex: 1,
    fontSize: 15,
    lineHeight: 24,
    color: Colors.text,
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
  faqList: {
    width: '100%',
    maxWidth: 700,
    gap: 12,
  },
  faqItem: {
    backgroundColor: '#fff',
    borderRadius: 12,
    padding: 20,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: '#e5e7eb',
  },
  faqHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 16,
  },
  faqQuestion: {
    fontSize: 16,
    fontWeight: '700',
    color: Colors.text,
    flex: 1,
  },
  faqToggle: {
    fontSize: 24,
    fontWeight: '600',
    color: Colors.primary,
  },
  faqAnswer: {
    marginTop: 12,
    fontSize: 15,
    lineHeight: 24,
    color: Colors.dim,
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
