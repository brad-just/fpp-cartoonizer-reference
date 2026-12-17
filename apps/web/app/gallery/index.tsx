import * as React from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  useWindowDimensions,
  TouchableOpacity,
  ActivityIndicator,
  Platform,
  Modal,
  Pressable,
} from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Colors } from '@shared/ui/colors';
import { RemoteImage } from '@web/ui/RemoteImage';
import { getGallery, deleteGalleryAssets } from '@shared/lib/api.extra';

export default function GalleryWebScreen() {
  const params = useLocalSearchParams<{ petId?: string }>();
  const router = useRouter();
  const qc = useQueryClient();
  const petId = typeof params.petId === 'string' ? params.petId : undefined;
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const contentPadding = width < 768 ? 32 : 64;
  const availableWidth = Math.max(width - contentPadding, 320);
  const queryKey = React.useMemo(() => ['web-gallery', petId ?? 'all'], [petId]);

  const galleryQ = useInfiniteQuery({
    queryKey,
    queryFn: ({ pageParam }) => getGallery({ petId: petId ?? undefined, cursor: pageParam ?? null, limit: 60 }),
    getNextPageParam: (page: any) => page?.nextCursor || undefined,
    initialPageParam: null as string | null,
  });

  const items = React.useMemo(() => (galleryQ.data?.pages ?? []).flatMap((page: any) => page.items ?? page), [galleryQ.data]);
  const isEmpty = !galleryQ.isLoading && items.length === 0;
  const [selected, setSelected] = React.useState<Set<string>>(new Set());
  const [viewerItem, setViewerItem] = React.useState<any | null>(null);
  const handleAddPhoto = React.useCallback(() => {
    if (petId) {
      router.push({ pathname: '/pets/new', params: { petId } });
    } else {
      router.push('/pets/new');
    }
  }, [router, petId]);

  const deleteMutation = useMutation({
    mutationFn: async (ids: string[]) => {
      if (!ids.length) return;
      await deleteGalleryAssets(ids);
    },
    onSuccess: (_d, ids) => {
      qc.setQueryData(queryKey, (prev: any) => {
        if (!prev?.pages) return prev;
        const nextPages = prev.pages.map((page: any) => {
          if (!Array.isArray(page?.items)) return page;
          return { ...page, items: page.items.filter((it: any) => !ids.includes(it.id)) };
        });
        return { ...prev, pages: nextPages };
      });
      setSelected(new Set());
    },
    onError: (err: any) => Alert.alert('Delete failed', err?.message || 'Please try again.'),
  });

  const toggleSelect = (id: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });
  };

  const handleDeleteSelected = () => {
    const ids = Array.from(selected);
    if (!ids.length) return;
    if (Platform.OS === 'web') {
      if (window.confirm(`Delete ${ids.length} image(s)? This cannot be undone.`)) {
        deleteMutation.mutate(ids);
      }
      return;
    }
    Alert.alert('Delete images?', `These ${ids.length} image(s) will be removed from your gallery.`, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: () => deleteMutation.mutate(ids) },
    ]);
  };

  const handleDeleteOne = (id: string) => {
    if (!id) return;
    if (Platform.OS === 'web') {
      if (window.confirm('Delete this image? This cannot be undone.')) {
        deleteMutation.mutate([id]);
      }
      return;
    }
    Alert.alert('Delete image?', 'This image will be removed from your gallery.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: () => deleteMutation.mutate([id]) },
    ]);
  };

  const columns = React.useMemo(() => {
    if (width >= 1800) return 6;
    if (width >= 1500) return 5;
    if (width >= 1200) return 4;
    if (width >= 900) return 3;
    if (width >= 600) return 2;
    return 1;
  }, [width]);
  const gap = width < 700 ? 12 : 16;
  const maxWidth = Math.min(availableWidth, 1280);
  const tileSize = React.useMemo(() => {
    const clamped = maxWidth - gap * (columns - 1);
    return Math.floor(clamped / Math.max(columns, 1));
  }, [maxWidth, columns, gap]);

  return (
    <ScrollView contentContainerStyle={[styles.wrap, { paddingBottom: insets.bottom + 48 }]}>
      <View style={styles.headerRow}>
        <View>
          <Text style={styles.title}>Gallery</Text>
          <Text style={styles.subtitle}>{petId ? 'Recent renders for this pet.' : 'All of your cartoonized art.'}</Text>
        </View>
        <TouchableOpacity style={styles.primary} onPress={handleAddPhoto}>
          <Text style={styles.primaryText}>Add photo</Text>
        </TouchableOpacity>
      </View>

      {selected.size > 0 ? (
        <View style={styles.actionsRow}>
          <Text style={styles.selectionText}>{selected.size} selected</Text>
          <TouchableOpacity
            style={[styles.deleteBtn, deleteMutation.isPending && { opacity: 0.6 }]}
            disabled={deleteMutation.isPending}
            onPress={handleDeleteSelected}
          >
            <Text style={styles.deleteBtnText}>{deleteMutation.isPending ? 'Deleting…' : 'Delete selected'}</Text>
          </TouchableOpacity>
        </View>
      ) : null}

      {galleryQ.isLoading ? (
        <View style={styles.loading}>
          <ActivityIndicator color={Colors.primary} />
        </View>
      ) : null}

      {isEmpty ? (
        <View style={styles.emptyState}>
          <Text style={styles.emptyTitle}>No images yet</Text>
          <Text style={styles.emptySubtitle}>Cartoonize a pet to see your gallery here.</Text>
          <TouchableOpacity style={styles.cta} onPress={handleAddPhoto}>
            <Text style={styles.ctaText}>Add a pet</Text>
          </TouchableOpacity>
        </View>
      ) : (
        <View
          style={[
            styles.grid,
            {
              maxWidth,
              justifyContent: columns === 1 ? 'center' : 'flex-start',
              alignSelf: columns === 1 ? 'center' : 'flex-start',
            },
          ]}
        >
          {items.map((item: any, index) => {
            const selectedItem = selected.has(item.id);
            return (
              <View
                key={`${item.id ?? index}`}
                style={[
                  {
                    width: tileSize,
                    marginRight: (index + 1) % columns === 0 ? 0 : gap,
                    marginBottom: gap,
                  },
                ]}
              >
                <TouchableOpacity activeOpacity={0.9} onPress={() => toggleSelect(item.id)}>
                  <RemoteImage
                    // Prefer the auth-protected viewUrl so we don't rely on SAS assetUrl blobs.
                    source={{ uri: item.viewUrl || item.assetUrl }}
                    style={[
                      styles.tile,
                      selectedItem && styles.tileSelected,
                      { height: Math.floor(tileSize * 0.9), width: '90%', alignSelf: 'center' },
                    ]}
                    priority={index < columns ? 'high' : 'normal'}
                    contentFit="cover"
                  />
                </TouchableOpacity>
                {selectedItem ? (
                  <View style={styles.tileActions}>
                    <TouchableOpacity
                      style={styles.deleteBtnInline}
                      onPress={() => handleDeleteOne(item.id)}
                    >
                      <Text style={styles.deleteBtnInlineText}>Delete</Text>
                    </TouchableOpacity>
                    {selected.size === 1 ? (
                      <TouchableOpacity onPress={() => setViewerItem(item)}>
                        <Text style={styles.viewLink}>View full screen</Text>
                      </TouchableOpacity>
                    ) : null}
                  </View>
                ) : null}
              </View>
            );
          })}
        </View>
      )}

      {galleryQ.hasNextPage ? (
        <TouchableOpacity
          style={styles.loadMore}
          onPress={() => {
            if (!galleryQ.isFetchingNextPage) galleryQ.fetchNextPage();
          }}
        >
          <Text style={styles.loadMoreText}>{galleryQ.isFetchingNextPage ? 'Loading…' : 'Load more'}</Text>
        </TouchableOpacity>
      ) : null}

      <Modal transparent visible={!!viewerItem} animationType="fade" onRequestClose={() => setViewerItem(null)}>
        <View style={styles.viewerOverlay}>
          <View style={styles.viewerCard}>
            <TouchableOpacity style={styles.viewerClose} onPress={() => setViewerItem(null)}>
              <Text style={styles.viewerCloseText}>×</Text>
            </TouchableOpacity>
            {viewerItem ? (
              <RemoteImage
                source={{ uri: viewerItem.viewUrl || viewerItem.assetUrl }}
                style={styles.viewerImage}
                contentFit="contain"
              />
            ) : null}
          </View>
        </View>
      </Modal>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  wrap: {
    paddingTop: 16,
  },
  headerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    alignItems: 'flex-end',
    marginBottom: 16,
  },
  title: {
    fontSize: 32,
    fontWeight: '800',
    color: Colors.text,
  },
  subtitle: {
    color: Colors.dim,
  },
  primary: {
    backgroundColor: Colors.primary,
    paddingVertical: 12,
    paddingHorizontal: 24,
    borderRadius: 999,
  },
  primaryText: {
    color: '#fff',
    fontWeight: '700',
  },
  helper: {
    color: Colors.dim,
  },
  loading: {
    padding: 40,
    alignItems: 'center',
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'flex-start',
  },
  tile: {
    borderRadius: 16,
    backgroundColor: '#f3f4f6',
    borderWidth: 1,
    borderColor: '#d1d5db',
  },
  tileSelected: {
    borderColor: Colors.primary,
    borderWidth: 2,
  },
  tileActions: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 6,
    width: '90%',
    alignSelf: 'center',
    paddingHorizontal: 4,
  },
  selectPill: {
    paddingVertical: 6,
    paddingHorizontal: 10,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  selectPillActive: {
    borderColor: Colors.primary,
    backgroundColor: Colors.primary + '22',
  },
  selectPillText: {
    color: Colors.text,
    fontWeight: '600',
  },
  selectPillTextActive: {
    color: Colors.primary,
  },
  viewLink: {
    color: Colors.primary,
    fontWeight: '700',
  },
  deleteBtnInline: {
    paddingVertical: 6,
    paddingHorizontal: 12,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: Colors.error ?? '#b00020',
  },
  deleteBtnInlineText: {
    color: Colors.error ?? '#b00020',
    fontWeight: '700',
  },
  loadMore: {
    alignSelf: 'center',
    paddingVertical: 12,
    paddingHorizontal: 32,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: Colors.primary,
    backgroundColor: '#fff',
  },
  loadMoreText: {
    color: Colors.primary,
    fontWeight: '700',
  },
  emptyState: {
    padding: 32,
    backgroundColor: '#fff',
    borderRadius: 24,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: '#e5e7eb',
    alignItems: 'center',
    marginTop: 16,
    gap: 12,
  },
  emptyTitle: {
    fontSize: 20,
    fontWeight: '800',
    color: Colors.text,
  },
  emptySubtitle: {
    color: Colors.dim,
    textAlign: 'center',
  },
  cta: {
    backgroundColor: Colors.primary,
    paddingVertical: 12,
    paddingHorizontal: 24,
    borderRadius: 999,
  },
  ctaText: {
    color: '#fff',
    fontWeight: '700',
  },
  actionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginBottom: 12,
  },
  selectionText: {
    color: Colors.dim,
    fontWeight: '600',
  },
  deleteBtn: {
    paddingVertical: 8,
    paddingHorizontal: 16,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: Colors.error ?? '#b00020',
  },
  deleteBtnText: {
    color: Colors.error ?? '#b00020',
    fontWeight: '700',
  },
  viewerOverlay: {
    flex: 1,
    backgroundColor: 'rgba(245,245,241,0.92)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 16,
  },
  viewerCard: {
    width: '100%',
    maxWidth: 1000,
    backgroundColor: '#f7f7f2',
    borderRadius: 16,
    padding: 12,
    position: 'relative',
  },
  viewerClose: {
    position: 'absolute',
    top: 8,
    right: 8,
    zIndex: 2,
    padding: 8,
  },
  viewerCloseText: {
    color: Colors.text,
    fontSize: 24,
    fontWeight: '800',
  },
  viewerImage: {
    width: '100%',
    height: 600,
    borderRadius: 12,
    backgroundColor: '#f7f7f2',
  },
});
