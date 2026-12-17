import * as React from 'react';
import { useMemo, useState, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  Image,
  TextInput,
  Modal,
  Platform,
  Alert,
  ScrollView,
  KeyboardAvoidingView,
  TouchableWithoutFeedback,
} from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import * as ImageManipulator from 'expo-image-manipulator';
import { File } from 'expo-file-system';
import { fetch as expoFetch } from 'expo/fetch';
import { useRouter, useLocalSearchParams } from 'expo-router';
import 'react-native-get-random-values';
import { v4 as uuidv4 } from 'uuid';
import { Ionicons } from '@expo/vector-icons';
import { createCartoonizeJob, getUploadSas } from '@/lib/api.extra';
import { buildCartoonizerBasePrompt } from '@/lib/prompts';
import { ensureGuestSession } from '@/lib/session';
import {
  ALL_SPECIES_OPTIONS,
  OTHER_SPECIES_OPTION,
  DEFAULT_SPECIES_KEY,
  resolveSpeciesKey,
} from '@/lib/species';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ScreenHeader } from '@/ui/ScreenHeader';
import { ScreenFooter } from '@/ui/ScreenFooter';
import { Colors } from '@/ui/colors';
import { listPets } from '@/lib/petsApi'; // uses req() anon id resolution
import { isDocumentAccepted, getContentIpAcceptance } from '@/lib/legalHelpers';
import { useLegalDocuments } from '@/hooks/useLegalDocuments';
import { LegalDocumentModal } from '@/ui/LegalDocumentModal';

type Photo = {
  uri: string;
  width: number;
  height: number;
  mime: string;
  size: number;
};

// minimal shape for the picker; aligns with your API list
type PetListItem = {
  id: string;
  name: string;
  species: string;
  thumbnailImageUrl?: string;
};

export default function NewPet() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { petId: paramPetIdRaw } = useLocalSearchParams<{ petId?: string }>();
  const paramPetId = typeof paramPetIdRaw === 'string' && paramPetIdRaw.trim() ? paramPetIdRaw : undefined;
  const handleGoBack = useCallback(() => {
    if (router.canGoBack && router.canGoBack()) {
      router.back();
    } else {
      router.replace('/(tabs)/pets');
    }
  }, [router]);

  const [name, setName] = useState('');
  const [species, setSpecies] = useState(DEFAULT_SPECIES_KEY);
  const [photo, setPhoto] = useState<Photo | null>(null);
  const [menu, setMenu] = useState(false);
  const [petMenu, setPetMenu] = useState(false);
  const [busy, setBusy] = useState(false);
  const {
    documents: legalDocuments,
    loading: legalLoading,
    error: legalError,
    accept: acceptLegalDocuments,
  } = useLegalDocuments();
  const filteredLegalDocs = React.useMemo(
    () => legalDocuments.filter((doc) => doc.id !== 'cookies-notice'),
    [legalDocuments]
  );
  const [legalModalVisible, setLegalModalVisible] = useState(false);
  const [legalModalDoc, setLegalModalDoc] = useState<string | null>(null);

  const handleViewLegalDoc = useCallback(
    (docId?: string) => {
      const resolved = docId || filteredLegalDocs[0]?.id || null;
      if (!resolved) return;
      setLegalModalDoc(resolved);
      setLegalModalVisible(true);
    },
    [filteredLegalDocs]
  );

  const [pets, setPets] = useState<PetListItem[]>([]);
  const [selectedPetId, setSelectedPetId] = useState<string | 'NEW' | null>(paramPetId ? paramPetId : 'NEW');
  const [selectedPet, setSelectedPet] = useState<PetListItem | null>(null);
  const [speciesModalOpen, setSpeciesModalOpen] = useState(false);
  const [speciesQuery, setSpeciesQuery] = useState('');

  const currentSpeciesOption = useMemo(() => {
    const key = resolveSpeciesKey(species);
    return ALL_SPECIES_OPTIONS.find((opt) => opt.key === key) || OTHER_SPECIES_OPTION;
  }, [species]);

  const normalizedSpeciesQuery = speciesQuery.trim().toLowerCase();
  const filteredSpecies = useMemo(() => {
    if (!normalizedSpeciesQuery) return ALL_SPECIES_OPTIONS;
    const hits = ALL_SPECIES_OPTIONS.filter((opt) =>
      opt.label.toLowerCase().includes(normalizedSpeciesQuery) ||
      opt.key.toLowerCase().includes(normalizedSpeciesQuery)
    );
    return hits.length ? hits : [OTHER_SPECIES_OPTION];
  }, [normalizedSpeciesQuery]);

  const noDirectSpeciesMatch = normalizedSpeciesQuery.length > 0
    && filteredSpecies.length === 1
    && filteredSpecies[0].key === OTHER_SPECIES_OPTION.key
    && normalizedSpeciesQuery !== OTHER_SPECIES_OPTION.key.toLowerCase()
    && normalizedSpeciesQuery !== OTHER_SPECIES_OPTION.label.toLowerCase();

  const selectionLocked = !!paramPetId; // lock the selector when petId is provided via param
  const lockedFields = !!(paramPetId || (selectedPetId && selectedPetId !== 'NEW'));

  const pendingLegalDocs = React.useMemo(
    () => filteredLegalDocs.filter((doc) => !isDocumentAccepted(doc)),
    [filteredLegalDocs]
  );
  const contentIpAcceptance = React.useMemo(
    () => getContentIpAcceptance(legalDocuments),
    [legalDocuments]
  );
  const legalReady = !legalLoading && !legalError;
  const canGenerate =
    !!photo &&
    !busy &&
    legalReady;

  useEffect(() => {
    if (!speciesModalOpen) setSpeciesQuery('');
  }, [speciesModalOpen]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        // ensure guest session exists before hitting account-scoped APIs
        await ensureGuestSession();
        const { items } = await listPets({ limit: 100 }).catch(() => ({ items: [] }));
        if (cancelled) return;
        setPets(items || []);
        // hydrate selection if paramPetId present
        if (paramPetId) {
          const p = (items || []).find(x => x.id === paramPetId) || null;
          setSelectedPetId(paramPetId);
          setSelectedPet(p);
          if (p) {
            setName(p.name);
            setSpecies(resolveSpeciesKey(p.species));
          }
        }
      } catch {
        // ignore list failures (the "Add New" path still works)
      }
    })();
    return () => { cancelled = true; };
  }, [paramPetId]);

  // keep name/species in sync when selecting a pet from the dropdown
  useEffect(() => {
    if (selectedPetId && selectedPetId !== 'NEW') {
      const p = pets.find(x => x.id === selectedPetId) || null;
      setSelectedPet(p);
      if (p) {
        setName(p.name);
        setSpecies(resolveSpeciesKey(p.species));
      }
    } else {
      setSelectedPet(null);
      // do not reset user's typed name/species when toggling back to New—leave as-is
    }
  }, [selectedPetId, pets]);

  function isHeicLike(nameOrMime?: string | null): boolean {
    const s = (nameOrMime ?? '').toLowerCase();
    if (!s) return false;
    return (
      s.includes('image/heic') ||
      s.includes('image/heif') ||
      s.endsWith('.heic') ||
      s.endsWith('.heif')
    );
  }
  
  async function ensureJpegFromUri(uri: string) {
    // Create a fresh JPEG file in cache; returns its URI/size/type
    const res = await ImageManipulator.manipulateAsync(
      uri,
      [], // no transforms, just re-encode
      { format: ImageManipulator.SaveFormat.JPEG, compress: 0.92 }
    );
    const f2 = new File(res.uri);
    return { uri: f2.uri, width: res.width, height: res.height, mime: f2.type || 'image/jpeg', size: f2.size ?? 0 };
  }

  const pickFromLibrary = async () => {
    try {
      const res = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        quality: 0.92,
        selectionLimit: 1,
      });
      if (res.canceled || !res.assets?.[0]) return;

      const a = res.assets[0];
      const f = new File(a.uri);
      const looksHeic = isHeicLike(a.fileName) || isHeicLike(f.type) || isHeicLike(f.uri);
      const p = looksHeic
        ? await ensureJpegFromUri(a.uri)
        : {
            uri: f.uri,
            width: a.width ?? 0,
            height: a.height ?? 0,
            mime: f.type || guessMime(a.fileName || f.uri),
            size: f.size ?? a.fileSize ?? 0,
          };
      setPhoto(p);
      setMenu(false);
    } catch (e: any) {
      Alert.alert('Error', e?.message || String(e));
    }
  };

  const takePhoto = async () => {
    try {
      const perm = await ImagePicker.requestCameraPermissionsAsync();
      if (perm.status !== 'granted') {
        Alert.alert('Camera needed', 'Please grant camera permission to take a photo.');
        return;
      }
      const res = await ImagePicker.launchCameraAsync({ quality: 0.9 });
      if (res.canceled || !res.assets?.[0]) return;
      const a = res.assets[0];
      const f = new File(a.uri);
      const looksHeic = isHeicLike(a.fileName) || isHeicLike(f.type) || isHeicLike(f.uri);
      const p = looksHeic
        ? await ensureJpegFromUri(a.uri)
        : {
            uri: f.uri,
            width: a.width ?? 0,
            height: a.height ?? 0,
            mime: f.type || guessMime(a.fileName || f.uri),
            size: f.size ?? a.fileSize ?? 0,
          };
      setPhoto(p);
      setMenu(false);
    } catch (e: any) {
      Alert.alert('Error', e?.message || String(e));
    }
  };

  const onGenerate = async () => {
    try {
      if (!photo) return;
      setBusy(true);

      if (!legalReady) {
        Alert.alert('Almost there', 'Please wait for the legal terms to load.');
        return;
      }

      let resolvedDocuments = legalDocuments;
      const docsNeedingConsent = pendingLegalDocs;
      if (docsNeedingConsent.length) {
        try {
          const res = await acceptLegalDocuments({
            documentIds: docsNeedingConsent.map((doc) => doc.id),
          });
          resolvedDocuments = res.documents || resolvedDocuments;
        } catch (err: any) {
          Alert.alert('Unable to record agreement', err?.message || 'Please try again.');
          return;
        }
      }
      const resolvedAcceptance =
        getContentIpAcceptance(resolvedDocuments) || contentIpAcceptance;

      // If user picked an existing pet or paramPetId exists, reuse that id; otherwise create a new one.
      const effectivePetId =
        paramPetId ||
        (selectedPetId && selectedPetId !== 'NEW' ? selectedPetId : uuidv4());

      const finalName = selectedPet?.name || name;
      const finalSpecies = selectedPet?.species || currentSpeciesOption.label;

      const sas = await getUploadSas(photo.mime, photo.size);

      const bodyFile = new File(photo.uri);
      const putRes = await expoFetch(sas.putUrl, {
        method: 'PUT',
        headers: {
          'x-ms-blob-type': 'BlockBlob',
          'Content-Type': bodyFile.type || photo.mime || 'application/octet-stream',
        },
        body: bodyFile,
      });
      if (!putRes.ok && putRes.status !== 201) {
        Alert.alert('Upload failed', `Status ${putRes.status}`);
        setBusy(false);
        return;
      }

      // Include name for job label (unchanged behavior), but ensure we pass the effective petId.
      const basePrompt = buildCartoonizerBasePrompt({
        mode: 'photo',
        petName: finalName,
        species: finalSpecies,
      });
      const { jobId } = await createCartoonizeJob(
        effectivePetId,
        sas.blobName,
        'default',
        finalName,
        {
          basePrompt,
          species: currentSpeciesOption.label,
          contentIpAcceptance: resolvedAcceptance,
        }
      );
      const { accountId } = await ensureGuestSession();

      router.push({
        pathname: '/(tabs)/pets/preview',
        params: {
          name: finalName,
          jobId,
          accountId,
          species: finalSpecies,
          petId: effectivePetId,
          srcBlobName: sas.blobName,
        },
      });
    } catch (e: any) {
      Alert.alert('Error', e.message ?? String(e));
    } finally {
      setBusy(false);
    }
  };

  const placeholder = useMemo(() => {
    if (!photo) return 'Tap to add a pet photo…';
    return 'Looks great! Add name/species and tap Generate.';
  }, [photo]);

  // UI helpers
  const selectedLabel =
    selectedPetId === 'NEW'
      ? 'Add New'
      : (selectedPet?.name ? `${selectedPet.name}` : 'Select a pet');
  const bottomInset = Math.max(insets.bottom, 12);

  return (
    <View style={[styles.screen, { paddingBottom: bottomInset }]}>
      <ScreenHeader title="Add Details" onBack={handleGoBack} />

      <ScrollView
        style={styles.scroll}
        contentContainerStyle={[styles.content, { paddingBottom: bottomInset + 24 }]}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        {/* Photo */}
        <TouchableOpacity style={styles.photoCard} onPress={() => setMenu(true)} activeOpacity={0.9}>
          {photo ? (
            <Image source={{ uri: photo.uri }} style={styles.photo} resizeMode="contain" />
          ) : (
            <View style={styles.photoEmpty}>
              <View style={styles.photoCircle}>
                <Ionicons name="camera-outline" size={28} color={Colors.dim} />
              </View>
              <Text style={styles.photoPrompt}>Add Photo</Text>
              <Text style={styles.photoHelp}>{placeholder}</Text>
            </View>
          )}
        </TouchableOpacity>

        {/* Pet selector */}
        <View style={styles.fieldRow}>
          <Text style={styles.label}>Pet</Text>
          <TouchableOpacity
            onPress={() => !selectionLocked && setPetMenu(true)}
            activeOpacity={selectionLocked ? 1 : 0.7}
            style={[
              styles.selector,
              selectionLocked && styles.disabledField,
            ]}
          >
            <Text style={[styles.selectorText, selectionLocked && styles.disabledFieldText]}>
              {selectedLabel}
            </Text>
            {!selectionLocked && <Ionicons name="chevron-down" size={18} color={Colors.dim} />}
          </TouchableOpacity>
        </View>

        {/* Name */}
        <View style={styles.fieldRow}>
          <Text style={styles.label}>Name</Text>
          <TextInput
            value={name}
            onChangeText={!lockedFields ? setName : undefined}
            editable={!lockedFields}
            selectTextOnFocus={!lockedFields}
            placeholder="Your pet’s name"
            placeholderTextColor={Colors.placeholder}
            style={[styles.input, lockedFields && styles.disabledField]}
            autoCapitalize="words"
          />
        </View>

        {/* Species */}
        <View style={styles.fieldRow}>
          <Text style={styles.label}>Species</Text>
          <TouchableOpacity
            onPress={() => { if (!lockedFields) setSpeciesModalOpen(true); }}
            activeOpacity={lockedFields ? 1 : 0.7}
            style={[
              styles.selector,
              styles.speciesSelector,
              lockedFields && styles.disabledField,
            ]}
          >
            <View style={styles.speciesValue}>
              <Text style={styles.speciesEmoji}>{currentSpeciesOption.emoji}</Text>
              <Text style={[styles.selectorText, lockedFields && styles.disabledFieldText]}>
                {currentSpeciesOption.label}
              </Text>
            </View>
            {!lockedFields && <Ionicons name="chevron-down" size={18} color={Colors.dim} />}
          </TouchableOpacity>
        </View>

        {/* Generate */}
        <Text style={styles.legalNotice}>
          By clicking Generate Cartoon you accept the Terms of Use, the Content & IP Rules, and the Privacy Policy.{' '}
          <Text style={styles.legalLink} onPress={() => handleViewLegalDoc('terms-of-use')}>
            View terms
          </Text>
        </Text>
        <Text style={styles.legalReminder}>
          Please keep logos, copyrighted material, and art belonging to others out of your creations.
        </Text>
        <TouchableOpacity
          onPress={onGenerate}
          disabled={!canGenerate}
          style={[styles.primaryBtn, !canGenerate && { opacity: 0.5 }]}
        >
          <Text style={styles.primaryBtnText}>{busy ? 'Generating…' : 'Generate Cartoon'}</Text>
        </TouchableOpacity>
      </ScrollView>

      {/* Bottom sheet: photo source */}
      <Modal transparent visible={menu} animationType="fade" onRequestClose={() => setMenu(false)}>
        <TouchableOpacity
          style={styles.modalBackdrop}
          activeOpacity={1}
          onPress={() => setMenu(false)}
        >
          <View style={styles.sheet}>
            <Text style={styles.sheetTitle}>Add a Photo</Text>
            <TouchableOpacity style={styles.sheetBtn} onPress={takePhoto}>
              <Ionicons name="camera-outline" size={20} />
              <Text style={styles.sheetBtnText}>Take a photo</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.sheetBtn} onPress={pickFromLibrary}>
              <Ionicons name="images-outline" size={20} />
              <Text style={styles.sheetBtnText}>Choose from library</Text>
            </TouchableOpacity>
          </View>
        </TouchableOpacity>
      </Modal>

      {/* Bottom sheet: species selector */}
      <Modal transparent visible={speciesModalOpen} animationType="fade" onRequestClose={() => setSpeciesModalOpen(false)}>
        <View style={styles.modalKeyboardWrapper}>
          <KeyboardAvoidingView
            behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
            keyboardVerticalOffset={Platform.OS === 'ios' ? 6 : 24}
            style={styles.modalKeyboardAvoider}
          >
            <View style={styles.modalBackdrop}>
              <TouchableWithoutFeedback onPress={() => setSpeciesModalOpen(false)}>
                <View style={styles.backdropCatch} />
              </TouchableWithoutFeedback>

              <View style={[styles.sheet, { paddingBottom: 10 + Math.max(insets.bottom, 4) }]}>
                <Text style={styles.sheetTitle}>Select Species</Text>
                <TextInput
                  value={speciesQuery}
                  onChangeText={setSpeciesQuery}
                  autoCapitalize="words"
                  placeholder="Search species…"
                  placeholderTextColor={Colors.placeholder}
                  style={styles.speciesSearch}
                />
                {noDirectSpeciesMatch && (
                  <Text style={styles.speciesSearchHint}>No direct matches found. You can use “Other” or try another search.</Text>
                )}
                <ScrollView
                  style={styles.speciesList}
                  keyboardShouldPersistTaps="handled"
                  contentContainerStyle={styles.speciesListContent}
                >
                  {filteredSpecies.map((opt) => {
                    const isSelected = opt.key.toLowerCase() === species.toLowerCase();
                    return (
                      <TouchableOpacity
                        key={opt.key}
                        style={[styles.speciesOption, isSelected && styles.speciesOptionSelected]}
                        onPress={() => {
                          setSpecies(opt.key);
                          setSpeciesModalOpen(false);
                          setSpeciesQuery('');
                        }}
                        activeOpacity={0.7}
                      >
                        <View style={styles.speciesOptionInfo}>
                          <Text style={styles.speciesOptionEmoji}>{opt.emoji}</Text>
                          <Text style={styles.speciesOptionLabel}>{opt.label}</Text>
                        </View>
                        {isSelected && <Ionicons name="checkmark" size={18} color={Colors.primary} />}
                      </TouchableOpacity>
                    );
                  })}
                </ScrollView>
              </View>
            </View>
          </KeyboardAvoidingView>
        </View>
      </Modal>

      {/* Bottom sheet: pet selector */}
      <Modal transparent visible={petMenu} animationType="fade" onRequestClose={() => setPetMenu(false)}>
        <TouchableOpacity
          style={styles.modalBackdrop}
          activeOpacity={1}
          onPress={() => setPetMenu(false)}
        >
          <View style={styles.sheet}>
            <Text style={styles.sheetTitle}>Attach To</Text>

            <TouchableOpacity
              style={styles.sheetBtn}
              onPress={() => {
                // switching to "Add New" -> unlock & clear the name
                setSelectedPetId('NEW');
                setSelectedPet(null);   // make sure no stale pet stays selected
                setName('');            // <-- clear the Name field per your request
                // (leaving species as-is; say the word if you want it reset, too)
                setPetMenu(false);
              }}
            >
              <Ionicons name="add-circle-outline" size={20} />
              <Text style={styles.sheetBtnText}>Add New</Text>
            </TouchableOpacity>

            <ScrollView style={{ maxHeight: 280 }}>
              {pets.map(p => (
                <TouchableOpacity
                  key={p.id}
                  style={styles.sheetBtn}
                  onPress={() => {
                    setSelectedPetId(p.id);
                    setPetMenu(false);
                  }}
                >
                  <Text style={styles.emoji}>{emojiForSpecies(p.species)}</Text>
                  <Text style={styles.sheetBtnText}>{p.name} • {p.species || OTHER_SPECIES_OPTION.label}</Text>
                </TouchableOpacity>
              ))}
            </ScrollView>
          </View>
        </TouchableOpacity>
      </Modal>

      <ScreenFooter />

      <LegalDocumentModal
        visible={legalModalVisible}
        documents={filteredLegalDocs}
        activeDocumentId={legalModalDoc}
        onSelectDocument={(docId) => setLegalModalDoc(docId)}
        onDismiss={() => setLegalModalVisible(false)}
      />
    </View>
  );
}

function guessMime(uri: string) {
  const u = uri.toLowerCase();
  if (u.endsWith('.png')) return 'image/png';
  if (u.endsWith('.heic') || u.endsWith('.heif')) return 'image/heic';
  return 'image/jpeg';
}

function emojiForSpecies(s?: string) {
  const key = resolveSpeciesKey(s);
  const hit = ALL_SPECIES_OPTIONS.find(x => x.key === key);
  return hit?.emoji ?? OTHER_SPECIES_OPTION.emoji;
}


const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: Colors.bg },
  scroll: { flex: 1 },
  content: { flexGrow: 1, padding: 16, gap: 16 },

  emoji: { fontSize: 20, width: 24, textAlign: 'center' },


  photoCard: {
    backgroundColor: '#fff',
    borderRadius: 16,
    overflow: 'hidden',
    height: 220,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000',
    shadowOpacity: 0.06,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 2 },
  },
  photo: { width: '100%', height: '100%', backgroundColor: '#000' },
  photoEmpty: { alignItems: 'center', gap: 8 },
  photoCircle: {
    width: 70, height: 70, borderRadius: 35, backgroundColor: '#F3F4F6',
    alignItems: 'center', justifyContent: 'center',
  },
  photoPrompt: { fontWeight: '800', fontSize: 16, color: Colors.text },
  photoHelp: { color: Colors.dim },

  fieldRow: { gap: 8 },
  label: { fontWeight: '800', color: Colors.text },
  input: {
    backgroundColor: '#fff',
    borderRadius: 12,
    paddingVertical: Platform.select({ ios: 12, android: 8 }),
    paddingHorizontal: 12,
    borderWidth: 1,
    borderColor: Colors.border,
    color: Colors.text,
  },

  // selector mimics input styling
  selector: {
    backgroundColor: '#fff',
    borderRadius: 12,
    paddingVertical: Platform.select({ ios: 12, android: 10 }),
    paddingHorizontal: 12,
    borderWidth: 1,
    borderColor: Colors.border,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  selectorText: { color: Colors.text, fontSize: 16 },

  disabledField: { backgroundColor: '#F3F4F6' },
  disabledFieldText: { color: Colors.dim },

  speciesSelector: {},
  speciesValue: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  speciesEmoji: { fontSize: 20 },
  speciesSearch: {
    backgroundColor: '#f9fafb',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: Colors.border,
    paddingHorizontal: 12,
    paddingVertical: Platform.select({ ios: 10, android: 8 }),
    color: Colors.text,
  },
  speciesSearchHint: { color: Colors.dim, fontSize: 12, marginTop: 6 },
  speciesList: { maxHeight: 320, marginTop: 12 },
  speciesOption: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderRadius: 12,
    marginBottom: 6,
  },
  speciesOptionSelected: { backgroundColor: '#EEF2FF' },
  speciesOptionInfo: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  speciesOptionEmoji: { fontSize: 22, width: 28, textAlign: 'center' },
  speciesOptionLabel: { color: Colors.text, fontSize: 16, flexShrink: 1 },

  primaryBtn: { backgroundColor: Colors.primary, paddingVertical: 14, borderRadius: 12, alignItems: 'center', marginTop: 12 },
  primaryBtnText: { color: '#fff', fontWeight: '700', fontSize: 16 },
  legalNotice: { color: Colors.dim, fontSize: 12, textAlign: 'center', marginTop: 4 },
  legalLink: { color: Colors.primary, fontWeight: '700', textDecorationLine: 'underline' },
  legalReminder: { color: Colors.dim, fontSize: 12, textAlign: 'center' },

  modalKeyboardWrapper: { flex: 1 },
  modalKeyboardAvoider: { flex: 1 },
  modalBackdrop: { flex:1, backgroundColor: 'rgba(0,0,0,0.25)', justifyContent: 'flex-end' },
  backdropCatch: { ...StyleSheet.absoluteFillObject },
  sheet: { backgroundColor: '#fff', padding: 16, borderTopLeftRadius: 16, borderTopRightRadius: 16, gap: 8 },
  sheetTitle: { fontWeight: '800', fontSize: 16, marginBottom: 8, color: Colors.text },
  sheetBtn: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 12 },
  sheetBtnText: { fontSize: 16, color: Colors.text },

  speciesListContent: { paddingBottom: 5 },
});
