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
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Colors } from '@shared/ui/colors';
import { getArticle, type ArticleDetail, type ArticleBlock } from '@shared/lib/articlesApi';
import { RemoteImage } from '@web/ui/RemoteImage';

function formatDate(value?: string) {
  if (!value) return '';
  const parsed = new Date(value);
  if (Number.isNaN(parsed.valueOf())) return value;
  return parsed.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
}

export default function ArticleDetailWebScreen() {
  const params = useLocalSearchParams<{ slug?: string }>();
  const router = useRouter();
  const { width } = useWindowDimensions();
  const contentPadding = width < 768 ? 24 : 48;
  const contentMaxWidth = Math.min(Math.max(width - contentPadding * 2, 320), 820);
  const slug = typeof params.slug === 'string' ? params.slug : '';

  const [article, setArticle] = React.useState<ArticleDetail | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    let active = true;
    if (!slug) {
      setLoading(false);
      setArticle(null);
      return;
    }
    setLoading(true);
    setError(null);
    getArticle(slug)
      .then((res) => {
        if (!active) return;
        setArticle(res);
      })
      .catch((err: any) => {
        if (!active) return;
        setError(err?.message || 'Unable to load article.');
      })
      .finally(() => {
        if (!active) return;
        setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [slug]);

  const blocks = React.useMemo(() => (article?.blocks ?? []) as ArticleBlock[], [article?.blocks]);
  const published = formatDate(article?.publishedAt);

  return (
    <ScrollView
      contentContainerStyle={[
        styles.wrap,
        { paddingHorizontal: contentPadding, paddingBottom: 48 },
      ]}
    >
      <View style={[styles.header, { maxWidth: contentMaxWidth }]}>
        <TouchableOpacity style={styles.backLink} onPress={() => router.push('/articles')}>
          <Text style={styles.backLinkText}>Back to articles</Text>
        </TouchableOpacity>
        {article ? (
          <>
            <Text style={styles.title}>{article.title}</Text>
            {published ? <Text style={styles.meta}>{published}</Text> : null}
            {article.tags && article.tags.length ? (
              <View style={styles.tagRow}>
                {article.tags.map((tag) => (
                  <View key={tag} style={styles.tagChip}>
                    <Text style={styles.tagText}>{tag}</Text>
                  </View>
                ))}
              </View>
            ) : null}
          </>
        ) : null}
      </View>

      {loading ? (
        <View style={styles.loading}>
          <ActivityIndicator color={Colors.primary} />
        </View>
      ) : null}

      {error ? <Text style={styles.error}>{error}</Text> : null}

      {!loading && !error && !article ? (
        <View style={styles.empty}>
          <Text style={styles.emptyTitle}>Article not found</Text>
          <Text style={styles.emptySubtitle}>Double check the link or browse all articles.</Text>
        </View>
      ) : null}

      {article?.coverImage ? (
        <View style={[styles.coverWrap, { maxWidth: contentMaxWidth }]}>
          <RemoteImage source={{ uri: article.coverImage }} style={styles.coverImage} contentFit="contain" />
        </View>
      ) : null}

      {article ? (
        <View style={[styles.body, { maxWidth: contentMaxWidth }]}>
          {blocks.length ? (
            blocks.map((block, index) => {
              if (block.type === 'heading') {
                const headingStyle =
                  block.level === 1 ? styles.h1 : block.level === 2 ? styles.h2 : styles.h3;
                return (
                  <Text key={`h-${index}`} style={headingStyle}>
                    {block.text}
                  </Text>
                );
              }
              if (block.type === 'list') {
                return (
                  <View key={`l-${index}`} style={styles.list}>
                    {(block.items || []).map((item, itemIndex) => (
                      <View key={`${item}-${itemIndex}`} style={styles.listRow}>
                        <Text style={styles.listBullet}>-</Text>
                        <Text style={styles.listText}>{item}</Text>
                      </View>
                    ))}
                  </View>
                );
              }
              if (block.type === 'image') {
                return (
                  <View key={`img-${index}`} style={styles.imageBlock}>
                    <RemoteImage source={{ uri: block.url }} style={styles.blockImage} contentFit="contain" />
                    {block.caption ? <Text style={styles.imageCaption}>{block.caption}</Text> : null}
                  </View>
                );
              }
              if (block.type === 'paragraph') {
                return (
                  <Text key={`p-${index}`} style={styles.paragraph}>
                    {block.text}
                  </Text>
                );
              }
              return null;
            })
          ) : (
            <Text style={styles.paragraph}>No content available.</Text>
          )}
        </View>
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
    gap: 8,
  },
  title: {
    fontSize: 34,
    fontWeight: '800',
    color: Colors.text,
  },
  meta: {
    color: Colors.dim,
    fontWeight: '600',
  },
  backLink: {
    alignSelf: 'flex-start',
    paddingVertical: 4,
  },
  backLinkText: {
    color: Colors.primary,
    fontWeight: '700',
  },
  coverWrap: {
    width: '100%',
    alignSelf: 'center',
    borderRadius: 20,
    overflow: 'hidden',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: '#e5e7eb',
    backgroundColor: '#f8fafc',
  },
  coverImage: {
    width: '100%',
    height: 320,
  },
  body: {
    width: '100%',
    alignSelf: 'center',
    gap: 12,
  },
  h1: {
    fontSize: 28,
    fontWeight: '800',
    color: Colors.text,
  },
  h2: {
    fontSize: 22,
    fontWeight: '800',
    color: Colors.text,
  },
  h3: {
    fontSize: 18,
    fontWeight: '700',
    color: Colors.text,
  },
  paragraph: {
    fontSize: 16,
    lineHeight: 24,
    color: Colors.text,
  },
  list: {
    gap: 6,
  },
  listRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
  },
  listBullet: {
    fontSize: 16,
    lineHeight: 24,
    color: Colors.text,
  },
  listText: {
    flex: 1,
    fontSize: 16,
    lineHeight: 24,
    color: Colors.text,
  },
  imageBlock: {
    gap: 8,
  },
  blockImage: {
    width: '100%',
    height: 320,
    borderRadius: 18,
    backgroundColor: '#f8fafc',
  },
  imageCaption: {
    color: Colors.dim,
    fontSize: 13,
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
});
