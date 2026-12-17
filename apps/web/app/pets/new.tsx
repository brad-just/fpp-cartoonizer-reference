import * as React from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  TextInput,
  Image,
  ScrollView,
  Alert,
  ActivityIndicator,
  useWindowDimensions,
  Modal,
} from 'react-native';
import { useRouter, useLocalSearchParams } from 'expo-router';
import * as ImagePicker from 'expo-image-picker';
import * as ImageManipulator from 'expo-image-manipulator';
import { v4 as uuidv4 } from 'uuid';

import { Colors } from '@shared/ui/colors';
import { ensureGuestSession } from '@shared/lib/session';
import { getUploadSas, createCartoonizeJob } from '@shared/lib/api.extra';
import { buildCartoonizerBasePrompt } from '@shared/lib/prompts';
import { useLegalDocuments } from '@shared/hooks/useLegalDocuments';
import { isDocumentAccepted, getContentIpAcceptance } from '@shared/lib/legalHelpers';
import { LegalDocumentModal } from '@web/components/LegalDocumentModal';
import * as petsApi from '@shared/lib/petsApi';
import {
  ALL_SPECIES_OPTIONS,
  OTHER_SPECIES_OPTION,
  DEFAULT_SPECIES_KEY,
  resolveSpeciesKey,
} from '@shared/lib/species';

type SelectedPhoto = {
  uri: string;
  width: number;
  height: number;
  mime: string;
  size: number;
  name?: string | null;
};

function isHeicLike(nameOrMime?: string | null): boolean {
  const s = (nameOrMime ?? '').toLowerCase();
  if (!s) return false;
  return s.includes('image/heic') || s.includes('image/heif') || s.endsWith('.heic') || s.endsWith('.heif');
}

async function convertHeicToJpeg(uri: string): Promise<{ uri: string; mime: string; size: number; width: number; height: number }> {
  const converted = await ImageManipulator.manipulateAsync(uri, [], {
    format: ImageManipulator.SaveFormat.JPEG,
    compress: 0.92,
    base64: true,
  });
  const size = converted.base64 ? (converted.base64.length * 3) / 4 : 0;
  return {
    uri: converted.uri,
    mime: 'image/jpeg',
    size,
    width: converted.width || 0,
    height: converted.height || 0,
  };
}

async function convertHeicWithHeic2Any(uri: string): Promise<{ uri: string; mime: string; size: number; width: number; height: number }> {
  const res = await fetch(uri);
  const blob = await res.blob();
  const mod = await import('heic2any');
  const heic2any = mod?.default || (mod as any);
  const converted = await heic2any({ blob, toType: 'image/jpeg', quality: 0.85 });
  const outBlob = Array.isArray(converted) ? converted[0] : converted;
  if (!outBlob) throw new Error('heic2any returned empty output');
  const objectUrl = URL.createObjectURL(outBlob);
  let dims = { width: 0, height: 0 };
  try {
    if (typeof createImageBitmap === 'function') {
      const bmp = await createImageBitmap(outBlob);
      dims = { width: bmp.width, height: bmp.height };
    } else if (typeof document !== 'undefined') {
      dims = await new Promise<{ width: number; height: number }>((resolve, reject) => {
        const img = document.createElement('img');
        img.onload = () => resolve({ width: img.naturalWidth || 0, height: img.naturalHeight || 0 });
        img.onerror = (err) => reject(err);
        img.src = objectUrl;
      });
    }
  } catch (err) {
    console.warn('[web heic2any dims failed]', err);
  }
  return {
    uri: objectUrl,
    mime: 'image/jpeg',
    size: outBlob.size ?? 0,
    width: dims.width,
    height: dims.height,
  };
}

async function optimizeImage(
  uri: string,
  width: number,
  height: number,
  mime: string,
  size: number
): Promise<{ uri: string; mime: string; size: number; width: number; height: number }> {
  // Only optimize large images (over 2MB or very high resolution)
  const shouldOptimize = size > 2_000_000 || width > 3000 || height > 3000;

  if (!shouldOptimize) {
    return { uri, mime, size, width, height };
  }

  // Calculate target dimensions (max 2000px on longest side)
  const maxDimension = 2000;
  let targetWidth = width;
  let targetHeight = height;

  if (width > height && width > maxDimension) {
    targetWidth = maxDimension;
    targetHeight = Math.round((height / width) * maxDimension);
  } else if (height > maxDimension) {
    targetHeight = maxDimension;
    targetWidth = Math.round((width / height) * maxDimension);
  }

  try {
    const manipulated = await ImageManipulator.manipulateAsync(
      uri,
      [{ resize: { width: targetWidth, height: targetHeight } }],
      {
        format: ImageManipulator.SaveFormat.JPEG,
        compress: 0.85,
      }
    );

    // Get the file size of the optimized image
    const res = await fetch(manipulated.uri);
    const blob = await res.blob();

    return {
      uri: manipulated.uri,
      mime: 'image/jpeg',
      size: blob.size,
      width: manipulated.width || targetWidth,
      height: manipulated.height || targetHeight,
    };
  } catch (err) {
    console.warn('[image optimization failed]', err);
    // Return original on error
    return { uri, mime, size, width, height };
  }
}

function Tooltip({ text, visible, onDismiss }: { text: string; visible: boolean; onDismiss: () => void }) {
  if (!visible) return null;
  return (
    <Modal transparent visible={visible} animationType="fade" onRequestClose={onDismiss}>
      <TouchableOpacity style={tooltipStyles.overlay} activeOpacity={1} onPress={onDismiss}>
        <View style={tooltipStyles.bubble}>
          <Text style={tooltipStyles.text}>{text}</Text>
        </View>
      </TouchableOpacity>
    </Modal>
  );
}

const tooltipStyles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.3)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 24,
  },
  bubble: {
    backgroundColor: '#1e293b',
    paddingVertical: 12,
    paddingHorizontal: 16,
    borderRadius: 12,
    maxWidth: 280,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.15,
    shadowRadius: 12,
    elevation: 8,
  },
  text: {
    color: '#fff',
    fontSize: 14,
    lineHeight: 20,
    textAlign: 'center',
  },
});

export default function PetsNewWebScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ petId?: string }>();
  const paramPetId = typeof params.petId === 'string' && params.petId.trim() ? params.petId : undefined;
  const { width } = useWindowDimensions();
  const isWideLayout = width >= 1024;
  const isNarrowLayout = width < 640;
  const [tooltipText, setTooltipText] = React.useState<string | null>(null);
  const [name, setName] = React.useState('');
  const [species, setSpecies] = React.useState<string>(DEFAULT_SPECIES_KEY);
  const [speciesModalVisible, setSpeciesModalVisible] = React.useState(false);
  const [speciesQuery, setSpeciesQuery] = React.useState('');
  const [petSelectorVisible, setPetSelectorVisible] = React.useState(false);
  const [photo, setPhoto] = React.useState<SelectedPhoto | null>(null);
  const [photoLoading, setPhotoLoading] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [legalModalVisible, setLegalModalVisible] = React.useState(false);
  const [legalModalDoc, setLegalModalDoc] = React.useState<string | null>(null);
  const [pets, setPets] = React.useState<Array<{ id: string; name: string; species: string; thumbnailImageUrl?: string }>>([]);
  const [selectedPetId, setSelectedPetId] = React.useState<string | 'NEW'>(paramPetId || 'NEW');
  const selectedPet = React.useMemo(() => pets.find((p) => p.id === selectedPetId) || null, [pets, selectedPetId]);
  const nameLocked = selectedPetId !== 'NEW';

  const { documents, loading: legalLoading, error: legalError, accept: acceptDocs } = useLegalDocuments();
  const filteredDocuments = React.useMemo(
    () => documents.filter((doc) => doc.id !== 'cookies-notice'),
    [documents]
  );
  const pendingDocs = React.useMemo(
    () => filteredDocuments.filter((doc) => !isDocumentAccepted(doc)),
    [filteredDocuments]
  );
  const pendingIds = React.useMemo(() => pendingDocs.map((doc) => doc.id), [pendingDocs]);
  const contentIpAcceptance = React.useMemo(() => getContentIpAcceptance(documents), [documents]);
  const legalReady = !legalLoading && !legalError;
  const generationBlockedReason = React.useMemo(() => {
    if (!photo) return 'missing_photo';
    if (busy) return 'busy';
    if (!legalReady) return 'legal_not_ready';
    return null;
  }, [photo, busy, legalReady]);
  const currentSpeciesOption = React.useMemo(() => {
    const key = resolveSpeciesKey(species);
    return ALL_SPECIES_OPTIONS.find((opt) => opt.key === key) || OTHER_SPECIES_OPTION;
  }, [species]);
  const normalizedSpeciesQuery = speciesQuery.trim().toLowerCase();
  const filteredSpecies = React.useMemo(() => {
    if (!normalizedSpeciesQuery) return ALL_SPECIES_OPTIONS;
    const hits = ALL_SPECIES_OPTIONS.filter(
      (opt) =>
        opt.label.toLowerCase().includes(normalizedSpeciesQuery) ||
        opt.key.toLowerCase().includes(normalizedSpeciesQuery)
    );
    return hits.length ? hits : [OTHER_SPECIES_OPTION];
  }, [normalizedSpeciesQuery]);

  React.useEffect(() => {
    if (!speciesModalVisible) {
      setSpeciesQuery('');
    }
  }, [speciesModalVisible]);

  React.useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        await ensureGuestSession();
        const { items } = await petsApi.listPets({ limit: 100 }).catch(() => ({ items: [] }));
        if (cancelled) return;
        setPets(items || []);
        if (paramPetId) {
          const match = (items || []).find((p: any) => p.id === paramPetId);
          if (match) {
            setSelectedPetId(paramPetId);
            setName(match.name);
            setSpecies(resolveSpeciesKey(match.species));
          }
        }
      } catch {
        // ignore
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [paramPetId]);

  React.useEffect(() => {
    if (selectedPet) {
      setName(selectedPet.name);
      setSpecies(resolveSpeciesKey(selectedPet.species));
    }
  }, [selectedPet]);

  const handleViewLegalDoc = React.useCallback(
    (docId?: string) => {
      const resolved = docId || filteredDocuments[0]?.id || null;
      if (!resolved) return;
      setLegalModalDoc(resolved);
      setLegalModalVisible(true);
    },
    [filteredDocuments]
  );

  const handlePickPhoto = React.useCallback(async () => {
    const result = await ImagePicker.launchImageLibraryAsync({
      allowsEditing: false,
      quality: 0.92,
      mediaTypes: ImagePicker.MediaTypeOptions.Images,
    });
    if (result.canceled || !result.assets?.[0]) {
      return;
    }

    setPhotoLoading(true);

    try {
      const asset = result.assets[0];
      const mime = asset.mimeType || asset.type || 'image/jpeg';
      const size = asset.fileSize || 0;
      const looksHeic = isHeicLike(asset.fileName) || isHeicLike(mime) || isHeicLike(asset.uri);

      if (looksHeic) {
        try {
          const converted = await convertHeicWithHeic2Any(asset.uri);
          const optimized = await optimizeImage(
            converted.uri,
            converted.width || asset.width || 0,
            converted.height || asset.height || 0,
            converted.mime,
            converted.size || size
          );
          setPhoto({
            uri: optimized.uri,
            width: optimized.width,
            height: optimized.height,
            mime: optimized.mime,
            size: optimized.size,
            name: (asset.fileName || 'photo').replace(/\.heic$/i, '.jpg'),
          });
          return;
        } catch (err) {
          // fall through to manipulator
        }
        try {
          const converted = await convertHeicToJpeg(asset.uri);
          const optimized = await optimizeImage(
            converted.uri,
            converted.width || asset.width || 0,
            converted.height || asset.height || 0,
            converted.mime,
            converted.size || size
          );
          setPhoto({
            uri: optimized.uri,
            width: optimized.width,
            height: optimized.height,
            mime: optimized.mime,
            size: optimized.size,
            name: (asset.fileName || 'photo').replace(/\.heic$/i, '.jpg'),
          });
          return;
        } catch (err) {
          Alert.alert(
            'HEIC not supported on this browser',
            'Please upload a JPG or PNG. (Mobile handles HEIC automatically.)'
          );
          return;
        }
      }

      // Optimize non-HEIC images (JPG/PNG)
      const optimized = await optimizeImage(
        asset.uri,
        asset.width || 0,
        asset.height || 0,
        mime,
        size
      );

      setPhoto({
        uri: optimized.uri,
        width: optimized.width,
        height: optimized.height,
        mime: optimized.mime,
        size: optimized.size,
        name: asset.fileName || null,
      });
    } finally {
      setPhotoLoading(false);
    }
  }, []);

  const startJob = React.useCallback(async (acceptance: ReturnType<typeof getContentIpAcceptance>) => {
    try {
      if (!photo) {
        throw new Error('Missing photo');
      }
      const blobResponse = await fetch(photo.uri);
      const uploadBlob = await blobResponse.blob();
      const blobType = photo.mime || uploadBlob.type || 'image/jpeg';
      const blobSize = photo.size || uploadBlob.size || 0;

      const sas = await getUploadSas(blobType, blobSize);
      const putRes = await fetch(sas.putUrl, {
        method: 'PUT',
        headers: {
          'x-ms-blob-type': 'BlockBlob',
          'Content-Type': blobType,
        },
        body: uploadBlob,
      });
      if (!putRes.ok && putRes.status !== 201) {
        throw new Error(`Upload failed (HTTP ${putRes.status})`);
      }

      const effectiveSpecies = currentSpeciesOption.label;
      const petName = name.trim() || 'My Pet';
      const petId = selectedPetId !== 'NEW' ? selectedPetId : uuidv4();
      const basePrompt = buildCartoonizerBasePrompt({
        mode: 'photo',
        petName,
        species: effectiveSpecies,
      });

      const { jobId } = await createCartoonizeJob(petId, sas.blobName, 'default', petName, {
        basePrompt,
        species: effectiveSpecies,
        contentIpAcceptance: acceptance || undefined,
      });

      const { accountId } = await ensureGuestSession();

      router.push({
        pathname: '/pets/preview',
        params: {
          jobId,
          name: petName,
          species: effectiveSpecies,
          petId,
          srcBlobName: sas.blobName,
          accountId,
        },
      });
    } catch (err: any) {
      throw err;
    }
  }, [photo, currentSpeciesOption, name, router, selectedPetId]);

  const handleCreate = React.useCallback(async () => {
    if (!photo) {
      Alert.alert('Add a photo', 'Pick a pet photo to cartoonize.');
      return;
    }

    if (!legalReady) {
      Alert.alert('Almost there', 'Please wait for the legal terms to load.');
      return;
    }

    setBusy(true);
    try {
      await ensureGuestSession();

      if (pendingIds.length) {
        const res = await acceptDocs({ documentIds: pendingIds });
        const resolvedDocs = res.documents ?? documents;
        const resolvedAcceptance =
          getContentIpAcceptance(resolvedDocs) || contentIpAcceptance;
        await startJob(resolvedAcceptance);
        return;
      }

      await startJob(contentIpAcceptance);
    } catch (err: any) {
      Alert.alert('Unable to start cartoonizer', err?.message || 'Please try again.');
    } finally {
      setBusy(false);
    }
  }, [
    photo,
    legalReady,
    pendingIds,
    acceptDocs,
    contentIpAcceptance,
    documents,
    startJob,
  ]);

  return (
    <ScrollView contentContainerStyle={[styles.wrap, isNarrowLayout && styles.wrapNarrow]}>
      <Text style={[styles.title, isNarrowLayout && styles.titleNarrow]}>Cartoonify a new pet</Text>
      <Text style={[styles.subtitle, isNarrowLayout && styles.subtitleNarrow]}>Upload a clear photo, name your pet, and we'll start the conversion process.</Text>
      <View style={[styles.formRow, isWideLayout && styles.formRowWide]}>
        <TouchableOpacity
          style={[styles.photoPicker, !isWideLayout && styles.photoPickerSquare, isWideLayout && styles.photoPickerWide]}
          onPress={handlePickPhoto}
          disabled={photoLoading}
        >
          {photoLoading ? (
            <View style={styles.photoLoadingContainer}>
              <ActivityIndicator size="large" color={Colors.primary} />
              <Text style={styles.photoLoadingText}>Uploading...</Text>
            </View>
          ) : photo ? (
            <Image source={{ uri: photo.uri }} style={styles.photo} resizeMode="cover" />
          ) : (
            <Text style={styles.photoPlaceholder}>Tap to choose a pet photo</Text>
          )}
        </TouchableOpacity>

        <View style={[styles.formColumn, isWideLayout && styles.formColumnWide]}>
          <View style={styles.field}>
            <View style={styles.labelRow}>
              <View style={styles.labelWithTooltip}>
                <Text style={styles.label}>Attach to pet</Text>
                {isNarrowLayout && (
                  <TouchableOpacity
                    onPress={() => setTooltipText('Use an existing pet or create a new one')}
                    style={styles.tooltipButton}
                    hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                  >
                    <Text style={styles.tooltipIcon}>ⓘ</Text>
                  </TouchableOpacity>
                )}
              </View>
              {!isNarrowLayout && <Text style={styles.labelHint}>Use an existing pet or create a new one</Text>}
            </View>
            <TouchableOpacity style={styles.selector} onPress={() => setPetSelectorVisible(true)} disabled={busy}>
              <View style={styles.selectorValue}>
                <Text style={styles.selectorEmoji}>🐾</Text>
                <Text style={styles.selectorText}>
                  {selectedPet ? selectedPet.name : 'Create a new pet'}
                </Text>
              </View>
              <Text style={styles.selectorChange}>Change</Text>
            </TouchableOpacity>
          </View>

          <View style={styles.field}>
            <View style={styles.labelWithTooltip}>
              <Text style={styles.label}>Pet name</Text>
              {isNarrowLayout && (
                <TouchableOpacity
                  onPress={() => setTooltipText('Give your pet a name')}
                  style={styles.tooltipButton}
                  hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                >
                  <Text style={styles.tooltipIcon}>ⓘ</Text>
                </TouchableOpacity>
              )}
            </View>
            <TextInput
              placeholder=""
              style={styles.input}
              value={name}
              onChangeText={setName}
              placeholderTextColor={Colors.dim}
              editable={!nameLocked && !busy}
            />
          </View>

          <View style={styles.field}>
            <View style={styles.labelRow}>
              <View style={styles.labelWithTooltip}>
                <Text style={styles.label}>Species</Text>
                {isNarrowLayout && (
                  <TouchableOpacity
                    onPress={() => setTooltipText('Search for your pet type')}
                    style={styles.tooltipButton}
                    hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                  >
                    <Text style={styles.tooltipIcon}>ⓘ</Text>
                  </TouchableOpacity>
                )}
              </View>
              {!isNarrowLayout && <Text style={styles.labelHint}>Search for your pet type</Text>}
            </View>
            <TouchableOpacity
              style={styles.selector}
              onPress={() => setSpeciesModalVisible(true)}
              disabled={nameLocked}
            >
              <View style={styles.selectorValue}>
                <Text style={styles.selectorEmoji}>{currentSpeciesOption.emoji}</Text>
                <Text style={styles.selectorText}>{currentSpeciesOption.label}</Text>
              </View>
              <Text style={[styles.selectorChange, nameLocked && { color: Colors.dim }]}>Change</Text>
            </TouchableOpacity>
          </View>

          <Text style={styles.legalNotice}>
            By clicking Generate Cartoon you accept the Terms of Use, the Content & IP Rules, and the Privacy Policy.{' '}
            <Text style={styles.legalLink} onPress={() => handleViewLegalDoc('terms-of-use')}>
              View terms
            </Text>
          </Text>
          <Text style={styles.legalReminder}>
            Please keep logos, copyrighted material, and art belonging to others out of your creations.
          </Text>
          <View style={[styles.buttonRow, isNarrowLayout && styles.buttonRowNarrow]}>
            <TouchableOpacity
              style={[styles.primary, !isNarrowLayout && styles.primaryWide, generationBlockedReason && { opacity: 0.6 }]}
              onPress={handleCreate}
              disabled={!!generationBlockedReason}
            >
              {busy ? <ActivityIndicator color="#fff" /> : <Text style={styles.primaryText}>Generate Cartoon</Text>}
            </TouchableOpacity>

            <TouchableOpacity style={[styles.secondary, !isNarrowLayout && styles.secondaryWide, isNarrowLayout && styles.secondaryNarrow]} onPress={() => router.push('/pets')} disabled={busy}>
              <Text style={styles.secondaryText}>Back to Pets</Text>
            </TouchableOpacity>
          </View>
        </View>
      </View>

      <Modal
        transparent
        visible={speciesModalVisible}
        animationType="fade"
        onRequestClose={() => setSpeciesModalVisible(false)}
      >
        <View style={styles.modalOverlay}>
          <TouchableOpacity style={styles.modalBackdrop} activeOpacity={1} onPress={() => setSpeciesModalVisible(false)} />
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>Select Species</Text>
            <TextInput
              value={speciesQuery}
              onChangeText={setSpeciesQuery}
              placeholder="Search species…"
              placeholderTextColor={Colors.dim}
              style={styles.searchInput}
              autoCapitalize="words"
            />
            <ScrollView style={styles.speciesList} contentContainerStyle={styles.speciesListContent}>
              {filteredSpecies.map((opt) => {
                const isSelected = opt.key.toLowerCase() === currentSpeciesOption.key.toLowerCase();
                return (
                  <TouchableOpacity
                    key={opt.key}
                    style={[styles.speciesOption, isSelected && styles.speciesOptionSelected]}
                    onPress={() => {
                      setSpecies(opt.key);
                      setSpeciesModalVisible(false);
                      setSpeciesQuery('');
                    }}
                  >
                    <View style={styles.speciesOptionInfo}>
                      <Text style={styles.speciesOptionEmoji}>{opt.emoji}</Text>
                      <Text style={styles.speciesOptionLabel}>{opt.label}</Text>
                    </View>
                    {isSelected ? <Text style={styles.speciesOptionSelectedText}>Selected</Text> : null}
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
            <TouchableOpacity style={styles.modalClose} onPress={() => setSpeciesModalVisible(false)}>
              <Text style={styles.modalCloseText}>Close</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      <Modal transparent visible={petSelectorVisible} animationType="fade" onRequestClose={() => setPetSelectorVisible(false)}>
        <View style={styles.modalOverlay}>
          <TouchableOpacity style={styles.modalBackdrop} activeOpacity={1} onPress={() => setPetSelectorVisible(false)} />
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>Choose pet</Text>
            <ScrollView style={{ maxHeight: 300 }}>
              <TouchableOpacity
                style={[styles.selectorOption, selectedPetId === 'NEW' && styles.selectorOptionSelected]}
                onPress={() => {
                  setSelectedPetId('NEW');
                  setPetSelectorVisible(false);
                }}
              >
                <Text style={styles.selectorOptionText}>Create a new pet</Text>
              </TouchableOpacity>
              {pets.map((p) => (
                <TouchableOpacity
                  key={p.id}
                  style={[styles.selectorOption, selectedPetId === p.id && styles.selectorOptionSelected]}
                  onPress={() => {
                    setSelectedPetId(p.id);
                    setPetSelectorVisible(false);
                  }}
                >
                  <Text style={styles.selectorOptionText}>{p.name}</Text>
                  <Text style={styles.selectorOptionSub}>{p.species}</Text>
                </TouchableOpacity>
              ))}
            </ScrollView>
            <TouchableOpacity style={styles.modalClose} onPress={() => setPetSelectorVisible(false)}>
              <Text style={styles.modalCloseText}>Close</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      <LegalDocumentModal
        visible={legalModalVisible}
        documents={filteredDocuments}
        activeDocumentId={legalModalDoc}
        onSelectDocument={(id) => setLegalModalDoc(id)}
        onDismiss={() => setLegalModalVisible(false)}
      />

      <Tooltip
        text={tooltipText || ''}
        visible={!!tooltipText}
        onDismiss={() => setTooltipText(null)}
      />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  wrap: {
    backgroundColor: '#fff',
    borderRadius: 24,
    padding: 32,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: '#e5e7eb',
    gap: 20,
    width: '100%',
    maxWidth: 1200,
    alignSelf: 'center',
  },
  wrapNarrow: {
    padding: 20,
    gap: 16,
  },
  title: {
    fontSize: 32,
    fontWeight: '800',
    color: Colors.text,
  },
  titleNarrow: {
    fontSize: 24,
  },
  subtitle: {
    color: Colors.dim,
  },
  subtitleNarrow: {
    fontSize: 14,
  },
  labelWithTooltip: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 4,
  },
  tooltipButton: {
    paddingHorizontal: 4,
    paddingVertical: 2,
  },
  tooltipIcon: {
    fontSize: 14,
    color: Colors.primary,
  },
  labelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 4,
  },
  labelHint: {
    color: Colors.dim,
    fontSize: 12,
  },
  formRow: {
    width: '100%',
    flexDirection: 'column',
    gap: 24,
  },
  formRowWide: {
    flexDirection: 'row',
    alignItems: 'flex-start',
  },
  formColumn: {
    width: '100%',
    flex: 1,
    gap: 16,
  },
  formColumnWide: {
    paddingLeft: 32,
  },
  photoPicker: {
    width: '100%',
    minHeight: 360,
    borderRadius: 24,
    borderWidth: 1,
    borderColor: '#e5e7eb',
    backgroundColor: '#f8fafc',
    alignItems: 'center',
    justifyContent: 'center',
  },
  photoPickerSquare: {
    aspectRatio: 1,
  },
  photoPickerWide: {
    flex: 1,
    maxWidth: 520,
    minHeight: 520,
  },
  photo: {
    width: '100%',
    height: '100%',
    flex: 1,
    borderRadius: 24,
  },
  photoPlaceholder: {
    color: Colors.dim,
    fontWeight: '600',
  },
  photoLoadingContainer: {
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
  },
  photoLoadingText: {
    color: Colors.dim,
    fontWeight: '600',
    fontSize: 14,
  },
  field: {
    width: '100%',
  },
  label: {
    fontWeight: '700',
    marginBottom: 6,
    color: Colors.text,
  },
  selectorOption: {
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderRadius: 10,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: '#e5e7eb',
    marginBottom: 8,
    backgroundColor: '#fff',
  },
  selectorOptionSelected: {
    borderColor: Colors.primary,
    backgroundColor: '#f4f7ff',
  },
  selectorOptionText: {
    fontWeight: '700',
    color: Colors.text,
  },
  selectorOptionSub: {
    color: Colors.dim,
  },
  input: {
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: 14,
    padding: 12,
    color: Colors.text,
  },
  selector: {
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: 14,
    padding: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#fff',
  },
  selectorValue: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  selectorEmoji: {
    fontSize: 22,
  },
  selectorText: {
    fontWeight: '700',
    color: Colors.text,
  },
  selectorChange: {
    color: Colors.primary,
    fontWeight: '700',
  },
  legalCard: {
    borderRadius: 16,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: '#e5e7eb',
    padding: 16,
  },
  legalNotice: {
    color: Colors.dim,
    fontSize: 12,
    textAlign: 'center',
  },
  legalLink: {
    color: Colors.primary,
    fontWeight: '700',
    textDecorationLine: 'underline',
  },
  legalReminder: {
    color: Colors.dim,
    fontSize: 12,
    textAlign: 'center',
  },
  buttonRow: {
    flexDirection: 'row',
    gap: 12,
    width: '100%',
  },
  buttonRowNarrow: {
    flexDirection: 'column',
  },
  primary: {
    backgroundColor: Colors.primary,
    paddingVertical: 14,
    paddingHorizontal: 28,
    borderRadius: 999,
    alignItems: 'center',
    width: '100%',
  },
  primaryWide: {
    flex: 2,
    width: 'auto',
  },
  primaryText: {
    color: '#fff',
    fontWeight: '700',
  },
  secondary: {
    paddingVertical: 12,
    paddingHorizontal: 24,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: Colors.primary,
    alignSelf: 'flex-start',
    alignItems: 'center',
  },
  secondaryWide: {
    flex: 1,
    alignSelf: 'stretch',
  },
  secondaryNarrow: {
    width: '100%',
    alignSelf: 'stretch',
  },
  secondaryText: {
    color: Colors.primary,
    fontWeight: '700',
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.35)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 16,
  },
  modalBackdrop: {
    ...StyleSheet.absoluteFillObject,
  },
  modalCard: {
    width: '100%',
    maxWidth: 520,
    backgroundColor: '#fff',
    borderRadius: 16,
    padding: 20,
    gap: 12,
  },
  modalTitle: {
    fontSize: 18,
    fontWeight: '800',
    color: Colors.text,
  },
  searchInput: {
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: 12,
    padding: 12,
    color: Colors.text,
  },
  speciesList: {
    maxHeight: 320,
  },
  speciesListContent: {
    gap: 8,
  },
  speciesOption: {
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: 12,
    padding: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  speciesOptionSelected: {
    borderColor: Colors.primary,
    backgroundColor: '#f8fafc',
  },
  speciesOptionInfo: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  speciesOptionEmoji: {
    fontSize: 22,
  },
  speciesOptionLabel: {
    fontWeight: '700',
    color: Colors.text,
  },
  speciesOptionSelectedText: {
    color: Colors.primary,
    fontWeight: '700',
  },
  modalClose: {
    alignSelf: 'flex-end',
    paddingVertical: 8,
    paddingHorizontal: 12,
  },
  modalCloseText: {
    color: Colors.primary,
    fontWeight: '700',
  },
});
