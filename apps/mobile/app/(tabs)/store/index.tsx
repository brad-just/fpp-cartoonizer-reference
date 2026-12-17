import * as React from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ActivityIndicator,
  FlatList,
  Modal,
  ScrollView,
  useWindowDimensions,
} from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';

import { useCart } from '@/stores/cart';
import * as shop from '@/lib/shopApi';
import { ScreenHeader } from '@/ui/ScreenHeader';
import { ScreenFooter, useFooterHeight } from '@/ui/ScreenFooter';
import { RemoteImage } from '@/ui/RemoteImage';
import { DescriptionBlocks } from '@/ui/DescriptionBlocks';

const NUM_COLUMNS = 3;
const LIST_GAP = 8;

const getParam = (value: string | string[] | undefined): string =>
  Array.isArray(value) ? value[0] ?? '' : typeof value === 'string' ? value : '';

type StoreScope = 'asset' | 'pet' | 'global';

type TileItem = {
  id: string;
  asset: shop.StoreAsset;
  product: shop.ProductDef;
  variant: shop.Variant | null;
  preview?: shop.StoreMockupVariant;
};

export default function StoreScreen() {
  const router = useRouter();
  const { add } = useCart();
  const { width } = useWindowDimensions();
  const footerHeight = useFooterHeight();

  const params = useLocalSearchParams<{ assetId?: string; petId?: string }>();
  const assetIdParam = getParam(params.assetId);
  const petIdParam = getParam(params.petId);
  const scope: StoreScope = assetIdParam ? 'asset' : petIdParam ? 'pet' : 'global';
  const scopeKey = scope === 'asset' ? `asset:${assetIdParam}` : scope === 'pet' ? `pet:${petIdParam}` : 'global';

  const tileSize = React.useMemo(() => {
    const padding = 16;
    const gap = LIST_GAP;
    const workable = width - padding * 2 - gap * (NUM_COLUMNS - 1);
    return Math.floor(workable / NUM_COLUMNS);
  }, [width]);

  const [catalog, setCatalog] = React.useState<shop.ProductDef[]>([]);
  const [loadingCatalog, setLoadingCatalog] = React.useState(true);
  const [catalogError, setCatalogError] = React.useState<string | null>(null);

  const [storeAssets, setStoreAssets] = React.useState<shop.StoreAsset[]>([]);
  const [storeCursor, setStoreCursor] = React.useState<string | null>(null);
  const [loadingStore, setLoadingStore] = React.useState(true);
  const [loadingMore, setLoadingMore] = React.useState(false);
  const [storeError, setStoreError] = React.useState<string | null>(null);
  const [refreshing, setRefreshing] = React.useState(false);

  const [policyVisible, setPolicyVisible] = React.useState(false);
  const [variantSelections, setVariantSelections] = React.useState<Record<string, string>>({});
  const [detailAssetId, setDetailAssetId] = React.useState<string | null>(null);
  const [detailProductId, setDetailProductId] = React.useState<string | null>(null);
  const [detailVariantId, setDetailVariantId] = React.useState<string | null>(null);
  const requestedAssetsRef = React.useRef<Set<string>>(new Set());

  React.useEffect(() => {
    let active = true;
    (async () => {
      try {
        const data = await shop.fetchCatalog();
        if (!active) return;
        setCatalog(data);
      } catch (err: any) {
        if (!active) return;
        setCatalogError(err?.message || 'Unable to load catalog');
      } finally {
        if (active) setLoadingCatalog(false);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  const fetchScopeData = React.useCallback(
    async (cursor?: string | null) => {
      if (scope === 'asset' && assetIdParam) {
        return shop.fetchStoreAssetMockups(assetIdParam);
      }
      if (scope === 'pet' && petIdParam) {
        return shop.fetchStorePetMockups(petIdParam, { cursor: cursor ?? undefined, limit: 45 });
      }
      return shop.fetchStoreGlobalMockups({ cursor: cursor ?? undefined, limit: 45 });
    },
    [scope, assetIdParam, petIdParam]
  );

  const updateAssets = React.useCallback((assets: shop.StoreAsset[], options?: { merge?: boolean }) => {
    setStoreAssets((prev) => {
      const nextList = assets ?? [];
      if (!options?.merge || !prev.length) {
        return nextList;
      }
      const prevIds = new Set(prev.map((asset) => asset.assetId));
      const updatedMap = new Map(nextList.map((asset) => [asset.assetId, asset]));
      const merged = prev.map((asset) => updatedMap.get(asset.assetId) ?? asset);
      const extras = nextList.filter((asset) => !prevIds.has(asset.assetId));
      return extras.length ? [...extras, ...merged] : merged;
    });
  }, []);

  React.useEffect(() => {
    let active = true;
    setLoadingStore(true);
    setStoreError(null);
    setStoreAssets([]);
    setStoreCursor(null);
    requestedAssetsRef.current.clear();
    (async () => {
      try {
        const res = await fetchScopeData(null);
        if (!active) return;
        updateAssets(res.assets || [], { merge: false });
        setStoreCursor(res.nextCursor ?? null);
      } catch (err: any) {
        if (!active) return;
        setStoreError(err?.message || 'Unable to load store items');
      } finally {
        if (active) setLoadingStore(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [scopeKey, fetchScopeData, updateAssets]);

  const handleLoadMore = React.useCallback(async () => {
    if (!storeCursor || loadingMore || scope === 'asset') return;
    setLoadingMore(true);
    setStoreError(null);
    try {
      const res = await fetchScopeData(storeCursor);
      setStoreAssets((prev) => [...prev, ...(res.assets || [])]);
      setStoreCursor(res.nextCursor ?? null);
    } catch (err: any) {
      setStoreError(err?.message || 'Unable to load more items');
    } finally {
      setLoadingMore(false);
    }
  }, [storeCursor, loadingMore, scope, fetchScopeData]);

  React.useEffect(() => {
    setVariantSelections((prev) => {
      const next = { ...prev };
      let changed = false;
      for (const asset of storeAssets) {
        for (const product of catalog) {
          const key = `${asset.assetId}::${product.id}`;
          if (!next[key] && product.variants?.length) {
            next[key] = product.variants[0].id;
            changed = true;
          }
        }
      }
      return changed ? next : prev;
    });
  }, [storeAssets, catalog]);

  const assetNeedsMockups = React.useCallback(
    (asset: shop.StoreAsset) => {
      if (!catalog.length) return false;
      const entries = asset.mockups || [];
      for (const product of catalog) {
        for (const variant of product.variants || []) {
          const entry = entries.find((mockup) => mockup.productId === product.id && mockup.variantId === variant.id);
          if (!entry) return true;
          if (entry.status === 'failed') return true;
          if (entry.status === 'complete') {
            const hasImage = (entry.imageUrls?.length ?? 0) > 0 || (entry.imageBlobNames?.length ?? 0) > 0;
            if (!hasImage) return true;
            continue;
          }
        }
      }
      return false;
    },
    [catalog]
  );

  React.useEffect(() => {
    if (!catalog.length || !storeAssets.length || loadingStore) return;
    const toQueue: string[] = [];
    for (const asset of storeAssets) {
      if (requestedAssetsRef.current.has(asset.assetId)) continue;
      if (assetNeedsMockups(asset)) {
        requestedAssetsRef.current.add(asset.assetId);
        toQueue.push(asset.assetId);
      }
    }
    if (!toQueue.length) return;
    shop.requestStoreMockups(toQueue).catch(() => {
      toQueue.forEach((id) => requestedAssetsRef.current.delete(id));
    });
  }, [catalog, storeAssets, loadingStore, assetNeedsMockups]);

  const hasPendingMockups = React.useMemo(
    () => storeAssets.some((asset) => assetNeedsMockups(asset)),
    [storeAssets, assetNeedsMockups]
  );

  React.useEffect(() => {
    if (!hasPendingMockups || loadingStore) return;
    let cancelled = false;
    const timer = setInterval(async () => {
      if (cancelled) return;
      try {
        const res = await fetchScopeData(null);
        if (cancelled) return;
        updateAssets(res.assets || [], { merge: true });
      } catch {
        // ignore poll errors
      }
    }, 5000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [hasPendingMockups, loadingStore, fetchScopeData, updateAssets]);

  const handleRefresh = React.useCallback(async () => {
    setRefreshing(true);
    setStoreError(null);
    try {
      const res = await fetchScopeData(null);
      updateAssets(res.assets || [], { merge: false });
      setStoreCursor(res.nextCursor ?? null);
    } catch (err: any) {
      setStoreError(err?.message || 'Unable to refresh store items');
    } finally {
      setRefreshing(false);
    }
  }, [fetchScopeData, updateAssets]);

  const variantLookup = React.useMemo(() => {
    const map = new Map<string, shop.StoreMockupVariant>();
    for (const asset of storeAssets) {
      for (const mockup of asset.mockups || []) {
        const key = `${asset.assetId}|${mockup.productId}|${mockup.variantId}`;
        map.set(key, mockup);
      }
    }
    return map;
  }, [storeAssets]);

  const relevantAssets = React.useMemo(() => {
    if (scope === 'asset' && assetIdParam) {
      return storeAssets.filter((asset) => asset.assetId === assetIdParam);
    }
    return storeAssets;
  }, [scope, assetIdParam, storeAssets]);

  const tiles = React.useMemo<TileItem[]>(() => {
    const items: TileItem[] = [];
    for (const asset of relevantAssets) {
      for (const product of catalog) {
        const selectionKey = `${asset.assetId}::${product.id}`;
        const variantId = variantSelections[selectionKey] || product.variants?.[0]?.id;
        const variant = product.variants?.find((v) => v.id === variantId) ?? product.variants?.[0] ?? null;
        const previewKey = variant ? `${asset.assetId}|${product.id}|${variant.id}` : null;
        const preview = previewKey ? variantLookup.get(previewKey) : undefined;
        items.push({
          id: `${asset.assetId}-${product.id}-${variant?.id || 'na'}`,
          asset,
          product,
          variant,
          preview,
        });
      }
    }
    return items;
  }, [relevantAssets, catalog, variantSelections, variantLookup]);

  const handleVariantSelection = React.useCallback((assetId: string, productId: string, variantId: string) => {
    setVariantSelections((prev) => {
      const key = `${assetId}::${productId}`;
      if (prev[key] === variantId) return prev;
      return { ...prev, [key]: variantId };
    });
  }, []);

  const openDetail = React.useCallback(
    (assetId: string, productId: string) => {
      setDetailAssetId(assetId);
      setDetailProductId(productId);
      setDetailVariantId(null);
    },
    []
  );

  const closeDetail = React.useCallback(() => {
    setDetailAssetId(null);
    setDetailProductId(null);
    setDetailVariantId(null);
  }, []);

  const detailAsset = React.useMemo(
    () => storeAssets.find((asset) => asset.assetId === detailAssetId) ?? null,
    [storeAssets, detailAssetId]
  );

  const detailProduct = React.useMemo(
    () => catalog.find((product) => product.id === detailProductId) ?? null,
    [catalog, detailProductId]
  );

  const detailVariant = React.useMemo(() => {
    if (!detailAsset || !detailProduct) return null;
    const key = `${detailAsset.assetId}::${detailProduct.id}`;
    const selectedId = detailVariantId || variantSelections[key] || detailProduct.variants?.[0]?.id;
    return detailProduct.variants?.find((variant) => variant.id === selectedId) ?? null;
  }, [detailAsset, detailProduct, detailVariantId, variantSelections]);

  const detailMockup = React.useMemo(() => {
    if (!detailAsset || !detailProduct || !detailVariant) return null;
    return (
      variantLookup.get(`${detailAsset.assetId}|${detailProduct.id}|${detailVariant.id}`) || null
    );
  }, [detailAsset, detailProduct, detailVariant, variantLookup]);

  const handleDetailVariantChange = React.useCallback(
    (variantId: string) => {
      if (!detailAsset || !detailProduct) return;
      setDetailVariantId(variantId);
      handleVariantSelection(detailAsset.assetId, detailProduct.id, variantId);
    },
    [detailAsset, detailProduct, handleVariantSelection]
  );

  const detailImage = detailMockup?.imageUrls?.[0] || detailAsset?.viewUrl || detailAsset?.assetUrl;
  const detailPending = !detailMockup || detailMockup.status === 'rendering' || detailMockup.status === 'submitted';
  const detailFailed = detailMockup?.status === 'failed';
  const readyForCart = !!detailAsset && !!detailProduct && !!detailVariant && detailMockup?.status === 'complete';

  const handleAddToCart = React.useCallback(() => {
    if (!detailAsset || !detailProduct || !detailVariant) return;
    const mockup = detailMockup;
    if (!mockup || mockup.status !== 'complete') return;
    const previewImage = mockup.imageUrls?.[0] || detailAsset.viewUrl || detailAsset.assetUrl;
    add({
      productId: detailProduct.id,
      title: `${detailProduct.name} — ${detailVariant.label}`,
      price: Math.round(detailVariant.price * 100),
      variant: detailVariant.id,
      qty: 1,
      assetUrl: previewImage,
      metadata: {
        petName: detailAsset.petName,
        storeAssetId: detailAsset.assetId,
        storePetId: detailAsset.petId,
        storeScope: scope,
        storeMockupKey: mockup.key,
        mockupImageUrls: mockup.imageUrls,
        mockupImageBlobNames: mockup.imageBlobNames,
        mockupImageContainer: mockup.imageContainer,
        mockupStatus: mockup.status,
        sourceAssetUrl: detailAsset.viewUrl || detailAsset.assetUrl,
      },
    });
    router.push({ pathname: '/(tabs)/cart', params: { origin: 'store' } });
  }, [detailAsset, detailProduct, detailVariant, detailMockup, add, router, scope]);

  const showBackButton = scope !== 'global';
  const handleHeaderBack = React.useCallback(() => {
    router.back();
  }, [router]);

  const headerRight = React.useMemo(
    () => (
      <TouchableOpacity onPress={() => setPolicyVisible(true)} style={{ padding: 8 }}>
        <Ionicons name="information-circle-outline" size={22} color="#fff" />
      </TouchableOpacity>
    ),
    []
  );

  const headerComponent = React.useMemo(() => {
    const first = storeAssets[0];
    const scopeLabel =
      scope === 'asset'
        ? `Personalized merch for ${first?.petName || 'your pet'}`
        : scope === 'pet'
        ? `All merch for ${first?.petName || 'this pet'}`
        : 'All merch for your pets';
    return (
      <View style={styles.scopeBanner}>
        <Text style={styles.scopeTitle}>{scopeLabel}</Text>
        <Text style={styles.scopeSubtitle}>
          Browse available products. Tap a mockup to choose sizes and add to cart.
        </Text>
        {storeError ? <Text style={styles.scopeError}>{storeError}</Text> : null}
      </View>
    );
  }, [scope, storeAssets, storeError]);

  const renderItem = React.useCallback(
    ({ item }: { item: TileItem }) => (
      <StoreProductTile
        tile={item}
        tileSize={tileSize}
        onPress={() => openDetail(item.asset.assetId, item.product.id)}
      />
    ),
    [tileSize, openDetail]
  );

  if (loadingCatalog) {
    return (
      <View style={styles.screen}>
        <ScreenHeader
          title="Store"
          onBack={showBackButton ? handleHeaderBack : undefined}
          right={headerRight}
        />
        <View style={styles.loaderWrap}>
          <ActivityIndicator size="large" />
          <Text style={styles.loaderText}>{catalogError || 'Loading products…'}</Text>
        </View>
        <ScreenFooter />
      </View>
    );
  }

  return (
    <View style={styles.screen}>
      <ScreenHeader
        title="Store"
        onBack={showBackButton ? handleHeaderBack : undefined}
        right={headerRight}
      />
      <FlatList
        data={tiles}
        keyExtractor={(item) => item.id}
        renderItem={renderItem}
        numColumns={NUM_COLUMNS}
        columnWrapperStyle={tiles.length >= NUM_COLUMNS ? { gap: LIST_GAP } : undefined}
        ItemSeparatorComponent={() => <View style={{ height: LIST_GAP }} />}
        contentContainerStyle={{ padding: 16, paddingBottom: footerHeight + 16 }}
        ListHeaderComponent={headerComponent}
        ListEmptyComponent={
          <View style={styles.emptyState}>
            {loadingStore ? (
              <ActivityIndicator />
            ) : (
              <>
                <Ionicons name="cart-outline" size={46} color="#94A3B8" />
                <Text style={styles.emptyStateText}>
                  {storeError || 'No merch available yet. Create a cartoon to get started!'}
                </Text>
              </>
            )}
          </View>
        }
        onEndReachedThreshold={0.4}
        onEndReached={handleLoadMore}
        refreshing={refreshing}
        onRefresh={handleRefresh}
        ListFooterComponent={
          loadingMore ? (
            <View style={styles.loadMore}>
              <ActivityIndicator size="small" />
            </View>
          ) : null
        }
      />
      <ScreenFooter />

      <Modal transparent animationType="slide" visible={!!detailAsset && !!detailProduct} onRequestClose={closeDetail}>
        <View style={styles.detailOverlay}>
          <View style={styles.detailSheet}>
            <View style={styles.detailHeader}>
              <View>
                <Text style={styles.detailTitle}>{detailProduct?.name}</Text>
                {detailAsset?.petName ? (
                  <Text style={styles.detailSubtitle}>Featuring {detailAsset.petName}</Text>
                ) : null}
              </View>
              <TouchableOpacity onPress={closeDetail} style={styles.detailClose}>
                <Ionicons name="close" size={20} color="#111827" />
              </TouchableOpacity>
            </View>
            <ScrollView contentContainerStyle={styles.detailContent}>
              <View style={styles.detailPreview}>
                {detailImage ? (
                  <RemoteImage
                    source={{ uri: detailImage }}
                    style={styles.detailPreviewImage}
                    contentFit="contain"
                    showIndicator={false}
                  />
                ) : (
                  <View style={styles.detailPlaceholder}>
                    {detailPending ? (
                      <ActivityIndicator size="small" color="#2563EB" />
                    ) : (
                      <Ionicons name="shirt-outline" size={48} color="#94A3B8" />
                    )}
                    <Text style={styles.detailPlaceholderText}>Mockup coming soon…</Text>
                  </View>
                )}
                {detailFailed ? (
                  <View style={styles.detailStatusOverlay}>
                    <Ionicons name="warning-outline" size={28} color="#DC2626" />
                    <Text style={styles.detailStatusText}>Mockup failed. Try another variant.</Text>
                  </View>
                ) : null}
              </View>
              <Text style={styles.selectorLabel}>Options</Text>
              <View style={styles.variantChipWrap}>
                {(detailProduct?.variants || []).map((variant) => (
                  <TouchableOpacity
                    key={variant.id}
                    style={[
                      styles.variantChip,
                      detailVariant?.id === variant.id && styles.variantChipActive,
                    ]}
                    onPress={() => handleDetailVariantChange(variant.id)}
                  >
                    <Text
                      style={[
                        styles.variantChipText,
                        detailVariant?.id === variant.id && styles.variantChipTextActive,
                      ]}
                    >
                      {variant.label}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>
              <DescriptionBlocks
                blocks={detailProduct?.descriptionBlocks}
                fallbackText={detailProduct?.description}
              />
              <View style={styles.detailPriceRow}>
                <View>
                  <Text style={styles.priceLabel}>Price</Text>
                  <Text style={styles.detailPriceValue}>
                    {detailVariant ? `$${detailVariant.price.toFixed(2)}` : '--'}
                  </Text>
                </View>
                <TouchableOpacity
                  style={[styles.cta, !readyForCart && { opacity: 0.5 }]}
                  disabled={!readyForCart}
                  onPress={handleAddToCart}
                >
                  <Text style={styles.ctaText}>Add to Cart</Text>
                </TouchableOpacity>
              </View>
              {!readyForCart ? (
                <Text style={styles.detailHint}>Mockup is still rendering. Please check back soon.</Text>
              ) : null}
            </ScrollView>
          </View>
        </View>
      </Modal>

      <Modal
        transparent
        animationType="fade"
        visible={policyVisible}
        onRequestClose={() => setPolicyVisible(false)}
      >
        <View style={styles.policyOverlay}>
          <View style={styles.policySheet}>
            <Text style={styles.policyTitle}>Merch policies</Text>
            <Text style={styles.policyText}>
              Returns are accepted within 30 days of delivery. Request a shipping label under your order history, package the item securely, print and attach the prepaid label, and drop it off with the carrier.
            </Text>
            <Text style={styles.policyText}>
              Refunds are issued once the product is received and confirmed to be in acceptable condition. Custom pet artwork that is returned may be resold.
            </Text>
            <TouchableOpacity onPress={() => setPolicyVisible(false)} style={styles.policyClose}>
              <Text style={styles.policyCloseText}>Got it</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </View>
  );
}

type StoreProductTileProps = {
  tile: TileItem;
  tileSize: number;
  onPress: () => void;
};

function StoreProductTile({ tile, tileSize, onPress }: StoreProductTileProps) {
  const { asset, product, variant, preview } = tile;
  const imageUri = preview?.imageUrls?.[0] || asset.viewUrl || asset.assetUrl;
  const pending = !preview || preview.status === 'rendering' || preview.status === 'submitted';
  const failed = preview?.status === 'failed';
  const priceLabel = variant ? `$${variant.price.toFixed(2)}` : '--';
  const subtitle = asset.petName ? `${asset.petName}` : undefined;

  return (
    <TouchableOpacity onPress={onPress} style={[styles.tile, { width: tileSize, height: tileSize }]} activeOpacity={0.9}>
      {imageUri ? (
        <RemoteImage source={{ uri: imageUri }} style={styles.tileImage} contentFit="cover" showIndicator={false} />
      ) : (
        <View style={styles.tilePlaceholder}>
          {pending ? (
            <ActivityIndicator size="small" color="#2563EB" />
          ) : (
            <Ionicons name="shirt-outline" size={36} color="#94A3B8" />
          )}
          <Text style={styles.tilePlaceholderText}>Mockup coming soon…</Text>
        </View>
      )}

      {subtitle ? (
        <View style={styles.tileBadge}>
          <Text style={styles.tileBadgeText}>{subtitle}</Text>
        </View>
      ) : null}

      <View style={styles.tileOverlay}>
        <Text style={styles.tileTitle} numberOfLines={1}>
          {product.name}
        </Text>
        {priceLabel ? <Text style={styles.tilePrice}>{priceLabel}</Text> : null}
      </View>

      {pending ? (
        <View style={styles.tileStatus}>
          <ActivityIndicator size="small" color="#fff" />
          <Text style={styles.tileStatusText}>Rendering…</Text>
        </View>
      ) : null}

      {failed ? (
        <View style={styles.tileFailed}>
          <Ionicons name="warning-outline" size={18} color="#fff" />
        </View>
      ) : null}
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#F9FAFB' },
  loaderWrap: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, gap: 8 },
  loaderText: { color: '#374151', textAlign: 'center' },
  scopeBanner: {
    marginBottom: 16,
    padding: 14,
    backgroundColor: '#fff',
    borderRadius: 14,
    shadowColor: '#000',
    shadowOpacity: 0.06,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 2 },
  },
  scopeTitle: { fontSize: 18, fontWeight: '700', color: '#111827' },
  scopeSubtitle: { color: '#4B5563', marginTop: 4 },
  scopeError: { color: '#DC2626', marginTop: 8, fontWeight: '600' },
  emptyState: { alignItems: 'center', padding: 40, gap: 12 },
  emptyStateText: { color: '#6B7280', textAlign: 'center', fontSize: 16 },
  tile: {
    borderRadius: 14,
    backgroundColor: '#E5E7EB',
    overflow: 'hidden',
    position: 'relative',
  },
  tileImage: { width: '100%', height: '100%' },
  tilePlaceholder: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 10, gap: 6 },
  tilePlaceholderText: { color: '#6B7280', fontSize: 12, textAlign: 'center', fontWeight: '600' },
  tileOverlay: {
    position: 'absolute',
    left: 6,
    right: 6,
    bottom: 6,
    borderRadius: 10,
    backgroundColor: 'rgba(15,23,42,0.78)',
    paddingHorizontal: 8,
    paddingVertical: 6,
  },
  tileTitle: { color: '#fff', fontWeight: '700', fontSize: 13 },
  tilePrice: { color: '#FDE68A', fontWeight: '700', fontSize: 12, marginTop: 2 },
  tileBadge: {
    position: 'absolute',
    top: 6,
    left: 6,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 999,
    backgroundColor: 'rgba(15,23,42,0.7)',
  },
  tileBadgeText: { color: '#fff', fontSize: 11, fontWeight: '600' },
  tileStatus: {
    position: 'absolute',
    top: 6,
    left: 6,
    right: 6,
    borderRadius: 10,
    backgroundColor: 'rgba(15,23,42,0.7)',
    paddingVertical: 6,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  tileStatusText: { color: '#fff', fontSize: 12, fontWeight: '600' },
  tileFailed: {
    position: 'absolute',
    top: 6,
    right: 6,
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: 'rgba(220,38,38,0.9)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  loadMore: { paddingVertical: 16, alignItems: 'center' },
  detailOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.45)',
    justifyContent: 'center',
    padding: 18,
  },
  detailSheet: {
    backgroundColor: '#fff',
    borderRadius: 20,
    maxHeight: '90%',
    paddingBottom: 16,
  },
  detailHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 20,
    paddingVertical: 16,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: '#E5E7EB',
  },
  detailTitle: { fontSize: 18, fontWeight: '700', color: '#111827' },
  detailSubtitle: { color: '#6B7280', marginTop: 2 },
  detailClose: { padding: 8 },
  detailContent: { padding: 20, gap: 16 },
  detailPreview: {
    height: 260,
    borderRadius: 16,
    backgroundColor: '#F3F4F6',
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 8,
  },
  detailPreviewImage: { width: '100%', height: '100%' },
  detailPlaceholder: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 16, gap: 10 },
  detailPlaceholderText: { color: '#6B7280', textAlign: 'center', fontWeight: '600' },
  detailStatusOverlay: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: 'rgba(0,0,0,0.55)',
    padding: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  detailStatusText: { color: '#fff', fontWeight: '600' },
  selectorLabel: { fontWeight: '700', color: '#1F2937' },
  variantChipWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  variantChip: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 20,
    backgroundColor: '#E5E7EB',
  },
  variantChipActive: { backgroundColor: '#2563EB' },
  variantChipText: { color: '#1F2937', fontWeight: '600' },
  variantChipTextActive: { color: '#fff' },
  detailPriceRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 4,
  },
  priceLabel: { fontSize: 12, color: '#6B7280' },
  detailPriceValue: { fontSize: 22, fontWeight: '800', color: '#111827' },
  detailHint: { color: '#DC2626', marginTop: 8 },
  cta: {
    backgroundColor: '#FF8C42',
    paddingVertical: 14,
    paddingHorizontal: 16,
    borderRadius: 12,
  },
  ctaText: { color: '#fff', fontWeight: '700', fontSize: 16, textAlign: 'center' },
  policyOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.45)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 24,
  },
  policySheet: {
    backgroundColor: '#fff',
    borderRadius: 16,
    padding: 20,
    gap: 12,
    width: '100%',
  },
  policyTitle: { fontSize: 18, fontWeight: '700', color: '#111827' },
  policyText: { fontSize: 14, color: '#374151' },
  policyClose: {
    alignSelf: 'flex-end',
    marginTop: 8,
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 10,
    backgroundColor: '#4DA1FF',
  },
  policyCloseText: { color: '#fff', fontWeight: '700' },
});
