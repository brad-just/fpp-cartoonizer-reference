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

const HERO_IMAGE = require('../../assets/print-02.jpg');
const HERO_IMAGE_ALT = require('../../assets/print.jpg');
const TRANSFORM_BEFORE = require('../../assets/original-art.jpg');
const TRANSFORM_AFTER = require('../../assets/cartoon-art.jpg');

const LOOK_AND_FEEL = [
  'Modern 10×10" square format that works beautifully on its own or in a gallery wall',
  'Soft, matte finish that keeps colors rich without harsh glare',
  'Clean, minimalist frame that lets your pet\'s artwork be the star',
];

const FRAMING_DETAILS = [
  'Lightweight, ready-to-hang frame so you can enjoy your art right out of the box',
  'Crystal-clear front protector that keeps your print safe from dust and fingerprints',
  'Comes with hanging hardware included—just choose the perfect spot',
  'Makes a thoughtful gift for pet parents or a fun upgrade to your own home or office decor',
];

const FEATURES = [
  {
    title: 'Ready to Hang',
    description: 'Arrives with hardware included—no extra assembly or trips to the frame shop',
  },
  {
    title: 'Premium Quality',
    description: 'Museum-quality print with rich colors that pop against the matte finish',
  },
  {
    title: 'Protected Display',
    description: 'Crystal-clear front keeps your artwork safe from dust and fingerprints',
  },
  {
    title: 'Perfect Gift',
    description: 'A thoughtful, personalized gift for any pet lover in your life',
  },
];

const FAQ = [
  {
    question: 'What size is the framed print?',
    answer: 'Our framed prints come in a modern 10×10" square format, perfect for display on any wall.',
  },
  {
    question: 'Is it ready to hang?',
    answer: 'Yes! Each print arrives with hanging hardware already attached. Just pick your spot and hang it up.',
  },
  {
    question: 'What type of frame is used?',
    answer: 'We use a clean, minimalist wood frame with a lightweight construction designed to let your pet\'s artwork be the focal point.',
  },
  {
    question: 'Is the print protected?',
    answer: 'Absolutely. Each framed print includes a crystal-clear front protector that guards against dust and fingerprints while maintaining vibrant visibility.',
  },
  {
    question: 'Can I order multiple prints?',
    answer: 'Yes! Create a gallery wall featuring all your pets. Each print is ordered separately so you can mix and match.',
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

export default function PrintsLanding() {
  const router = useRouter();
  const { width } = useWindowDimensions();
  const [spotlights, setSpotlights] = React.useState<ProductComment[]>([]);
  const [expandedFaq, setExpandedFaq] = React.useState<number | null>(null);

  const isMobile = width < 640;
  const isTablet = width >= 640 && width < 1024;
  const pagePadding = isMobile ? 16 : 32;
  const heroImageSize = width > 0
    ? (isMobile ? width - pagePadding * 2 : Math.min(420, width * 0.4))
    : 300;
  const spotlightColumns = isMobile ? 1 : isTablet ? 2 : 3;

  React.useEffect(() => {
    listSpotlightComments({ limit: 3, productId: 'print' })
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
          <Text style={styles.overline}>PREMIUM FRAMED PRINTS</Text>
          <Text style={[styles.title, isMobile && styles.titleMobile]}>
            Wall-worthy pet art, ready to hang
          </Text>
          <Text style={[styles.subtitle, isMobile && styles.subtitleMobile]}>
            Turn your pet's custom cartoon portrait into a stunning 10×10" framed print. Arrives ready to hang and instantly brightens any room.
          </Text>
          <View style={styles.heroButtons}>
            <TouchableOpacity
              style={styles.ctaPrimary}
              onPress={() => router.push('/pets/new')}
            >
              <Text style={styles.ctaPrimaryText}>Create Your Print</Text>
            </TouchableOpacity>
          </View>
        </View>
        <View style={[styles.heroImageWrap, { width: heroImageSize, height: heroImageSize }]}>
          <Image source={HERO_IMAGE} style={styles.heroImage} resizeMode="contain" />
        </View>
      </View>

      {/* Product Showcase */}
      <View style={[styles.section, styles.sectionAlt, { paddingHorizontal: pagePadding }]}>
        <View style={[styles.showcaseRow, isMobile && styles.showcaseRowMobile]}>
          <View style={[styles.showcaseImageWrap, { width: isMobile ? '100%' : '45%' }]}>
            <Image source={HERO_IMAGE_ALT} style={styles.showcaseImage} resizeMode="contain" />
          </View>
          <View style={[styles.showcaseContent, isMobile && styles.showcaseContentMobile]}>
            <Text style={styles.showcaseTitle}>Look & Feel</Text>
            <View style={styles.bulletList}>
              {LOOK_AND_FEEL.map((item, index) => (
                <View key={index} style={styles.bulletItem}>
                  <View style={styles.bulletDot} />
                  <Text style={styles.bulletText}>{item}</Text>
                </View>
              ))}
            </View>
          </View>
        </View>
      </View>

      {/* Framing Details */}
      <View style={[styles.section, { paddingHorizontal: pagePadding }]}>
        <Text style={styles.sectionTitle}>Framing & Details</Text>
        <Text style={styles.sectionSubtitle}>Everything you need, right out of the box</Text>
        <View style={styles.detailsGrid}>
          {FRAMING_DETAILS.map((item, index) => (
            <View key={index} style={styles.detailCard}>
              <View style={styles.detailNumber}>
                <Text style={styles.detailNumberText}>{index + 1}</Text>
              </View>
              <Text style={styles.detailText}>{item}</Text>
            </View>
          ))}
        </View>
      </View>

      {/* How It Works Section */}
      <View style={[styles.section, styles.sectionAlt, { paddingHorizontal: pagePadding }]}>
        <Text style={styles.sectionTitle}>How It Works</Text>
        <Text style={styles.sectionSubtitle}>From photo to framed art in 3 simple steps</Text>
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
            <Text style={styles.transformLabel}>3. Get your framed print</Text>
          </View>
        </View>
      </View>

      {/* Features Section */}
      <View style={[styles.section, { paddingHorizontal: pagePadding }]}>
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
        <View style={[styles.section, styles.sectionAlt, { paddingHorizontal: pagePadding }]}>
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
      <View style={[styles.section, { paddingHorizontal: pagePadding }]}>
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
      <View style={[styles.finalCta, styles.sectionAlt, { paddingHorizontal: pagePadding }]}>
        <Text style={styles.finalCtaTitle}>Ready to brighten your walls?</Text>
        <Text style={styles.finalCtaSubtitle}>
          Upload a photo of your pet and we'll turn it into a beautiful framed print.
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
  showcaseRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 48,
    width: '100%',
    maxWidth: 1000,
  },
  showcaseRowMobile: {
    flexDirection: 'column',
    gap: 32,
  },
  showcaseImageWrap: {
    aspectRatio: 1,
    maxHeight: 400,
  },
  showcaseImage: {
    width: '100%',
    height: '100%',
  },
  showcaseContent: {
    flex: 1,
  },
  showcaseContentMobile: {
    width: '100%',
  },
  showcaseTitle: {
    fontSize: 24,
    fontWeight: '800',
    color: Colors.text,
    marginBottom: 20,
  },
  bulletList: {
    gap: 12,
  },
  bulletItem: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
  },
  bulletDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: Colors.primary,
    marginTop: 8,
  },
  bulletText: {
    flex: 1,
    fontSize: 16,
    lineHeight: 24,
    color: Colors.text,
  },
  detailsGrid: {
    width: '100%',
    maxWidth: 800,
    gap: 16,
  },
  detailCard: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 16,
    backgroundColor: '#fff',
    borderRadius: 12,
    padding: 20,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: '#e5e7eb',
  },
  detailNumber: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: Colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  detailNumberText: {
    color: '#fff',
    fontWeight: '700',
    fontSize: 16,
  },
  detailText: {
    flex: 1,
    fontSize: 16,
    lineHeight: 24,
    color: Colors.text,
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
