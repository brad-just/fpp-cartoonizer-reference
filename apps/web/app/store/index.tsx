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
import { useCart } from '@shared/stores/cart';
import * as shop from '@shared/lib/shopApi';
import { Colors } from '@shared/ui/colors';
import { RemoteImage } from '@web/ui/RemoteImage';
import { ProductDetailModal } from '@web/components/ProductDetailModal';
import * as analytics from '@web/lib/analytics';

export default function StoreWebScreen() {
  const STALE_SUBMITTED_MS = 45_000;
  const RESUBMIT_COOLDOWN_MS = 15_000;
  const FAILED_RETRY_COOLDOWN_MS = 10_000;
  const params = useLocalSearchParams<{ petId?: string; assetId?: string }>();
  const { add } = useCart();
  const { width } = useWindowDimensions();
  const router = useRouter();
  const isNarrowModal = width < 640;
  const contentPadding = width < 768 ? 32 : 64;
  const availableWidth = Math.max(width - contentPadding, 320);
  const detailImageSize = React.useMemo(() => Math.min(width - 48, 420), [width]);
  const detailCardStyle = React.useMemo(() => {
    const maxWidth = Math.min(width - 24, 960);
    return { maxWidth };
  }, [width]);

  const petId = typeof params.petId === 'string' ? params.petId : undefined;
  const assetId = typeof params.assetId === 'string' ? params.assetId : undefined;
  const scope = assetId ? 'asset' : petId ? 'pet' : 'global';

  // Track selected variant for each tile
  const [selectedVariants, setSelectedVariants] = React.useState<Record<string, string>>({});

  const [catalog, setCatalog] = React.useState<shop.ProductDef[]>([]);
  const [storeAssets, setStoreAssets] = React.useState<shop.StoreAsset[]>([]);
  const [loadingCatalog, setLoadingCatalog] = React.useState(true);
  const [loadingStore, setLoadingStore] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [detailAssetId, setDetailAssetId] = React.useState<string | null>(null);
  const [detailProductId, setDetailProductId] = React.useState<string | null>(null);
  const [detailVariantId, setDetailVariantId] = React.useState<string | null>(null);
  const requestedAssetsRef = React.useRef<Set<string>>(new Set());
  const requestTimestampsRef = React.useRef<Map<string, number>>(new Map());
  const detailOpenTimeRef = React.useRef<number | null>(null);

  React.useEffect(() => {
    let active = true;
    shop
      .fetchCatalog()
      .then((data) => {
        if (active) setCatalog(data);
      })
      .catch((err) => setError(err?.message || 'Unable to load catalog'))
      .finally(() => active && setLoadingCatalog(false));
    return () => {
      active = false;
    };
  }, []);

  const fetchScopeData = React.useCallback(() => {
    if (scope === 'asset' && assetId) return shop.fetchStoreAssetMockups(assetId);
    if (scope === 'pet' && petId) return shop.fetchStorePetMockups(petId, { limit: 60 });
    return shop.fetchStoreGlobalMockups({ limit: 60 });
  }, [scope, assetId, petId]);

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
    setError(null);
    setStoreAssets([]);
    requestTimestampsRef.current.clear();
    requestedAssetsRef.current.clear();
    fetchScopeData()
      .then((res) => {
        if (active) updateAssets(res.assets ?? [], { merge: false });
      })
      .catch((err) => {
        if (active) setError(err?.message || 'Unable to load products');
      })
      .finally(() => active && setLoadingStore(false));
    return () => {
      active = false;
    };
  }, [fetchScopeData, updateAssets]);

  const isStaleSubmitted = React.useCallback(
    (asset: shop.StoreAsset, mockup?: shop.StoreMockupVariant | null) => {
      if (!mockup) return false;
      if (mockup.status !== 'submitted') return false;
      const candidates = [mockup.updatedAt, mockup.submittedAt, asset.updatedAt];
      for (const ts of candidates) {
        if (!ts) continue;
        const parsed = Date.parse(ts);
        if (!Number.isNaN(parsed) && Date.now() - parsed > STALE_SUBMITTED_MS) {
          return true;
        }
      }
      // If we have no timestamps at all, treat as stale so the request is retried.
      return candidates.every((ts) => !ts);
    },
    [STALE_SUBMITTED_MS]
  );

  const assetHasPending = React.useCallback((asset: shop.StoreAsset) => {
    return (asset.mockups || []).some(
      (mockup) => mockup.status === 'rendering' || mockup.status === 'submitted'
    );
  }, []);

  type MockupNeed = 'missing' | 'failed' | 'stale-submitted' | 'stale-rendering' | 'no-image';

  const assetNeedsMockups = React.useCallback(
    (asset: shop.StoreAsset): MockupNeed | null => {
      if (!catalog.length) return null;
      const entries = asset.mockups || [];
      for (const product of catalog) {
        for (const variant of product.variants || []) {
          const entry = entries.find((mockup) => mockup.productId === product.id && mockup.variantId === variant.id);
          if (!entry) return 'missing';
          if (entry.status === 'failed') return 'failed';
          if (entry.status === 'submitted' && isStaleSubmitted(asset, entry)) return 'stale-submitted';
          if (entry.status === 'rendering') {
            // Check if rendering is stale (stuck for too long)
            const ts = entry.updatedAt || asset.updatedAt;
            if (ts) {
              const parsed = Date.parse(ts);
              if (!Number.isNaN(parsed) && Date.now() - parsed > STALE_SUBMITTED_MS * 2) {
                return 'stale-rendering';
              }
            }
            continue;
          }
          if (entry.status === 'complete') {
            const hasImage = (entry.imageUrls?.length ?? 0) > 0 || (entry.imageBlobNames?.length ?? 0) > 0;
            if (!hasImage) return 'no-image';
            continue;
          }
        }
      }
      return null;
    },
    [catalog, isStaleSubmitted, STALE_SUBMITTED_MS]
  );

  React.useEffect(() => {
    if (!catalog.length || !storeAssets.length || loadingStore) return;
    const toQueue: string[] = [];
    for (const asset of storeAssets) {
      const need = assetNeedsMockups(asset);
      if (need) {
        const last = requestTimestampsRef.current.get(asset.assetId) || 0;
        const now = Date.now();

        // Determine cooldown based on failure type
        const cooldown = need === 'failed' ? FAILED_RETRY_COOLDOWN_MS : RESUBMIT_COOLDOWN_MS;

        // Allow retry for failed, stale-submitted, stale-rendering, and no-image states
        const allowRetry = need === 'stale-submitted' || need === 'stale-rendering' || need === 'failed' || need === 'no-image';
        if (!allowRetry && requestedAssetsRef.current.has(asset.assetId)) {
          continue;
        }
        if (now - last < cooldown) continue;
        requestTimestampsRef.current.set(asset.assetId, now);
        requestedAssetsRef.current.add(asset.assetId);
        toQueue.push(asset.assetId);
      }
    }
    if (!toQueue.length) return;
    shop.requestStoreMockups(toQueue).catch(() => {
      // allow retry on failure after cooldown window
      toQueue.forEach((id) => {
        requestTimestampsRef.current.delete(id);
        requestedAssetsRef.current.delete(id);
      });
    });
  }, [catalog, storeAssets, loadingStore, assetNeedsMockups, RESUBMIT_COOLDOWN_MS, FAILED_RETRY_COOLDOWN_MS]);

  const hasActivePending = React.useMemo(
    () => storeAssets.some((asset) => assetHasPending(asset) || !!assetNeedsMockups(asset)),
    [storeAssets, assetHasPending, assetNeedsMockups]
  );

  React.useEffect(() => {
    if (!hasActivePending || loadingStore) return;
    let cancelled = false;

    const poll = async () => {
      try {
        const res = await fetchScopeData();
        if (cancelled) return;
        if (res?.assets?.length) {
          updateAssets(res.assets, { merge: true });
        }
      } catch {
        // ignore poll errors
      }
    };

    // Kick once immediately, then poll every 5s while rendering/submitted items exist.
    poll();
    const timer = setInterval(poll, 5000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [hasActivePending, loadingStore, updateAssets, fetchScopeData]);

  const mockupLookup = React.useMemo(() => {
    const map = new Map<string, shop.StoreMockupVariant>();
    for (const asset of storeAssets) {
      for (const mockup of asset.mockups || []) {
        const key = `${asset.assetId}|${mockup.productId}|${mockup.variantId}`;
        map.set(key, mockup);
      }
    }
    return map;
  }, [storeAssets]);

  type Tile = {
    id: string;
    asset: shop.StoreAsset;
    product: shop.ProductDef | null;
    variant: shop.Variant | null;
    preview?: shop.StoreMockupVariant;
  };

  const tiles = React.useMemo<Tile[]>(() => {
    const items: Tile[] = [];
    for (const asset of storeAssets) {
      for (const product of catalog) {
        const variant = product.variants?.[0] ?? null;
        const previewKey = variant ? `${asset.assetId}|${product.id}|${variant.id}` : null;
        const preview = previewKey ? mockupLookup.get(previewKey) : undefined;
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
  }, [storeAssets, catalog, mockupLookup]);

  const detailAsset = React.useMemo(
    () => storeAssets.find((asset) => asset.assetId === detailAssetId) ?? null,
    [storeAssets, detailAssetId]
  );
  const detailProduct = React.useMemo(
    () => catalog.find((product) => product.id === detailProductId) ?? null,
    [catalog, detailProductId]
  );
  const detailVariant = React.useMemo(() => {
    if (!detailProduct) return null;
    const selected = detailVariantId || detailProduct.variants?.[0]?.id;
    return detailProduct.variants?.find((v) => v.id === selected) ?? detailProduct.variants?.[0] ?? null;
  }, [detailProduct, detailVariantId]);
  const detailMockup = React.useMemo(() => {
    if (!detailAsset || !detailProduct || !detailVariant) return null;
    return mockupLookup.get(`${detailAsset.assetId}|${detailProduct.id}|${detailVariant.id}`) || null;
  }, [detailAsset, detailProduct, detailVariant, mockupLookup]);

  // Track when detail modal opens
  React.useEffect(() => {
    if (detailAsset && detailProduct && detailVariant) {
      detailOpenTimeRef.current = Date.now();
      analytics.trackProductDetailView({
        productId: detailProduct.id,
        productName: detailProduct.name,
        variantId: detailVariant.id,
        variantLabel: detailVariant.label,
        price: detailVariant.price,
        assetId: detailAsset.assetId,
      });
    }
  }, [detailAsset, detailProduct, detailVariant]);

  const columns = React.useMemo(() => {
    if (width >= 1600) return 5;
    if (width >= 1400) return 4;
    if (width >= 1200) return 4;
    if (width >= 900) return 3;
    if (width >= 600) return 2;
    return 1;
  }, [width]);
  const gap = width < 700 ? 12 : 18;
  const maxWidth = Math.min(availableWidth, 1200);
  const tileWidth = React.useMemo(() => {
    const clamped = maxWidth - gap * (columns - 1);
    return Math.floor(clamped / columns);
  }, [maxWidth, columns, gap]);
  const cardWidth = columns === 1 ? Math.floor(tileWidth * 0.94) : tileWidth;
  const isEmpty = !loadingCatalog && !loadingStore && tiles.length === 0;

  return (
    <ScrollView contentContainerStyle={styles.wrap}>
      <View style={styles.headerRow}>
        <View>
          <Text style={styles.title}>Store</Text>
          <Text style={styles.subtitle}>
            {scope === 'asset' ? 'Products featuring this asset' : scope === 'pet' ? 'Products customized to your pet' : 'All items'}
          </Text>
        </View>
      </View>

      {error ? <Text style={styles.errorText}>{error}</Text> : null}

      {loadingCatalog || loadingStore ? (
        <View style={styles.loading}>
          <ActivityIndicator color={Colors.primary} />
        </View>
      ) : null}

      {isEmpty ? (
        <View style={styles.emptyState}>
          <Text style={styles.emptyTitle}>No products yet</Text>
          <Text style={styles.emptySubtitle}>Cartoonize a pet to generate store items.</Text>
          <TouchableOpacity style={styles.cta} onPress={() => router.push('/pets/new')}>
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
{tiles.map((tile, index) => {
            const tileKey = `${tile.asset.assetId}-${tile.product?.id}`;
            const selectedVariantId = selectedVariants[tileKey] || tile.product?.variants?.[0]?.id;
            const selectedVariant = tile.product?.variants?.find((v) => v.id === selectedVariantId) || tile.product?.variants?.[0];
            const selectedVariantKey = selectedVariant ? `${tile.asset.assetId}|${tile.product?.id}|${selectedVariant.id}` : null;
            const selectedPreview = selectedVariantKey ? mockupLookup.get(selectedVariantKey) : tile.preview;

            return (
              <View
                key={tile.id}
                style={[
                  styles.card,
                  { width: cardWidth, marginRight: (index + 1) % columns === 0 ? 0 : gap, marginBottom: gap },
                ]}
              >
                <TouchableOpacity
                  activeOpacity={0.9}
                  onPress={() => {
                    setDetailAssetId(tile.asset.assetId);
                    setDetailProductId(tile.product?.id ?? null);
                    setDetailVariantId(selectedVariantId ?? null);
                  }}
                >
                  {(() => {
                    const pending =
                      !selectedPreview ||
                      selectedPreview.status === 'rendering' ||
                      selectedPreview.status === 'submitted';
                    const failed = selectedPreview?.status === 'failed';
                    const uri = selectedPreview?.imageUrls?.[0] || tile.asset.viewUrl || tile.asset.assetUrl;
                    return (
                      <View style={styles.cardImageWrap}>
                        <RemoteImage source={{ uri }} style={styles.cardImage} contentFit="cover" />
                        {selectedVariant && (
                          <View style={styles.priceOverlay}>
                            <Text style={styles.priceOverlayText}>${selectedVariant.price.toFixed(2)}</Text>
                          </View>
                        )}
                        {pending ? (
                          <View style={styles.cardStatus}>
                            <ActivityIndicator size="small" color="#fff" />
                            <Text style={styles.cardStatusText}>Rendering…</Text>
                          </View>
                        ) : null}
                        {failed ? <Text style={styles.cardStatusText}>Mockup failed</Text> : null}
                      </View>
                    );
                  })()}
                  <Text style={styles.cardTitle}>{tile.product?.name}</Text>
                  <Text style={styles.cardSubtitle}>
                    {tile.asset.petName ? `Featuring ${tile.asset.petName}` : tile.product?.description}
                  </Text>
                </TouchableOpacity>

                {tile.product?.variants && tile.product.variants.length > 1 && (
                  <View style={styles.variantSelectorWrap}>
                    {tile.product.variants.map((variant) => {
                      const isSelected = selectedVariantId === variant.id;
                      return (
                        <TouchableOpacity
                          key={variant.id}
                          style={[styles.variantPill, isSelected && styles.variantPillSelected]}
                          onPress={(e) => {
                            e.stopPropagation();
                            setSelectedVariants((prev) => ({
                              ...prev,
                              [tileKey]: variant.id,
                            }));
                            if (tile.product) {
                              analytics.trackVariantSelect({
                                productId: tile.product.id,
                                productName: tile.product.name,
                                variantId: variant.id,
                                variantLabel: variant.label,
                                price: variant.price,
                              });
                            }
                          }}
                        >
                          <Text style={[styles.variantText, isSelected && styles.variantTextSelected]}>
                            {variant.label}
                          </Text>
                          <Text style={[styles.variantPrice, isSelected && styles.variantPriceSelected]}>
                            ${variant.price.toFixed(2)}
                          </Text>
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                )}

                <View style={styles.cardActions}>
                  <TouchableOpacity
                    style={styles.primary}
                    onPress={(e) => {
                      e.stopPropagation();
                      if (!selectedVariantId || !tile.product?.name || !selectedVariant) return;
                      add({
                        productId: tile.product?.id ?? tile.asset.mockups?.[0]?.productId ?? '',
                        variant: selectedVariantId,
                        assetUrl: selectedPreview?.imageUrls?.[0] || tile.asset.viewUrl || tile.asset.assetUrl || '',
                        title: tile.product.name,
                        price: selectedVariant.price,
                        metadata: {
                          storeAssetId: tile.asset.assetId,
                          storePetId: tile.asset.petId,
                          storeScope: scope,
                          mockupImageUrls: selectedPreview?.imageUrls,
                          sourceAssetUrl: tile.asset.viewUrl || tile.asset.assetUrl,
                        },
                      });
                      analytics.trackAddToCart({
                        productId: tile.product.id,
                        productName: tile.product.name,
                        variantId: selectedVariantId,
                        variantLabel: selectedVariant.label,
                        price: selectedVariant.price,
                        assetId: tile.asset.assetId,
                        source: 'store_tile',
                      });
                    }}
                  >
                    <Text style={styles.primaryText}>Add to Cart</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={styles.infoButton}
                    onPress={(e) => {
                      e.stopPropagation();
                      setDetailAssetId(tile.asset.assetId);
                      setDetailProductId(tile.product?.id ?? null);
                      setDetailVariantId(selectedVariantId ?? null);
                    }}
                  >
                    <Text style={styles.infoButtonText}>i</Text>
                  </TouchableOpacity>
                </View>
              </View>
            );
          })}
        </View>
      )}

      <ProductDetailModal
        visible={!!detailAsset}
        asset={detailAsset}
        product={detailProduct}
        variant={detailVariant}
        mockup={detailMockup}
        isNarrow={isNarrowModal}
        detailImageSize={detailImageSize}
        cardStyle={detailCardStyle}
        onSelectVariant={(variantId) => setDetailVariantId(variantId)}
        onClose={() => {
          if (detailOpenTimeRef.current && detailProduct) {
            analytics.trackProductDetailDuration({
              productId: detailProduct.id,
              productName: detailProduct.name,
              variantId: detailVariant?.id,
              durationMs: Date.now() - detailOpenTimeRef.current,
            });
          }
          detailOpenTimeRef.current = null;
          setDetailAssetId(null);
          setDetailProductId(null);
          setDetailVariantId(null);
        }}
        onAddToCart={() => {
          if (!detailAsset || !detailProduct || !detailVariant) return;
          const previewImage = detailMockup?.imageUrls?.[0] || detailAsset.viewUrl || detailAsset.assetUrl;
          add({
            productId: detailProduct.id,
            variant: detailVariant.id,
            assetUrl: previewImage,
            title: `${detailProduct.name} — ${detailVariant.label}`,
            metadata: {
              storeAssetId: detailAsset.assetId,
              storePetId: detailAsset.petId,
              storeScope: scope,
              mockupImageUrls: detailMockup?.imageUrls,
              sourceAssetUrl: detailAsset.viewUrl || detailAsset.assetUrl,
            },
          });
          analytics.trackAddToCart({
            productId: detailProduct.id,
            productName: detailProduct.name,
            variantId: detailVariant.id,
            variantLabel: detailVariant.label,
            price: detailVariant.price,
            assetId: detailAsset.assetId,
            source: 'detail_modal',
          });
          if (detailOpenTimeRef.current) {
            analytics.trackProductDetailDuration({
              productId: detailProduct.id,
              productName: detailProduct.name,
              variantId: detailVariant.id,
              durationMs: Date.now() - detailOpenTimeRef.current,
            });
            detailOpenTimeRef.current = null;
          }
          setDetailAssetId(null);
          setDetailProductId(null);
          setDetailVariantId(null);
        }}
      />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  wrap: {
    paddingBottom: 48,
    paddingTop: 16,
  },
  headerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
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
  errorText: {
    color: Colors.error ?? '#b00020',
  },
  loading: {
    padding: 32,
    alignItems: 'center',
  },
  grid: {
    width: '100%',
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'flex-start',
    marginHorizontal: 0,
  },
  card: {
    backgroundColor: '#fff',
    borderRadius: 20,
    padding: 16,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: '#e5e7eb',
  },
  cardImageWrap: {
    position: 'relative',
    width: '100%',
    alignItems: 'center',
    justifyContent: 'center',
  },
  cardImage: {
    width: '90%',
    aspectRatio: 1,
    borderRadius: 16,
    marginBottom: 10,
    maxHeight: 200,
    alignSelf: 'center',
  },
  priceOverlay: {
    position: 'absolute',
    top: 8,
    right: '8%',
    backgroundColor: 'rgba(0, 0, 0, 0.75)',
    paddingVertical: 6,
    paddingHorizontal: 10,
    borderRadius: 8,
  },
  priceOverlayText: {
    color: '#fff',
    fontSize: 14,
    fontWeight: '700',
  },
  cardStatus: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: '40%',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingHorizontal: 8,
  },
  cardStatusText: {
    color: '#fff',
    fontWeight: '700',
    textShadowColor: 'rgba(0,0,0,0.4)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 2,
  },
  cardTitle: {
    fontSize: 18,
    fontWeight: '700',
    color: Colors.text,
    marginBottom: 4,
  },
  cardSubtitle: {
    color: Colors.dim,
    marginBottom: 12,
  },
  variantSelectorWrap: {
    marginBottom: 12,
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  variantPill: {
    paddingVertical: 6,
    paddingHorizontal: 10,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: '#e5e7eb',
    backgroundColor: '#fff',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  variantPillSelected: {
    backgroundColor: Colors.primary + '22',
    borderColor: Colors.primary,
  },
  variantText: {
    color: Colors.text,
    fontWeight: '600',
    fontSize: 13,
  },
  variantTextSelected: {
    color: Colors.primary,
  },
  variantPrice: {
    color: Colors.dim,
    fontSize: 12,
    fontWeight: '600',
  },
  variantPriceSelected: {
    color: Colors.primary,
  },
  cardActions: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 20,
  },
  primary: {
    backgroundColor: Colors.primary,
    paddingVertical: 10,
    paddingHorizontal: 18,
    borderRadius: 999,
    flex: 1,
    alignItems: 'center',
  },
  primaryText: {
    color: '#fff',
    fontWeight: '700',
  },
  infoButton: {
    width: 36,
    height: 36,
    borderRadius: 18,
    borderWidth: 1.5,
    borderColor: Colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#fff',
  },
  infoButtonText: {
    color: Colors.primary,
    fontSize: 16,
    fontWeight: '700',
    fontStyle: 'italic',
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
});
