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
import { listArticles, type ArticleSummary } from '@shared/lib/articlesApi';
import { RemoteImage } from '@web/ui/RemoteImage';

const PAGE_SIZE = 12;

function formatDate(value?: string) {
  if (!value) return '';
  const parsed = new Date(value);
  if (Number.isNaN(parsed.valueOf())) return value;
  return parsed.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
}

export default function ArticlesWebScreen() {
  const router = useRouter();
  const { width } = useWindowDimensions();
  const columns = width >= 1200 ? 3 : width >= 860 ? 2 : 1;
  const cardWidth = columns === 1 ? '100%' : 320;
  const contentPadding = width < 768 ? 24 : 48;
  const gridMaxWidth = Math.min(Math.max(width - contentPadding * 2, 320), 1100);

  const [articles, setArticles] = React.useState<ArticleSummary[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [loadingMore, setLoadingMore] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [nextCursor, setNextCursor] = React.useState<string | null>(null);

  const loadArticles = React.useCallback(
    async (cursor: string | null, append: boolean) => {
      if (append) {
        setLoadingMore(true);
      } else {
        setLoading(true);
      }
      setError(null);
      try {
        const res = await listArticles({ limit: PAGE_SIZE, cursor: cursor ?? undefined });
        const items = Array.isArray(res.items) ? res.items : [];
        setArticles((prev) => (append ? [...prev, ...items] : items));
        setNextCursor(res.nextCursor ?? null);
      } catch (err: any) {
        setError(err?.message || 'Unable to load articles.');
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
    loadArticles(null, false);
  }, [loadArticles]);

  const handleLoadMore = React.useCallback(() => {
    if (!nextCursor || loadingMore) return;
    loadArticles(nextCursor, true);
  }, [nextCursor, loadingMore, loadArticles]);

  const isEmpty = !loading && !error && articles.length === 0;

  return (
    <ScrollView
      contentContainerStyle={[
        styles.wrap,
        { paddingHorizontal: contentPadding, paddingBottom: 48 },
      ]}
    >
      <View style={[styles.header, { maxWidth: gridMaxWidth }]}>
        <Text style={styles.title}>Discover</Text>
        <Text style={styles.subtitle}>
          Tips, product guides, and stories from the Furrywise team.
        </Text>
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
          <Text style={styles.emptyTitle}>No articles yet</Text>
          <Text style={styles.emptySubtitle}>Check back soon for new stories and tips.</Text>
        </View>
      ) : (
        <View style={[styles.grid, { maxWidth: gridMaxWidth }]}>
          {articles.map((article) => {
            const published = formatDate(article.publishedAt);
            return (
              <TouchableOpacity
                key={article.id}
                style={[styles.card, { width: cardWidth }]}
                onPress={() => router.push(`/articles/${article.slug}`)}
                activeOpacity={0.9}
              >
                {article.coverImage ? (
                  <RemoteImage source={{ uri: article.coverImage }} style={styles.image} contentFit="cover" />
                ) : (
                  <View style={styles.imageFallback}>
                    <Text style={styles.imageFallbackText}>Article</Text>
                  </View>
                )}
                <View style={styles.cardBody}>
                  <Text style={styles.cardTitle}>{article.title}</Text>
                  {published ? <Text style={styles.cardMeta}>{published}</Text> : null}
                  {article.excerpt ? (
                    <Text style={styles.cardExcerpt} numberOfLines={3}>
                      {article.excerpt}
                    </Text>
                  ) : null}
                  {article.tags && article.tags.length ? (
                    <View style={styles.tagRow}>
                      {article.tags.slice(0, 3).map((tag) => (
                        <View key={tag} style={styles.tagChip}>
                          <Text style={styles.tagText}>{tag}</Text>
                        </View>
                      ))}
                    </View>
                  ) : null}
                </View>
              </TouchableOpacity>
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
    height: 200,
  },
  imageFallback: {
    width: '100%',
    height: 200,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#f1f5f9',
  },
  imageFallbackText: {
    fontSize: 14,
    fontWeight: '700',
    color: Colors.primary,
  },
  cardBody: {
    padding: 16,
    gap: 8,
  },
  cardTitle: {
    fontSize: 18,
    fontWeight: '800',
    color: Colors.text,
  },
  cardMeta: {
    fontSize: 12,
    color: Colors.dim,
    fontWeight: '600',
  },
  cardExcerpt: {
    color: Colors.dim,
    fontSize: 14,
    lineHeight: 20,
  },
  tagRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  tagChip: {
    paddingVertical: 4,
    paddingHorizontal: 8,
    borderRadius: 999,
    backgroundColor: '#e2e8f0',
  },
  tagText: {
    fontSize: 11,
    fontWeight: '700',
    color: Colors.text,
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
