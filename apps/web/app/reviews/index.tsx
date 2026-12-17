import * as React from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  ActivityIndicator,
  useWindowDimensions,
} from 'react-native';
import { useRouter } from 'expo-router';
import { Colors } from '@shared/ui/colors';
import { listAllComments, type ProductComment } from '@shared/lib/commentsApi';
import { RemoteImage } from '@web/ui/RemoteImage';

const PAGE_SIZE = 18;
const MAX_RATING = 5;

function initialsFrom(name: string) {
  const trimmed = (name || '').trim();
  if (!trimmed) return '?';
  const parts = trimmed.split(/\s+/).filter(Boolean);
  const first = parts[0]?.[0] ?? '';
  const last = parts.length > 1 ? parts[parts.length - 1]?.[0] ?? '' : '';
  return `${first}${last}`.toUpperCase() || '?';
}

function formatRating(value: number) {
  const safe = Number.isFinite(value) ? Math.max(0, Math.min(MAX_RATING, value)) : 0;
  const rounded = Math.round(safe * 10) / 10;
  return `${rounded} / ${MAX_RATING}`;
}

export default function ReviewsWebScreen() {
  const router = useRouter();
  const { width } = useWindowDimensions();
  const columns = width >= 1200 ? 3 : width >= 860 ? 2 : 1;
  const cardWidth = columns === 1 ? '100%' : 320;
  const contentPadding = width < 768 ? 24 : 48;
  const gridMaxWidth = Math.min(Math.max(width - contentPadding * 2, 320), 1100);

  const [reviews, setReviews] = React.useState<ProductComment[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [loadingMore, setLoadingMore] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [nextCursor, setNextCursor] = React.useState<string | null>(null);

  const loadReviews = React.useCallback(
    async (cursor: string | null, append: boolean) => {
      if (append) {
        setLoadingMore(true);
      } else {
        setLoading(true);
      }
      setError(null);
      try {
        const res = await listAllComments({ limit: PAGE_SIZE, cursor: cursor ?? undefined });
        const items = Array.isArray(res.items) ? res.items : [];
        setReviews((prev) => (append ? [...prev, ...items] : items));
        setNextCursor(res.nextCursor ?? null);
      } catch (err: any) {
        setError(err?.message || 'Unable to load reviews.');
      } finally {
        if (append) {
          setLoadingMore(false);
        } else {
          setLoading(false);
        }
      }
    },
    []
  );

  React.useEffect(() => {
    loadReviews(null, false);
  }, [loadReviews]);

  const handleLoadMore = React.useCallback(() => {
    if (!nextCursor || loadingMore) return;
    loadReviews(nextCursor, true);
  }, [nextCursor, loadingMore, loadReviews]);

  const isEmpty = !loading && !error && reviews.length === 0;

  return (
    <ScrollView
      contentContainerStyle={[
        styles.wrap,
        { paddingHorizontal: contentPadding, paddingBottom: 48 },
      ]}
    >
      <View style={[styles.header, { maxWidth: gridMaxWidth }]}>
        <Text style={styles.title}>Customer reviews</Text>
        <Text style={styles.subtitle}>What pet parents are saying about their custom cartoons.</Text>
        <TouchableOpacity style={styles.backLink} onPress={() => router.push('/')}>
          <Text style={styles.backLinkText}>Back to home</Text>
        </TouchableOpacity>
      </View>

      {loading ? (
        <View style={styles.loading}>
          <ActivityIndicator color={Colors.primary} />
        </View>
      ) : null}

      {error ? <Text style={styles.error}>{error}</Text> : null}

      {isEmpty ? (
        <View style={styles.empty}>
          <Text style={styles.emptyTitle}>No reviews yet</Text>
          <Text style={styles.emptySubtitle}>Check back once the first customer reviews are in.</Text>
        </View>
      ) : (
        <View style={[styles.grid, { maxWidth: gridMaxWidth }]}>
          {reviews.map((comment) => {
            const image = comment.images?.find((img) => img?.viewUrl)?.viewUrl;
            const name = comment.name || 'Anonymous';
            const rating = typeof comment.rating === 'number' ? comment.rating : 0;
            const meta = [comment.productId, comment.variantId].filter(Boolean).join(' - ');
            return (
              <View key={comment.id} style={[styles.card, { width: cardWidth }]}>
                {image ? (
                  <RemoteImage source={{ uri: image }} style={styles.image} contentFit="cover" />
                ) : (
                  <View style={styles.imageFallback}>
                    <Text style={styles.initials}>{initialsFrom(name)}</Text>
                  </View>
                )}
                <View style={styles.cardBody}>
                  <View style={styles.cardTopRow}>
                    <Text style={styles.name}>{name}</Text>
                    <Text style={styles.rating}>{formatRating(rating)}</Text>
                  </View>
                  <Text style={styles.comment} numberOfLines={6}>
                    {comment.comment || ''}
                  </Text>
                  {meta ? <Text style={styles.meta}>{meta}</Text> : null}
                </View>
              </View>
            );
          })}
        </View>
      )}

      {nextCursor ? (
        <TouchableOpacity
          style={[styles.loadMore, loadingMore && styles.loadMoreDisabled]}
          onPress={handleLoadMore}
          disabled={loadingMore}
        >
          <Text style={styles.loadMoreText}>{loadingMore ? 'Loading...' : 'Load more'}</Text>
        </TouchableOpacity>
      ) : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  wrap: {
    paddingTop: 32,
    gap: 18,
  },
  header: {
    width: '100%',
    alignSelf: 'center',
    gap: 6,
  },
  title: {
    fontSize: 32,
    fontWeight: '800',
    color: Colors.text,
  },
  subtitle: {
    color: Colors.dim,
  },
  backLink: {
    alignSelf: 'flex-start',
    paddingVertical: 4,
  },
  backLinkText: {
    color: Colors.primary,
    fontWeight: '700',
  },
  grid: {
    width: '100%',
    alignSelf: 'center',
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: 18,
  },
  card: {
    borderRadius: 18,
    backgroundColor: '#fff',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: '#e5e7eb',
    overflow: 'hidden',
  },
  image: {
    width: '100%',
    height: 210,
  },
  imageFallback: {
    width: '100%',
    height: 210,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#f1f5f9',
  },
  initials: {
    fontSize: 32,
    fontWeight: '800',
    color: Colors.primary,
  },
  cardBody: {
    padding: 16,
    gap: 8,
  },
  cardTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  name: {
    fontSize: 16,
    fontWeight: '800',
    color: Colors.text,
    flex: 1,
  },
  rating: {
    color: Colors.primary,
    fontWeight: '700',
  },
  comment: {
    color: Colors.dim,
    fontSize: 14,
    lineHeight: 20,
  },
  meta: {
    color: Colors.text,
    fontSize: 12,
    fontWeight: '600',
  },
  loading: {
    paddingVertical: 24,
    alignItems: 'center',
  },
  error: {
    textAlign: 'center',
    color: Colors.error ?? '#b00020',
    fontWeight: '600',
  },
  empty: {
    alignItems: 'center',
    gap: 8,
    paddingVertical: 24,
  },
  emptyTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: Colors.text,
  },
  emptySubtitle: {
    color: Colors.dim,
  },
  loadMore: {
    alignSelf: 'center',
    paddingHorizontal: 18,
    paddingVertical: 10,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: Colors.primary,
    marginTop: 8,
  },
  loadMoreDisabled: {
    opacity: 0.6,
  },
  loadMoreText: {
    color: Colors.primary,
    fontWeight: '700',
  },
});
