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

const HERO_IMAGE = require('../../assets/shirt-02.jpg');
const HERO_IMAGE_ALT = require('../../assets/shirt.jpg');
const TRANSFORM_BEFORE = require('../../assets/original-art.jpg');
const TRANSFORM_AFTER = require('../../assets/cartoon-art.jpg');

const STYLE_FIT = [
  'Regular unisex fit – Easy, everyday silhouette that isn\'t too tight or too boxy',
  'Lightweight & breathable – Perfect on its own or layered',
  'Side-seamed construction – Helps the shirt keep its shape and gives a slightly more fitted look',
];

const MATERIAL_DETAILS = [
  '100% Airlume combed and ring-spun cotton',
  'Lightweight, pre-shrunk cotton that feels smooth, soft, and keeps its shape wash after wash',
  'Tear-away label for extra comfort',
  'Shoulder-to-shoulder taping for added durability',
];

const SIZE_GUIDE = [
  { size: 'S', chest: '18"', length: '28"' },
  { size: 'M', chest: '20"', length: '29"' },
  { size: 'L', chest: '22"', length: '30"' },
  { size: 'XL', chest: '24"', length: '31"' },
];

const FEATURES = [
  {
    title: 'Bella + Canvas 3001',
    description: 'Industry-favorite blank known for its soft feel and flattering fit',
  },
  {
    title: 'Premium Cotton',
    description: 'Airlume combed and ring-spun cotton for a smooth, soft texture',
  },
  {
    title: 'Pre-Shrunk',
    description: 'Keeps its shape wash after wash—no surprise shrinking',
  },
  {
    title: 'Unisex Fit',
    description: 'Comfortable everyday silhouette that works for everyone',
  },
];

const FAQ = [
  {
    question: 'What brand of t-shirt do you use?',
    answer: 'We use the Bella + Canvas 3001, an industry-favorite blank known for its soft feel and flattering fit.',
  },
  {
    question: 'What material is the shirt?',
    answer: 'Our shirts are made from 100% Airlume combed and ring-spun cotton. It\'s lightweight, pre-shrunk, and incredibly soft.',
  },
  {
    question: 'Will the shirt shrink?',
    answer: 'The cotton is pre-shrunk, so it should maintain its size and shape through normal washing. We recommend washing in cold water and tumble drying low.',
  },
  {
    question: 'Is this a unisex fit?',
    answer: 'Yes! It\'s a regular unisex fit with side-seamed construction. Not too tight, not too boxy—just a comfortable everyday silhouette.',
  },
  {
    question: 'What sizes are available?',
    answer: 'We offer sizes from S to XL. Check our size guide for specific measurements.',
  },
  {
    question: 'What colors are available?',
    answer: 'Our t-shirts come in white, ocean blue, olive, maroon, pink, and black providing a classic backdrop that makes your pet\'s cartoon portrait pop.',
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

export default function TshirtsLanding() {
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
    listSpotlightComments({ limit: 3, productId: 'tshirt-black' })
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
          <Text style={styles.overline}>CUSTOM PET T-SHIRTS</Text>
          <Text style={[styles.title, isMobile && styles.titleMobile]}>
            Wear your pet with pride
          </Text>
          <Text style={[styles.subtitle, isMobile && styles.subtitleMobile]}>
            Meet your new favorite tee. Soft, lightweight, and featuring your pet's custom cartoon portrait. The Bella + Canvas 3001 feels amazing and flatters all body types.
          </Text>
          <View style={styles.heroButtons}>
            <TouchableOpacity
              style={styles.ctaPrimary}
              onPress={() => router.push('/pets/new')}
            >
              <Text style={styles.ctaPrimaryText}>Create Your T-Shirt</Text>
            </TouchableOpacity>
          </View>
        </View>
        <View style={[styles.heroImageWrap, { width: heroImageSize, height: heroImageSize }]}>
          <Image source={HERO_IMAGE} style={styles.heroImage} resizeMode="contain" />
        </View>
      </View>

      {/* Style & Fit Section */}
      <View style={[styles.section, styles.sectionAlt, { paddingHorizontal: pagePadding }]}>
        <View style={[styles.showcaseRow, isMobile && styles.showcaseRowMobile]}>
          <View style={[styles.showcaseImageWrap, { width: isMobile ? '100%' : '45%' }]}>
            <Image source={HERO_IMAGE_ALT} style={styles.showcaseImage} resizeMode="contain" />
          </View>
          <View style={[styles.showcaseContent, isMobile && styles.showcaseContentMobile]}>
            <Text style={styles.showcaseTitle}>Style & Fit</Text>
            <View style={styles.bulletList}>
              {STYLE_FIT.map((item, index) => (
                <View key={index} style={styles.bulletItem}>
                  <View style={styles.bulletDot} />
                  <Text style={styles.bulletText}>{item}</Text>
                </View>
              ))}
            </View>
          </View>
        </View>
      </View>

      {/* Material Details */}
      <View style={[styles.section, { paddingHorizontal: pagePadding }]}>
        <Text style={styles.sectionTitle}>Material & Details</Text>
        <Text style={styles.sectionSubtitle}>Premium quality you can feel</Text>
        <View style={styles.detailsGrid}>
          {MATERIAL_DETAILS.map((item, index) => (
            <View key={index} style={styles.detailCard}>
              <View style={styles.detailIcon}>
                <Text style={styles.detailIconText}>✓</Text>
              </View>
              <Text style={styles.detailText}>{item}</Text>
            </View>
          ))}
        </View>
      </View>

      {/* Size Guide */}
      <View style={[styles.section, styles.sectionAlt, { paddingHorizontal: pagePadding }]}>
        <Text style={styles.sectionTitle}>Size Guide</Text>
        <Text style={styles.sectionSubtitle}>Find your perfect fit</Text>
        <View style={styles.sizeTable}>
          <View style={styles.sizeTableHeader}>
            <Text style={[styles.sizeTableCell, styles.sizeTableHeaderText]}>Size</Text>
            <Text style={[styles.sizeTableCell, styles.sizeTableHeaderText]}>Chest</Text>
            <Text style={[styles.sizeTableCell, styles.sizeTableHeaderText]}>Length</Text>
          </View>
          {SIZE_GUIDE.map((row) => (
            <View key={row.size} style={styles.sizeTableRow}>
              <Text style={[styles.sizeTableCell, styles.sizeTableCellBold]}>{row.size}</Text>
              <Text style={styles.sizeTableCell}>{row.chest}</Text>
              <Text style={styles.sizeTableCell}>{row.length}</Text>
            </View>
          ))}
        </View>
      </View>

      {/* How It Works Section */}
      <View style={[styles.section, { paddingHorizontal: pagePadding }]}>
        <Text style={styles.sectionTitle}>How It Works</Text>
        <Text style={styles.sectionSubtitle}>From photo to custom tee in 3 simple steps</Text>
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
            <Text style={styles.transformLabel}>3. Get your t-shirt</Text>
          </View>
        </View>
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
        <Text style={styles.finalCtaTitle}>Ready to wear your pet?</Text>
        <Text style={styles.finalCtaSubtitle}>
          Upload a photo of your pet and we'll turn it into a custom cartoon t-shirt.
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
    maxWidth: 700,
    gap: 12,
  },
  detailCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 16,
    backgroundColor: '#fff',
    borderRadius: 12,
    padding: 20,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: '#e5e7eb',
  },
  detailIcon: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: Colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  detailIconText: {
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
  sizeTable: {
    width: '100%',
    maxWidth: 500,
    backgroundColor: '#fff',
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: '#e5e7eb',
    overflow: 'hidden',
  },
  sizeTableHeader: {
    flexDirection: 'row',
    backgroundColor: Colors.primary,
    paddingVertical: 12,
  },
  sizeTableHeaderText: {
    color: '#fff',
    fontWeight: '700',
  },
  sizeTableRow: {
    flexDirection: 'row',
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: '#e5e7eb',
    paddingVertical: 12,
  },
  sizeTableCell: {
    flex: 1,
    textAlign: 'center',
    fontSize: 15,
    color: Colors.text,
  },
  sizeTableCellBold: {
    fontWeight: '700',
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
