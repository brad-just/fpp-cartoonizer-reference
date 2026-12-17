import * as React from 'react';
import { View, Text, StyleSheet, ScrollView, TouchableOpacity, useWindowDimensions, Alert, Platform } from 'react-native';
import { useRouter } from 'expo-router';
import { useInfiniteQuery } from '@tanstack/react-query';
import * as petsApi from '@shared/lib/petsApi';
import { Colors } from '@shared/ui/colors';
import { RemoteImage } from '@web/ui/RemoteImage';

type Pet = Awaited<ReturnType<typeof petsApi.listPets>>['items'][number];

export default function PetsWebScreen() {
  const router = useRouter();
  const { width } = useWindowDimensions();
  const contentPadding = width < 768 ? 32 : 64;
  const availableWidth = Math.max(width - contentPadding, 320);

  const petsQuery = useInfiniteQuery({
    queryKey: ['web-pets'],
    queryFn: ({ pageParam }) => petsApi.listPets({ cursor: pageParam ?? null, limit: 20 }),
    getNextPageParam: (last) => last.nextCursor || undefined,
    initialPageParam: null as string | null,
  });

  const pages = petsQuery.data?.pages ?? [];
  const allPets = React.useMemo(() => pages.flatMap((page) => page.items), [pages]);
  const [deletingId, setDeletingId] = React.useState<string | null>(null);

  const columns = React.useMemo(() => {
    if (width >= 1800) return 6;
    if (width >= 1500) return 5;
    if (width >= 1200) return 4;
    if (width >= 900) return 3;
    if (width >= 600) return 2;
    return 1;
  }, [width]);

  const gap = width < 700 ? 12 : 18;
  const maxWidth = Math.min(availableWidth, 1200);
  const columnWidth = React.useMemo(() => {
    const clamped = maxWidth - gap * (columns - 1);
    return Math.floor(clamped / Math.max(columns, 1));
  }, [maxWidth, columns, gap]);
  const cardWidth = columns === 1 ? Math.floor(columnWidth * 0.94) : columnWidth;

  const isEmpty = !petsQuery.isLoading && allPets.length === 0;

  return (
    <ScrollView contentContainerStyle={styles.wrap}>
      <View style={styles.headerRow}>
        <View>
          <Text style={styles.title}>Your Pets</Text>
          <Text style={styles.subtitle}>Manage pets</Text>
        </View>
        <TouchableOpacity style={styles.primary} onPress={() => router.push('/pets/new')}>
          <Text style={styles.primaryText}>Add Pet</Text>
        </TouchableOpacity>
      </View>

      {isEmpty ? (
        <View style={styles.emptyState}>
          <Text style={styles.emptyTitle}>No pets yet</Text>
          <Text style={styles.subtitle}>Upload a photo and cartoonize your pet.</Text>
          <TouchableOpacity style={[styles.primary, styles.emptyCta]} onPress={() => router.push('/pets/new')}>
            <Text style={styles.primaryText}>Add Pet</Text>
          </TouchableOpacity>
        </View>
      ) : null}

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
        {allPets.map((pet, index) => (
          <PetCard
            key={pet.id}
            pet={pet}
            width={cardWidth}
            onOpenGallery={() => router.push({ pathname: '/gallery', params: { petId: pet.id } })}
            onOpenStore={() => router.push({ pathname: '/store', params: { petId: pet.id } })}
            onDelete={() => {
              if (deletingId) return;
              const runDelete = async () => {
                try {
                  setDeletingId(pet.id);
                  await petsApi.deletePet(pet.id);
                  await petsQuery.refetch();
                } catch (err: any) {
                  Alert.alert('Delete failed', err?.message || 'Please try again.');
                } finally {
                  setDeletingId(null);
                }
              };
              const confirm = () => {
                Alert.alert(
                  'Delete Pet',
                  `Are you sure you want to delete ${pet.name}? This cannot be undone.`,
                  [
                    { text: 'Cancel', style: 'cancel' },
                    { text: 'Delete', style: 'destructive', onPress: runDelete },
                  ]
                );
              };
              if (Platform.OS === 'web') {
                if (window.confirm(`Delete ${pet.name}? This cannot be undone.`)) {
                  runDelete();
                }
              } else {
                confirm();
              }
            }}
            deleting={deletingId === pet.id}
            style={{
              marginRight: (index + 1) % columns === 0 ? 0 : gap,
              marginBottom: gap,
            }}
          />
        ))}
      </View>

      {petsQuery.hasNextPage ? (
        <TouchableOpacity style={styles.loadMore} onPress={() => petsQuery.fetchNextPage()}>
          <Text style={styles.loadMoreText}>{petsQuery.isFetchingNextPage ? 'Loading…' : 'Load more'}</Text>
        </TouchableOpacity>
      ) : null}
    </ScrollView>
  );
}

function PetCard({
  pet,
  width,
  onOpenGallery,
  onOpenStore,
  onDelete,
  deleting,
  style,
}: {
  pet: Pet;
  width: number;
  onOpenGallery: () => void;
  onOpenStore: () => void;
  onDelete: () => void;
  deleting?: boolean;
  style?: any;
}) {
  const thumbUri = pet.thumbnailImageUrl || (pet as any).viewUrl || (pet as any).assetUrl;
  return (
    <View style={[styles.card, { width }, style]}>
      {thumbUri ? (
        <RemoteImage source={{ uri: thumbUri }} style={styles.cardImage} contentFit="contain" />
      ) : (
        <View style={[styles.cardImage, styles.cardImagePlaceholder]}>
          <Text style={styles.placeholderEmoji}>🐾</Text>
        </View>
      )}
      <Text style={styles.petName}>{pet.name}</Text>
      <Text style={styles.petSpecies}>{pet.species}</Text>
      <View style={styles.cardActions}>
        <TouchableOpacity style={styles.linkBtn} onPress={onOpenGallery}>
          <Text style={styles.linkBtnText}>Gallery</Text>
        </TouchableOpacity>
        <TouchableOpacity style={styles.linkBtn} onPress={onOpenStore}>
          <Text style={styles.linkBtnText}>Store</Text>
        </TouchableOpacity>
        <TouchableOpacity style={styles.linkBtnDanger} onPress={onDelete} disabled={deleting}>
          <Text style={styles.linkBtnDangerText}>{deleting ? 'Deleting…' : 'Delete'}</Text>
        </TouchableOpacity>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    paddingTop: 16,
    paddingBottom: 48,
  },
  headerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    alignItems: 'center',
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
  emptyState: {
    padding: 32,
    backgroundColor: '#fff',
    borderRadius: 24,
    alignItems: 'center',
    marginBottom: 20,
  },
  emptyCta: {
    marginTop: 20,
    paddingHorizontal: 32,
    alignSelf: 'center',
  },
  emptyTitle: {
    fontSize: 24,
    fontWeight: '700',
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
  cardImage: {
    width: '90%',
    aspectRatio: 1,
    borderRadius: 16,
    marginBottom: 8,
    maxHeight: 200,
    alignSelf: 'center',
  },
  cardImagePlaceholder: {
    backgroundColor: '#f1f5f9',
    alignItems: 'center',
    justifyContent: 'center',
  },
  placeholderEmoji: {
    fontSize: 42,
  },
  petName: {
    fontSize: 18,
    fontWeight: '700',
    color: Colors.text,
  },
  petSpecies: {
    color: Colors.dim,
    marginBottom: 8,
  },
  cardActions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 10,
  },
  linkBtn: {
    paddingVertical: 8,
    paddingHorizontal: 14,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: Colors.border,
    flexShrink: 0,
  },
  linkBtnText: {
    color: Colors.text,
    fontWeight: '600',
  },
  linkBtnDanger: {
    paddingVertical: 8,
    paddingHorizontal: 14,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: Colors.error ?? '#b00020',
    flexShrink: 0,
  },
  linkBtnDangerText: {
    color: Colors.error ?? '#b00020',
    fontWeight: '600',
  },
  loadMore: {
    alignSelf: 'center',
    paddingVertical: 12,
    paddingHorizontal: 24,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: Colors.primary,
    backgroundColor: '#fff',
  },
  loadMoreText: {
    color: Colors.primary,
    fontWeight: '600',
  },
});
