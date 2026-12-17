import * as React from 'react';
import {
  ActivityIndicator,
  Modal,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';

import { Colors } from '@shared/ui/colors';
import { DescriptionBlocks } from '@shared/ui/DescriptionBlocks';
import { RemoteImage } from '@web/ui/RemoteImage';
import type { ProductDef, StoreAsset, StoreMockupVariant, Variant } from '@shared/lib/shopApi';

type Props = {
  visible: boolean;
  onClose: () => void;
  asset: StoreAsset | null;
  product: ProductDef | null;
  variant: Variant | null;
  mockup: StoreMockupVariant | null;
  isNarrow: boolean;
  detailImageSize: number;
  cardStyle?: object;
  onSelectVariant: (variantId: string) => void;
  onAddToCart: () => void;
  addLabel?: string;
};

export function ProductDetailModal({
  visible,
  onClose,
  asset,
  product,
  variant,
  mockup,
  isNarrow,
  detailImageSize,
  cardStyle,
  onSelectVariant,
  onAddToCart,
  addLabel = 'Add to Cart',
}: Props) {
  const detailImage = mockup?.imageUrls?.[0] || asset?.viewUrl || asset?.assetUrl;
  const pending = !mockup || mockup.status === 'rendering' || mockup.status === 'submitted';
  const failed = mockup?.status === 'failed';

  return (
    <Modal transparent visible={visible} animationType="fade" onRequestClose={onClose}>
      <View style={styles.detailOverlay}>
        <View style={[styles.detailCard, cardStyle, isNarrow && styles.detailCardNarrow]}>
          <ScrollView contentContainerStyle={styles.detailScroll} showsVerticalScrollIndicator={false}>
            <View style={[styles.detailHeader, isNarrow && styles.detailHeaderNarrow]}>
              <Text style={styles.detailTitle}>{product?.name || 'Product details'}</Text>
              <TouchableOpacity onPress={onClose}>
                <Text style={styles.detailClose}>×</Text>
              </TouchableOpacity>
            </View>

            <View style={[styles.detailBody, isNarrow && styles.detailBodyNarrow]}>
              <View
                style={[
                  styles.detailImageWrap,
                  isNarrow && styles.detailImageWrapNarrow,
                  isNarrow && { marginBottom: 12, height: detailImageSize, minHeight: detailImageSize },
                ]}
              >
                {detailImage ? (
                  <RemoteImage
                    source={{ uri: detailImage }}
                    style={[
                      styles.detailImage,
                      isNarrow && {
                        width: '100%',
                        height: '100%',
                        aspectRatio: undefined,
                      },
                    ]}
                    contentFit="cover"
                  />
                ) : (
                  <View
                    style={[
                      styles.detailImage,
                      styles.detailPlaceholder,
                      isNarrow && { height: '100%', width: '100%', aspectRatio: undefined },
                    ]}
                  >
                    <Text style={styles.detailPlaceholderText}>{pending ? 'Rendering…' : 'No image'}</Text>
                  </View>
                )}
                {pending ? (
                  <View style={styles.detailStatus}>
                    <ActivityIndicator size="small" color={Colors.primary} />
                    <Text style={styles.detailStatusText}>Rendering mockup…</Text>
                  </View>
                ) : null}
                {failed ? <Text style={styles.detailStatusText}>Mockup failed</Text> : null}
              </View>

              <View style={[styles.detailMeta, isNarrow && styles.detailMetaNarrow]}>
                {product?.variants?.length ? (
                  <View style={styles.variantRow}>
                    {product.variants.map((opt) => {
                      const selected = variant?.id === opt.id;
                      return (
                        <TouchableOpacity
                          key={opt.id}
                          style={[styles.variantPill, selected && styles.variantPillSelected]}
                          onPress={() => onSelectVariant(opt.id)}
                        >
                          <Text style={[styles.variantText, selected && styles.variantTextSelected]}>
                            {opt.label}
                          </Text>
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                ) : null}

                <View style={styles.detailDescriptionContainer}>
                  <DescriptionBlocks
                    blocks={product?.descriptionBlocks}
                    fallbackText={product?.description}
                    wrapperStyle={styles.detailDescriptionWrap as any}
                    textStyle={styles.detailDescription as any}
                    headingStyle={styles.detailDescriptionHeading as any}
                  />
                </View>

                <View style={[styles.detailPriceRow, isNarrow && styles.detailPriceRowNarrow]}>
                  <View>
                    <Text style={styles.detailPriceLabel}>Price</Text>
                    <Text style={styles.detailPriceValue}>
                      {variant ? `$${variant.price.toFixed(2)}` : '--'}
                    </Text>
                  </View>

                  <TouchableOpacity
                    style={[
                      styles.primary,
                      isNarrow && styles.primaryNarrow,
                      (pending || failed) && { opacity: 0.6 },
                    ]}
                    disabled={pending || failed}
                    onPress={onAddToCart}
                  >
                    <Text style={styles.primaryText}>{addLabel}</Text>
                  </TouchableOpacity>
                </View>
              </View>
            </View>
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  detailOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 16,
  },
  detailCard: {
    backgroundColor: '#fff',
    borderRadius: 20,
    width: '100%',
    maxWidth: 960,
    padding: 20,
    maxHeight: '90%',
    alignSelf: 'center',
    minWidth: 0,
  },
  detailCardNarrow: {
    padding: 12,
  },
  detailScroll: {
    flexGrow: 1,
    gap: 12,
    paddingHorizontal: 4,
  },
  detailDescriptionContainer: {
    width: '100%',
    alignSelf: 'stretch',
    minWidth: 0,
  },
  detailHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
    gap: 12,
  },
  detailHeaderNarrow: {
    alignItems: 'flex-start',
  },
  detailTitle: {
    fontSize: 22,
    fontWeight: '800',
    color: Colors.text,
    flex: 1,
    flexShrink: 1,
  },
  detailClose: {
    fontSize: 24,
    fontWeight: '700',
    color: Colors.dim,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  detailBody: {
    flexDirection: 'row',
    gap: 16,
    flexWrap: 'wrap',
    width: '100%',
  },
  detailBodyNarrow: {
    flexDirection: 'column',
    gap: 12,
  },
  detailImageWrap: {
    flex: 1,
    minWidth: 280,
    alignItems: 'center',
  },
  detailImageWrapNarrow: {
    flex: 0,
    width: '100%',
    alignItems: 'stretch',
    minWidth: 0,
    flexShrink: 0,
  },
  detailImage: {
    width: '100%',
    aspectRatio: 1,
    borderRadius: 16,
    backgroundColor: '#f8fafc',
    alignSelf: 'stretch',
  },
  detailPlaceholder: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  detailPlaceholderText: {
    color: Colors.dim,
  },
  detailStatus: {
    marginTop: 8,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  detailStatusText: {
    color: Colors.dim,
    fontWeight: '600',
  },
  detailMeta: {
    flex: 1,
    minWidth: 280,
    gap: 12,
    maxWidth: '100%',
    alignSelf: 'stretch',
    minWidth: 0,
  },
  detailMetaNarrow: {
    flex: 0,
    width: '100%',
  },
  variantRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  variantPill: {
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  variantPillSelected: {
    backgroundColor: Colors.primary + '22',
    borderColor: Colors.primary,
  },
  variantText: {
    color: Colors.text,
    fontWeight: '600',
  },
  variantTextSelected: {
    color: Colors.primary,
  },
  detailDescriptionWrap: {
    gap: 6,
    width: '100%',
    alignSelf: 'stretch',
  },
  detailDescription: {
    color: Colors.dim,
    flexShrink: 1,
    width: '100%',
    lineHeight: 20,
    wordBreak: 'break-word' as any,
    flexWrap: 'wrap' as any,
    whiteSpace: 'normal' as any,
  },
  detailDescriptionHeading: {
    color: Colors.text,
    fontWeight: '700',
    width: '100%',
    flexWrap: 'wrap' as any,
    whiteSpace: 'normal' as any,
  },
  detailPriceRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    marginTop: 4,
    marginBottom: 4,
    flexWrap: 'wrap',
    width: '100%',
  },
  detailPriceRowNarrow: {
    alignItems: 'flex-start',
    flexDirection: 'column',
  },
  detailPriceLabel: {
    color: Colors.dim,
    fontWeight: '600',
    marginBottom: 2,
  },
  detailPriceValue: {
    fontSize: 18,
    fontWeight: '800',
    color: Colors.text,
  },
  primary: {
    backgroundColor: Colors.primary,
    paddingVertical: 12,
    paddingHorizontal: 24,
    borderRadius: 999,
    alignItems: 'center',
  },
  primaryText: {
    color: '#fff',
    fontWeight: '700',
  },
  primaryNarrow: {
    alignSelf: 'stretch',
  },
});
