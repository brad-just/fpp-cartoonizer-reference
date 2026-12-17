// apps/mobile/app/(tabs)/pets/index.tsx
import * as React from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  RefreshControl,
  ActivityIndicator,
  Modal,
  Pressable,
  Alert,
  FlatList,
  TouchableWithoutFeedback,
} from 'react-native';
import { useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useQuery, useInfiniteQuery } from '@tanstack/react-query';
import { File, Paths } from 'expo-file-system';
import * as LegacyFileSystem from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';
import { Image as ExpoImage } from 'expo-image';


import { ScreenHeader } from '@/ui/ScreenHeader';
import { ScreenFooter, useFooterHeight } from '@/ui/ScreenFooter';
import { Colors } from '@/ui/colors';
import * as petsApi from '@/lib/petsApi';
import { getGallery, API_BASE } from '@/lib/api.extra';
import { RemoteImage } from '@/ui/RemoteImage';
import { buildAuthHeaders } from '@/lib/session';
import { resolveApiBase } from '@/lib/api.base';

const FILTERS_BASE = ['All', 'Dog', 'Cat', 'Bird'] as const;
const FAB_SIZE = 48;      // matches styles.fab
const FAB_MARGIN = 16;    // matches styles.fab right/bottom margin
const THUMB_PICK_SIZE = 96; // px — adjust if you want bigger/smaller squares
const API_BASE_URL = resolveApiBase().replace(/\/+$/, '');
const needsAuthForUri = (uri?: string | null) => {
  if (!uri) return false;
  if (API_BASE_URL && uri.startsWith(API_BASE_URL)) return true;
  return uri.includes('/api/images');
};

type Pet = Awaited<ReturnType<typeof petsApi.listPets>>['items'][number];
type FilterKey = typeof FILTERS_BASE[number] | 'Other';

export default function PetsScreen() {
  const router = useRouter();
  const footerH = useFooterHeight();
  const insets = useSafeAreaInsets();
  const bottomPad = Math.max(
    120,                    // fallback padding
    footerH + insets.bottom + FAB_SIZE + FAB_MARGIN + 24 // a little extra
  );

  const petsQuery = useInfiniteQuery({
    queryKey: ['pets', 'list'],
    queryFn: async ({ pageParam }) => petsApi.listPets({ cursor: pageParam ?? null, limit: 10 }),
    getNextPageParam: (lastPage) => lastPage.nextCursor || undefined,
    staleTime: 15_000,
    initialPageParam: null as string | null,
  });

  const pets = React.useMemo(
    () => (petsQuery.data?.pages ?? []).flatMap((page) => page.items),
    [petsQuery.data]
  );
  // if(__DEV__) console.log("[list] pets:", q);
  const [filter, setFilter] = React.useState<FilterKey>('All');

  // Build filter set; add "Other" if we detect species outside Dog/Cat/Bird
  const hasOther = pets.some((p) => !['dog', 'cat', 'bird'].includes((p.species ?? '').toLowerCase()));
  const filters = React.useMemo<FilterKey[]>(
    () => (hasOther ? [...FILTERS_BASE, 'Other'] : [...FILTERS_BASE]),
    [hasOther]
  );

  const filteredPets = React.useMemo(() => {
    if (filter === 'All') return pets;
    if (filter === 'Other') {
      return pets.filter((p) => !['dog', 'cat', 'bird'].includes((p.species ?? '').toLowerCase()));
    }
    return pets.filter((p) => (p.species ?? '').toLowerCase() === filter.toLowerCase());
  }, [pets, filter]);

  const prefetchTopPets = React.useCallback((list: Pet[]) => {
    const urls = list
      .slice(0, 6)
      .map((pet) => pet.thumbnailImageUrl || pet.assetUrl)
      .filter((uri): uri is string => Boolean(uri) && !needsAuthForUri(uri));
    if (!urls.length) return;
    urls.forEach((uri) => {
      ExpoImage.prefetch(uri).catch(() => {});
    });
  }, []);

  React.useEffect(() => {
    prefetchTopPets(filteredPets);
  }, [filteredPets, prefetchTopPets]);

  const petsPageCountRef = React.useRef(0);
  React.useEffect(() => {
    const pages = petsQuery.data?.pages ?? [];
    if (pages.length > petsPageCountRef.current && pages.length > 0) {
      const lastPage = pages[pages.length - 1];
      const items = Array.isArray((lastPage as any)?.items)
        ? (lastPage as { items: Pet[] }).items
        : [];
      if (items.length) prefetchTopPets(items);
    }
    petsPageCountRef.current = pages.length;
  }, [petsQuery.data, prefetchTopPets]);

  const initialLoading = petsQuery.isPending || (petsQuery.isFetching && pets.length === 0);

  // Compose data with the "Add New Pet" tile at the beginning
  const dataWithAdd: Array<(Pet & { _type?: undefined })> = React.useMemo(
    () => [...filteredPets],
    [filteredPets]
  );

  // ---- delete menu state ----
  const [menuPet, setMenuPet] = React.useState<Pet | null>(null);
  const [deleting, setDeleting] = React.useState(false);

  async function confirmAndDelete() {
    if (!menuPet) return;
    try {
      setDeleting(true);
      await petsApi.deletePet(menuPet.id);
      setMenuPet(null);
      await petsQuery.refetch();
    } catch (err: any) {
      Alert.alert('Delete failed', String(err?.message || err)); // TODO: decide if we want to log these errors to the user with alerts 
    } finally {
      setDeleting(false);
    }
  }

  function handleDeletePress() {
    if (!menuPet || deleting) return;
    Alert.alert(
      'Delete Pet',
      `Are you sure you want to delete ${menuPet.name}? This cannot be undone.`,
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Delete', style: 'destructive', onPress: confirmAndDelete },
      ],
    );
  }

  async function handleSharePress() {
    const thumb = menuPet?.thumbnailImageUrl || menuPet?.assetUrl;
    if (!menuPet || !thumb) {
      Alert.alert('Nothing to share', 'This pet doesn’t have a thumbnail image yet.');
      return;
    }

    try {
      const url = String(thumb);
      const looksPng = url.toLowerCase().includes('.png');
      const ext = looksPng ? '.png' : '.jpg';
      const safeName = (menuPet.name || 'pet').replace(/[^\w\-]+/g, '_');

      // Create a specific file path in cache and download using the new API
      const outfile = new File(Paths.cache, `${safeName}_${Date.now()}${ext}`);
      const headers = await buildAuthHeaders();
      const downloaded = await LegacyFileSystem.downloadAsync(url, outfile.uri, { headers }); // returns local uri
      // downloaded.uri is a real local file path ready for sharing
      // (You could also pass 'outfile.uri' — both point to the same file.) :contentReference[oaicite:1]{index=1}

      if (!(await Sharing.isAvailableAsync())) {
        Alert.alert('Sharing unavailable', 'Sharing is not available on this device.');
        return;
      }

      await Sharing.shareAsync(downloaded.uri, {
        mimeType: ext === '.png' ? 'image/png' : 'image/jpeg',
        dialogTitle: `Share ${menuPet.name}`,
      });
    } catch (err: any) {
      Alert.alert('Share failed', String(err?.message || err));
    } finally {
      setMenuPet(null);
    }
  }

  const qc = useQueryClient();

  // Opens when choosing thumbnail for a specific pet
  const [thumbPet, setThumbPet] = React.useState<{ id: string; name?: string } | null>(null);
  const thumbOpen = !!thumbPet;

  type ThumbAsset = {
    id: string;
    viewUrl?: string;
    assetUrl?: string;
    blobName?: string;
    container?: string;
  };

  // Simple loader for gallery assets by pet (uses your gallery-get endpoint under the hood)
  const { data: thumbAssets = [], isLoading: thumbLoading, isError: thumbErr } = useQuery<ThumbAsset[]>({
    queryKey: ['gallery', 'picker', thumbPet?.id],
    enabled: !!thumbPet?.id,
    queryFn: async () => {
      if (!thumbPet?.id) return [];
      // Call the shared API helper; it already handles anon/guest ID in req()
      const res = await getGallery({ petId: thumbPet.id, limit: 40 });
      const items = Array.isArray(res) ? res : (res?.items ?? []);
      // Normalize minimally for the FlatList (id assetUrl)
      return items.map((x: any, i: number) => {
        const rawView = typeof x.viewUrl === 'string' ? x.viewUrl : undefined;
        const rawAsset = typeof x.assetUrl === 'string' ? x.assetUrl : undefined;
        const blobName = typeof x.blobName === 'string' ? x.blobName : undefined;

        let container: string | undefined;
        try {
          if (rawView) {
            const parsed = new URL(rawView);
            container = parsed.searchParams.get('container') ?? parsed.searchParams.get('c') ?? undefined;
          } else if (rawAsset) {
            const parsed = new URL(rawAsset);
            const segs = parsed.pathname.split('/').filter(Boolean);
            if (segs.length >= 2) container = segs[0];
          }
        } catch {
          // ignore parse errors; default container will be used later
        }

        return {
          id: x.id ?? x.blobName ?? x.viewUrl ?? String(i),
          viewUrl: rawView ?? rawAsset,
          assetUrl: rawAsset,
          blobName,
          container,
        } as ThumbAsset;
      });
    },
    staleTime: 30_000,
  });

  function buildImagesUrl(blobName?: string, container?: string) {
    if (!blobName) return undefined;
    const base = API_BASE.replace(/\/+$/, '');
    const params = new URLSearchParams();
    params.set('blob', blobName);
    if (container) params.set('container', container);
    return `${base}/images?${params.toString()}`;
  }

  function extractBlobInfo(url?: string | null): { blobName?: string; container?: string } {
    if (!url) return {};
    try {
      const parsed = new URL(url);
      const blobParam = parsed.searchParams.get('blob');
      const containerParam = parsed.searchParams.get('container') ?? parsed.searchParams.get('c') ?? undefined;
      if (blobParam) {
        return {
          blobName: decodeURIComponent(blobParam),
          container: containerParam ? decodeURIComponent(containerParam) : undefined,
        };
      }
      const segments = parsed.pathname.split('/').filter(Boolean);
      if (segments.length >= 2) {
        const [containerSeg, ...rest] = segments;
        return {
          container: decodeURIComponent(containerSeg),
          blobName: decodeURIComponent(rest.join('/')),
        };
      }
    } catch {
      const blobMatch = /[?&]blob=([^&]+)/.exec(url);
      const containerMatch = /[?&](?:container|c)=([^&]+)/.exec(url);
      if (blobMatch) {
        return {
          blobName: decodeURIComponent(blobMatch[1]),
          container: containerMatch ? decodeURIComponent(containerMatch[1]) : undefined,
        };
      }
    }
    return {};
  }

  async function confirmSetThumb(asset?: ThumbAsset) {
    if (!thumbPet?.id || !asset) return;
    const blobFromAsset = asset.blobName;
    const assetInfo = extractBlobInfo(asset.assetUrl);
    const viewInfo = extractBlobInfo(asset.viewUrl);
    const blobName = blobFromAsset ?? assetInfo.blobName ?? viewInfo.blobName;
    const container = asset.container ?? assetInfo.container ?? viewInfo.container;
    const refreshedUrl = buildImagesUrl(blobName, container);
    const candidateUrl = refreshedUrl ?? asset.assetUrl ?? asset.viewUrl;
    const finalUrl = typeof candidateUrl === 'string' ? candidateUrl.trim() : '';
    if (!finalUrl) {
      Alert.alert('Image unavailable', 'We could not find a valid image URL for this selection.');
      return;
    }
    Alert.alert(
      'Set as Thumbnail',
      'Use this image as the thumbnail for this pet?',
      [
        { text: 'Cancel', style: 'cancel' },
          {
            text: 'Confirm',
            style: 'destructive',
            onPress: async () => {
              try {
              await petsApi.upsertPet({ id: thumbPet.id, thumbnailImageUrl: finalUrl });
              await qc.invalidateQueries({ queryKey: ['pets'] }); // refresh My Pets
              setThumbPet(null); // close modal
            } catch (e: any) {
              Alert.alert('Update failed', String(e?.message || e));
            }
          },
        },
      ],
    );
  }

  return (
    <View style={styles.container}>
      {/* Root page → no back arrow */}
      <ScreenHeader title="My Pets" 
        right={
          <TouchableOpacity
            onPress={() => router.push('/(tabs)/profile')}
            style={{ padding: 8, borderRadius: 20 }}
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
            accessibilityLabel="Open Profile"
          >
            <Ionicons name="person-circle-outline" size={35} color="#fff" />
          </TouchableOpacity>
        }
      />

      {initialLoading ? (
        <View style={styles.loadingWrap}>
          <ActivityIndicator color={Colors.primary} />
          <Text style={styles.loadingText}>Loading your pets…</Text>
        </View>
      ) : petsQuery.isError ? (
        <View style={styles.loadingWrap}>
          <Text style={styles.loadingText}>We're having some trouble loading your pets right now. Try again later.</Text>
          <TouchableOpacity style={styles.btnRetry} onPress={() => petsQuery.refetch()}>
            <Text style={styles.btnRetryText}>Try again</Text>
          </TouchableOpacity>
        </View>
      ) : pets.length === 0 ? (
        <>
          <Empty onAdd={() => router.push('/(tabs)/pets/new')} />
        </>
      ) : (
        <>
          {/* (optional) filter chips could sit here later */}

          {/* Grid */}
          <FlatList
            data={dataWithAdd}
            keyExtractor={(item, index) =>
              (item as any)._type === 'add' ? 'add' : (item as Pet).id ?? `k${index}`
            }
            numColumns={2}
            columnWrapperStyle={styles.column}
            contentContainerStyle={[styles.gridContent, { paddingBottom: bottomPad }]}
            scrollIndicatorInsets={{ bottom: bottomPad }}
            refreshControl={
              <RefreshControl
                refreshing={petsQuery.isFetching && !petsQuery.isFetchingNextPage}
                onRefresh={() => petsQuery.refetch()}
              />
            }
            onEndReached={() => {
              if (petsQuery.hasNextPage && !petsQuery.isFetchingNextPage) {
                petsQuery.fetchNextPage();
              }
            }}
          onEndReachedThreshold={0.5}
            ListFooterComponent={petsQuery.hasNextPage ? (
              petsQuery.isFetchingNextPage ? (
                <View style={{ paddingVertical: 16 }}>
                  <ActivityIndicator color={Colors.primary} />
                </View>
              ) : (
                <TouchableOpacity style={styles.loadMoreBtn} onPress={() => petsQuery.fetchNextPage()}>
                  <Text style={styles.loadMoreText}>Load more pets</Text>
                </TouchableOpacity>
              )
            ) : null}
            renderItem={({ item, index }) =>
               (
                <PetCard
                  pet={item as Pet}
                  priority={index < 4 ? 'high' : 'normal'}
                  onPress={() =>
                    router.push({
                      pathname: '/(tabs)/gallery',
                      params: { petId: (item as Pet).id },
                    })
                  }
                  onMore={() => setMenuPet(item as Pet)}
                />
              )
            }
          />
        </>
      )}

      <TouchableOpacity
        style={[styles.fab, { bottom: 12 + footerH }]}
        activeOpacity={0.9}
        onPress={() => router.push('/(tabs)/pets/new')}
      >
        <Ionicons name="add" size={30} color="#fff" />
      </TouchableOpacity>

      {/* bottom-sheet style modal (matches New page) */}
      <Modal transparent visible={!!menuPet} animationType="fade" onRequestClose={() => setMenuPet(null)}>
        <TouchableOpacity
          style={styles.modalBackdrop}
          activeOpacity={1}
          onPress={() => !deleting && setMenuPet(null)}
        >
          <View style={[styles.sheet, { paddingBottom: Math.max(16, insets.bottom) }]}>
            {/* NEW: Attach new image to this pet */}
            <Pressable
              style={[styles.menuAction, styles.menuCancel]}
              disabled={deleting}
              onPress={() => {
                const id = menuPet?.id;
                setMenuPet(null);
                if (id) {
                  router.push({
                    pathname: '/(tabs)/pets/new',
                    params: { petId: id },   // pass the existing petId to lock selection
                  });
                }
              }}
            >
              <Ionicons name="add-circle-outline" size={18} color="#111827" />
              <Text style={styles.menuCancelText}>Add Photo</Text>
            </Pressable>

            {/* Change Thumbnail */}
            <Pressable
              style={[styles.menuAction, styles.menuCancel]}
              disabled={deleting}
              onPress={() => {
                if (menuPet?.id) setThumbPet({ id: menuPet.id, name: menuPet.name });
                setMenuPet(null);
              }}
            >
              <Ionicons name="image-outline" size={18} color="#111827" />
              <Text style={styles.menuCancelText}>Change Thumbnail</Text>
            </Pressable>

            {/* Share thumbnail */}
            <Pressable
              style={[styles.menuAction, styles.menuCancel]}
              disabled={deleting}
              onPress={handleSharePress}
            >
              <Ionicons name="share-outline" size={18} color="#111827" />
              <Text style={styles.menuCancelText}>Share</Text>
            </Pressable>

            {/* Go to Store */}
            <Pressable
              style={[styles.menuAction, styles.menuCancel]}
              disabled={deleting}
              onPress={() => {
                const id = menuPet?.id;
                const name = menuPet?.name ?? '';
                const assetUrl = menuPet?.assetUrl ?? '';
                setMenuPet(null);
                const params: Record<string, string> = { name: name ?? '' };
                if (assetUrl) params.assetUrl = String(assetUrl);
                if (menuPet?.id) params.petId = String(menuPet.id);
                if ((menuPet as any)?.petId) params.petId = String((menuPet as any).petId);
                router.push({
                  pathname: '/(tabs)/store',
                  params,
                });
              }}
            >
              <Ionicons name="cart-outline" size={18} color="#111827" />
              <Text style={styles.menuCancelText}>Store</Text>
            </Pressable>

            {/* Existing: Delete Pet */}
            <Pressable
              style={[styles.menuAction, styles.menuDanger]}
              disabled={deleting}
              onPress={handleDeletePress}
            >
              <Ionicons name="trash-outline" size={18} color="#fff" />
              <Text style={styles.menuDangerText}>{deleting ? 'Deleting…' : 'Delete Pet'}</Text>
            </Pressable>

            {/* Existing: Cancel */}
            <Pressable
              style={[styles.menuAction, styles.menuCancel]}
              disabled={deleting}
              onPress={() => setMenuPet(null)}
            >
              <Text style={styles.menuCancelText}>Cancel</Text>
            </Pressable>
          </View>
        </TouchableOpacity>
      </Modal>

      <Modal transparent visible={thumbOpen} animationType="fade" onRequestClose={() => setThumbPet(null)}>
      <TouchableOpacity
        style={styles.thumbBackdrop}
        activeOpacity={1}
        onPress={() => setThumbPet(null)}
      >
        <TouchableWithoutFeedback>
          <View style={styles.thumbPanel}>
            <Text style={styles.sheetTitle}>
              {thumbPet?.name ? `Choose Thumbnail • ${thumbPet.name}` : 'Choose Thumbnail'}
            </Text>

            {thumbLoading ? (
              <View style={styles.thumbLoading}>
                <ActivityIndicator />
                <Text style={styles.thumbHelp}>Loading images…</Text>
              </View>
            ) : thumbErr ? (
              <Text style={styles.thumbHelp}>Couldn’t load images.</Text>
            ) : thumbAssets.length === 0 ? (
              <Text style={styles.thumbHelp}>No images available yet.</Text>
            ) : (
              <FlatList
                data={thumbAssets}
                keyExtractor={(it, i) => it.id ?? String(i)}
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={{ paddingVertical: 4, paddingHorizontal: 4 }}
                ItemSeparatorComponent={() => <View style={{ width: 8 }} />}
                renderItem={({ item }) => (
                  <TouchableOpacity
                    style={styles.thumbCell}
                    activeOpacity={0.85}
                    onPress={() => confirmSetThumb(item)}
                  >
                    <RemoteImage
                      source={{ uri: item.viewUrl ?? item.assetUrl }}
                      style={styles.thumbImg}
                      contentFit="cover"
                    />
                  </TouchableOpacity>
                )}
              />
            )}

            <TouchableOpacity style={[styles.sheetBtn, { marginTop: 12 }]} onPress={() => setThumbPet(null)}>
              <Text style={styles.sheetBtnText}>Close</Text>
            </TouchableOpacity>
            </View>
          </TouchableWithoutFeedback>
        </TouchableOpacity>
      </Modal>

      <ScreenFooter />
    </View>
  );
}

/* -------------------------- Subcomponents -------------------------- */

function Empty({ onAdd }: { onAdd: () => void }) {
  return (
    <View style={styles.emptyCard}>
      <View style={styles.emptyIconCircle}>
        <Text style={{ fontSize: 28, color: '#555' }}>🐾</Text>
      </View>
      <Text style={styles.emptyTitle}>You haven’t added any pets yet!</Text>
      <TouchableOpacity style={styles.primary} onPress={onAdd}>
        <Text style={styles.primaryText}>Add Your First Pet</Text>
      </TouchableOpacity>
    </View>
  );
}

function PetCard({
  pet,
  onPress,
  onMore,
  priority = 'normal',
}: {
  pet: Pet;
  onPress: () => void;
  onMore: () => void;
  priority?: 'low' | 'normal' | 'high';
}) {
  const thumb = pet.assetUrl || '';
  return (
    <TouchableOpacity style={styles.card} onPress={onPress} activeOpacity={0.9}>
      <View style={styles.thumbWrap}>
        {thumb ? (
          <RemoteImage
            source={{ uri: thumb }}
            style={styles.thumb}
            contentFit="cover"
            priority={priority}
          />
        ) : (
          <View style={[styles.thumb, styles.thumbPlaceholder]}>
            <Ionicons name="paw-outline" size={28} color="#9AA4B2" />
          </View>
        )}
      </View>

      <View style={styles.cardFooter}>
        <Text style={styles.petName} numberOfLines={1}>
          {pet.name}
        </Text>
        <TouchableOpacity onPress={onMore} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
          <Ionicons name="ellipsis-vertical" size={16} color="#9AA4B2" />
        </TouchableOpacity>
      </View>
      <Text style={styles.petSpecies} numberOfLines={1}>
        {pet.species || 'Other'}
      </Text>
    </TouchableOpacity>
  );
}

/* --------------------------------- Styles -------------------------------- */

const CARD_GAP = 12;
const TILE_ORANGE = (Colors as any).accent ?? '#FF8C42';

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: Colors.bg },

  // Loading
  loadingWrap: { alignItems: 'center', justifyContent: 'center', paddingTop: 48, gap: 12 },
  loadingText: { color: '#6B7280', fontSize: 14, textAlign: 'center' },
  btnRetry: {
    paddingHorizontal: 18,
    paddingVertical: 10,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: Colors.primary,
  },
  btnRetryText: { color: Colors.primary, fontWeight: '600' },

  // Empty state
  emptyCard: {
    backgroundColor: '#EEF5FF',
    borderRadius: 18,
    paddingVertical: 28,
    paddingHorizontal: 16,
    alignItems: 'center',
    gap: 16,
    margin: 16,
  },
  emptyIconCircle: {
    width: 90,
    height: 90,
    borderRadius: 45,
    backgroundColor: '#fff',
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000',
    shadowOpacity: 0.06,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 2 },
  },
  emptyTitle: {
    fontSize: 20,
    lineHeight: 26,
    fontWeight: '700',
    color: '#111827',
    textAlign: 'center',
    paddingHorizontal: 12,
  },
  primary: {
    backgroundColor: Colors.primary,
    paddingVertical: 14,
    paddingHorizontal: 20,
    borderRadius: 12,
    alignItems: 'center',
    minWidth: 220,
  },
  primaryText: { color: '#fff', fontWeight: '700', fontSize: 16 },
  loadMoreBtn: {
    marginVertical: 12,
    alignSelf: 'center',
    paddingHorizontal: 18,
    paddingVertical: 10,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: Colors.primary,
    backgroundColor: '#fff',
  },
  loadMoreText: {
    color: Colors.primary,
    fontWeight: '600',
  },

  // Grid
  column: { gap: CARD_GAP, paddingHorizontal: 12 },
  gridContent: { paddingTop: 12, paddingBottom: 96, rowGap: CARD_GAP },

  // Cards
  card: {
    flex: 1,
    backgroundColor: '#fff',
    borderRadius: 16,
    padding: 10,
    gap: 8,
    shadowColor: '#000',
    shadowOpacity: 0.06,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 2 },
    elevation: 2,
    minHeight: 200,
  },
  addCard: {
    backgroundColor: TILE_ORANGE,
    alignItems: 'center',
    justifyContent: 'center',
  },
  addText: { color: '#fff', fontWeight: '700', fontSize: 16 },

  thumbWrap: { width: '100%', aspectRatio: 1, borderRadius: 12, overflow: 'hidden' },
  thumb: { width: '100%', height: '100%' },
  thumbPlaceholder: {
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#F1F5F9',
  },

  cardFooter: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  petName: { fontSize: 16, fontWeight: '700', color: '#111827', maxWidth: '77%' },
  petSpecies: { fontSize: 12, color: '#6B7280' },

  // FAB
  fab: {
    position: 'absolute',
    right: 16,
    backgroundColor: Colors.primary,
    borderRadius: 24,
    width: 48,
    height: 48,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000',
    shadowOpacity: 0.2,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 2 },
    elevation: 4,
  },

  // Menu
  modalBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.25)', justifyContent: 'flex-end' },
  sheet: {
    backgroundColor: '#fff',
    padding: 12,
    borderTopLeftRadius: 16,
    borderTopRightRadius: 16,
    gap: 8,
  },
  menuSheet: {
    position: 'absolute',
    left: 12,
    right: 12,
    bottom: 0,
    backgroundColor: '#fff',
    borderTopLeftRadius: 16,
    borderTopRightRadius: 16,
    padding: 12,
    gap: 8,
  },
  menuAction: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderRadius: 12,
    paddingVertical: 14,
    paddingHorizontal: 14,
    justifyContent: 'center',
  },
  menuDanger: { backgroundColor: '#EF4444' },
  menuDangerText: { color: '#fff', fontWeight: '700', fontSize: 16 },
  menuCancel: { backgroundColor: '#F3F4F6' },
  menuCancelText: { color: '#111827', fontWeight: '700', fontSize: 16, textAlign: 'center' },

  thumbBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.3)',
    justifyContent: 'flex-end',
  },
  thumbPanel: {
    backgroundColor: '#fff',
    padding: 16,
    borderTopLeftRadius: 16,
    borderTopRightRadius: 16,
    maxHeight: '85%',
    gap: 8,
  },
  thumbLoading: { alignItems: 'center', paddingVertical: 24, gap: 8 },
  thumbHelp: { color: '#6B7280' },
  thumbCell: {
    width: THUMB_PICK_SIZE,
    height: THUMB_PICK_SIZE,
    borderRadius: 10,
    overflow: 'hidden',
    backgroundColor: '#F3F4F6',
  },
  thumbImg: { width: '100%', height: '100%' },
  sheetTitle: { fontWeight: '800', fontSize: 16, marginBottom: 8, color: Colors.text },
  sheetBtn: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 12 },
  sheetBtnText: { fontSize: 16, color: Colors.text },

});
