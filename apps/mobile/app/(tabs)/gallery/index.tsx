// apps/mobile/app/(tabs)/gallery/index.tsx
import * as React from 'react';
import {
  View, Text, StyleSheet, FlatList, TouchableOpacity, RefreshControl,
  useWindowDimensions, Modal, Pressable, StatusBar, Alert, Dimensions, ActivityIndicator,
  TextInput, TouchableWithoutFeedback, KeyboardAvoidingView, Platform, Keyboard, KeyboardEvent,
} from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useMutation, useQueryClient, useInfiniteQuery } from '@tanstack/react-query';
import { Ionicons } from '@expo/vector-icons';
import { File, Paths } from 'expo-file-system';
import * as LegacyFileSystem from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';
import { Image as ExpoImage } from 'expo-image';
import { ScreenHeader } from '@/ui/ScreenHeader';
import { ScreenFooter, useFooterHeight } from '@/ui/ScreenFooter';
import { Colors } from '@/ui/colors';
import { getGallery, deleteGalleryAssets, createCartoonizeJob } from '@/lib/api.extra';
import { buildCartoonizerBasePrompt } from '@/lib/prompts';
import { useJobPoll } from '@/hooks/useJobPoll';
import { RemoteImage } from '@/ui/RemoteImage';
import { buildAuthHeaders } from '@/lib/session';
import { resolveApiBase } from '@/lib/api.base';
import { useLegalDocuments } from '@/hooks/useLegalDocuments';
import { LegalConsentCard } from '@/ui/LegalConsentCard';
import { LegalDocumentModal } from '@/ui/LegalDocumentModal';
import { isDocumentAccepted, getContentIpAcceptance } from '@/lib/legalHelpers';
import { IpConsentReminder } from '@/ui/IpConsentReminder';

type GalleryItem = {
  id?: string;
  petId?: string;
  petName?: string | null;
  species?: string | null;
  type?: string;
  blobName?: string;
  assetUrl?: string;
  viewUrl?: string;
  createdAt?: string;
  accountId?: string;
};

export default function GalleryScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ petId?: string }>();
  const petIdParam = typeof params.petId === 'string' ? params.petId : undefined;
  const insets = useSafeAreaInsets();
  const footerH = useFooterHeight();
  const isScoped = !!petIdParam;

  const qc = useQueryClient();
  const galleryQueryKey = React.useMemo(
    () => ['gallery', 'list', petIdParam ?? 'all'],
    [petIdParam]
  );

  const galleryQ = useInfiniteQuery({
    queryKey: galleryQueryKey,
    queryFn: async ({ pageParam }) => {
      const res = await getGallery({ petId: petIdParam ?? undefined, cursor: pageParam ?? null, limit: 40 });
      return res;
    },
    getNextPageParam: (lastPage) => lastPage.nextCursor || undefined,
    staleTime: 15_000,
    initialPageParam: null as string | null,
  });

  const items = React.useMemo<GalleryItem[]>(
    () =>
      (galleryQ.data?.pages ?? [])
        .flatMap((page: any) => {
          if (Array.isArray(page)) return page;
          if (Array.isArray(page?.items)) return page.items;
          return [];
        })
        .map(
          (it: any) =>
            ({
              ...it,
              assetUrl: it.viewUrl || it.assetUrl,
              species: it.species ?? it.petSpecies ?? null,
            }) as GalleryItem
        )
        .filter((it: GalleryItem) => !!it.assetUrl),
    [galleryQ.data]
  );

  const { width, height } = useWindowDimensions();
  const PAD_H = 16, GAP = 8, COLS = 3;
  const tileW = Math.floor((width - PAD_H * 2 - GAP * (COLS - 1)) / COLS);
  const bottomPad = footerH + 12 + insets.bottom;
 
  // ---------- Selection state ----------
  const [selectMode, setSelectMode] = React.useState(false);
  const [selected, setSelected] = React.useState<Set<string>>(new Set());
  const toggleId = (id: string) => setSelected(prev => {
    const next = new Set(prev);
    next.has(id) ? next.delete(id) : next.add(id);
    return next;
  });
  const clearSelection = () => { setSelected(new Set()); setSelectMode(false); };

  // ---------- AI edit state ----------
  const [editModalVisible, setEditModalVisible] = React.useState(false);
  const [editPrompt, setEditPrompt] = React.useState('');
  const [editTarget, setEditTarget] = React.useState<GalleryItem | null>(null);
  const [editError, setEditError] = React.useState<string | null>(null);
  const [isSubmittingEdit, setIsSubmittingEdit] = React.useState(false);
  const [editJobId, setEditJobId] = React.useState<string | null>(null);
  const { data: editJob, error: editJobPollError } = useJobPoll(editJobId ?? undefined, 1100);
  const [generatedAsset, setGeneratedAsset] = React.useState<GalleryItem | null>(null);
  const [editInFlight, setEditInFlight] = React.useState(false);
  const [pendingFocusId, setPendingFocusId] = React.useState<string | null>(null);
  const editingSourceRef = React.useRef<GalleryItem | null>(null);
  const viewerListRef = React.useRef<FlatList<GalleryItem> | null>(null);
  const [promptDismissArmed, setPromptDismissArmed] = React.useState(false);
  const [activeViewerItem, setActiveViewerItem] = React.useState<GalleryItem | null>(null);
  const currentViewerItemRef = React.useRef<GalleryItem | null>(null);
  const lastContextKeyRef = React.useRef<string | null>(null);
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
  const [legalSelections, setLegalSelections] = React.useState<Record<string, boolean>>({});
  const [legalModalVisible, setLegalModalVisible] = React.useState(false);
  const [legalModalDoc, setLegalModalDoc] = React.useState<string | null>(null);
  const [ipReminderChecked, setIpReminderChecked] = React.useState(false);
  const pendingLegalDocs = React.useMemo(
    () => filteredLegalDocs.filter((doc) => !isDocumentAccepted(doc)),
    [filteredLegalDocs]
  );
  const pendingLegalIds = React.useMemo(
    () => pendingLegalDocs.map((doc) => doc.id),
    [pendingLegalDocs]
  );
  const ipAttestationDoc = React.useMemo(
    () =>
      pendingLegalDocs.find((doc) => doc.id === 'content-ip') ||
      filteredLegalDocs.find((doc) => doc.id === 'content-ip') ||
      pendingLegalDocs[0] ||
      null,
    [pendingLegalDocs, filteredLegalDocs]
  );
  const ipAttestationText = ipAttestationDoc?.acknowledgementText;
  const contentIpAcceptance = React.useMemo(
    () => getContentIpAcceptance(legalDocuments),
    [legalDocuments]
  );
  React.useEffect(() => {
    if (editModalVisible) {
      setIpReminderChecked(false);
    }
  }, [editModalVisible, ipAttestationDoc?.version]);
  const legalReady = !legalLoading && !legalError;
  const legalSelectionsComplete = pendingLegalIds.every((id) => legalSelections[id]);
  const reminderRequired = !!ipAttestationText && pendingLegalDocs.length === 0;
  const reminderSatisfied = !reminderRequired || ipReminderChecked;
  const disableEditGenerate =
    isSubmittingEdit ||
    !legalReady ||
    (pendingLegalDocs.length > 0 && !legalSelectionsComplete) ||
    !reminderSatisfied;

  React.useEffect(() => {
    setLegalSelections((prev) => {
      const next = { ...prev };
      let changed = false;
      Object.keys(next).forEach((key) => {
        if (!pendingLegalIds.includes(key)) {
          delete next[key];
          changed = true;
        }
      });
      return changed ? next : prev;
    });
  }, [pendingLegalIds]);

  const handleLegalToggle = React.useCallback((docId: string) => {
    setLegalSelections((prev) => ({ ...prev, [docId]: !prev[docId] }));
  }, []);

  const handleViewLegalDoc = React.useCallback(
    (docId?: string) => {
      const resolved = docId || filteredLegalDocs[0]?.id || null;
      setLegalModalDoc(resolved);
      setLegalModalVisible(true);
    },
    [filteredLegalDocs]
  );

  const displayItems = React.useMemo<GalleryItem[]>(() => {
    if (!generatedAsset) return items;
    const exists = items.some((it) => {
      if (!generatedAsset) return false;
      return (
        (!!generatedAsset.id && it.id === generatedAsset.id) ||
        (!!generatedAsset.blobName && generatedAsset.blobName === it.blobName)
      );
    });
    if (exists) return items;
    return [generatedAsset, ...items];
  }, [items, generatedAsset]);

  const initialLoading = galleryQ.isPending || (galleryQ.isFetching && displayItems.length === 0);

  const prefetchGalleryItems = React.useCallback((itemsToPrefetch: GalleryItem[]) => {
    const urls = itemsToPrefetch
      .slice(0, 12)
      .map((it) => it.assetUrl || it.viewUrl)
      .filter((uri): uri is string => Boolean(uri) && !needsAuthForUri(uri));
    if (!urls.length) return;
    urls.forEach((uri) => {
      ExpoImage.prefetch(uri).catch(() => {});
    });
  }, []);

  React.useEffect(() => {
    prefetchGalleryItems(displayItems);
  }, [displayItems, prefetchGalleryItems]);

  const galleryPageCountRef = React.useRef(0);
  React.useEffect(() => {
    const pages = galleryQ.data?.pages ?? [];
    if (pages.length > galleryPageCountRef.current && pages.length > 0) {
      const lastPage = pages[pages.length - 1];
      const rawItems = Array.isArray(lastPage)
        ? lastPage
        : Array.isArray((lastPage as any)?.items)
          ? (lastPage as { items: GalleryItem[] }).items
          : [];
      if (rawItems.length) {
        prefetchGalleryItems(
          rawItems.map((it: any) => ({
            ...it,
            assetUrl: it.viewUrl || it.assetUrl,
          }))
        );
      }
    }
    galleryPageCountRef.current = pages.length;
  }, [galleryQ.data, prefetchGalleryItems]);

  const jobStatus = editJob?.status;
  const isJobComplete =
    jobStatus === 'done' || jobStatus === 'succeeded' || jobStatus === 'failed' || jobStatus === 'moderated';
  const isCartoonizing = editInFlight || (!!editJobId && !isJobComplete);

  React.useEffect(() => {
    if (!generatedAsset) return;
    const alreadyInGallery = items.some((it) => {
      if (!generatedAsset) return false;
      if (generatedAsset.id && it.id === generatedAsset.id) return true;
      if (generatedAsset.blobName && generatedAsset.blobName === it.blobName) return true;
      return false;
    });
    if (alreadyInGallery) {
      setGeneratedAsset(null);
    }
  }, [items, generatedAsset]);

  const deleteMutation = useMutation({
    mutationFn: async (ids: string[]) => {
      await deleteGalleryAssets(ids);
    },
    onSuccess: (_d, ids) => {
      // Optimistically drop from cache
      qc.setQueryData(galleryQueryKey, (prev: any) => {
        if (!prev?.pages) return prev;
        const nextPages = prev.pages.map((page: any) => {
          if (!Array.isArray(page?.items)) return page;
          return { ...page, items: page.items.filter((it: any) => !ids.includes(it.id)) };
        });
        return { ...prev, pages: nextPages };
      });
      clearSelection();
    },
    onError: (err: any) => Alert.alert('Delete failed', err?.message || 'Please try again.'),
  });

  const confirmBulkDelete = () => {
    const ids = Array.from(selected);
    if (!ids.length) return;
    Alert.alert(
      'Delete images?',
      `These ${ids.length} image(s) will be removed from your gallery.`,
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Delete', style: 'destructive', onPress: () => deleteMutation.mutate(ids) },
      ]
    );
  };

  const confirmDeleteOne = (id?: string) => {
    if (!id) return;
    Alert.alert(
      'Delete image?',
      'This image will be removed from your gallery.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: () => {
            deleteMutation.mutate([id]);
            // Close the viewer to avoid index mismatch after removal
            closeViewer();
          },
        },
      ]
    );
  };

  // Share the currently focused image in the viewer
  const shareFocused = async () => {
    const current = currentViewerItem;
    const url = current?.assetUrl || current?.viewUrl;
    if (!url) {
      Alert.alert('Nothing to share', 'This image does not have a valid URL.');
      return;
    }

    try {
      const looksPng = String(url).toLowerCase().includes('.png');
      const ext = looksPng ? '.png' : '.jpg';
      const safe = (resolvedPetName || 'pet').replace(/[^\w\-]+/g, '_');

      const outfile = new File(Paths.cache, `${safe}_${Date.now()}${ext}`);
      const headers = await buildAuthHeaders();
      const downloaded = await LegacyFileSystem.downloadAsync(String(url), outfile.uri, { headers });

      if (!(await Sharing.isAvailableAsync())) {
        Alert.alert('Sharing unavailable', 'Sharing is not available on this device.');
        return;
      }

      await Sharing.shareAsync(downloaded.uri, {
        mimeType: ext === '.png' ? 'image/png' : 'image/jpeg',
        dialogTitle: resolvedPetName ? `Share ${resolvedPetName}` : 'Share image',
      });
    } catch (err: any) {
      Alert.alert('Share failed', String(err?.message || err));
    }
  };

  const cancelEdit = React.useCallback(() => {
    if (isSubmittingEdit) return;
    setEditModalVisible(false);
    setEditTarget(null);
    setEditPrompt('');
    setEditError(null);
    setPendingFocusId(null);
    editingSourceRef.current = null;
    setPromptDismissArmed(false);
  }, [isSubmittingEdit]);

  const onEdit = React.useCallback(() => {
    const latestViewerItem = currentViewerItemRef.current;
    if (isCartoonizing) {
      Alert.alert('Please wait', 'We’re still cartoonizing your last edit.');
      return;
    }
    const item = latestViewerItem;
    if (!item) return;
    setEditTarget(item);
    setEditPrompt('');
    setEditError(null);
    setEditInFlight(false);
    setPendingFocusId(null);
    editingSourceRef.current = item;
    setPromptDismissArmed(false);
    setEditModalVisible(true);
  }, [isCartoonizing]);

  const startEditJob = React.useCallback(async () => {
    const latestViewerItem = currentViewerItemRef.current;
    const target = editTarget || editingSourceRef.current || latestViewerItem;
    if (!target) {
      setEditError('Something went wrong. Please pick another image.');
      return;
    }
    if (!target.petId || !target.blobName) {
      setEditError('This image is missing source data, so it cannot be edited.');
      return;
    }

    try {
      setIsSubmittingEdit(true);
      setEditError(null);
      setEditTarget(target); // keep snapshot of the asset being edited
      editingSourceRef.current = target;
      setEditJobId(null); // reset any prior polling loop
      setGeneratedAsset(null);
      const trimmedPrompt = editPrompt.trim();
      if (!legalReady) {
        setEditError('Please wait for the Content & IP Rules to load.');
        return;
      }
      const docsNeedingConsent = pendingLegalDocs;
      if (docsNeedingConsent.length) {
        const missing = docsNeedingConsent.filter((doc) => !legalSelections[doc.id]);
        if (missing.length) {
          setEditError('Please agree to the Content & IP Rules before generating.');
          return;
        }
        try {
          await acceptLegalDocuments({
            documentIds: docsNeedingConsent.map((doc) => doc.id),
          });
          setLegalSelections({});
        } catch (err: any) {
          setEditError(err?.message || 'Unable to record agreement. Please try again.');
          return;
        }
      }
      const speciesHint = (target as any)?.species ?? (target as any)?.petSpecies ?? undefined;
      const basePrompt = buildCartoonizerBasePrompt({
        mode: 'cartoon',
        petName: safeName(target.petName),
        species: speciesHint,
      });
      const { jobId } = await createCartoonizeJob(
        target.petId,
        target.blobName,
        'default',
        safeName(target.petName),
        {
          basePrompt,
          userPrompt: trimmedPrompt || undefined,
          species: speciesHint,
          contentIpAcceptance,
        }
      );

      setEditPrompt(trimmedPrompt);
      setEditJobId(jobId);
      setEditModalVisible(false);
      setViewerVisible(true);
      setEditInFlight(true);
    } catch (err: any) {
      setEditError(err?.message || 'Failed to start AI edit. Please try again.');
    } finally {
      setIsSubmittingEdit(false);
    }
  }, [editTarget, editPrompt, pendingLegalDocs, legalReady, legalSelections, acceptLegalDocuments, contentIpAcceptance]);

  const onStore = () => {
    const current = currentViewerItem;
    const url = current?.assetUrl || current?.viewUrl || '';
    const name = safeName(current?.petName) || '';
    const assetId = current?.id || current?.blobName || '';
    const petId = current?.petId || '';
    closeViewer();
    const params: Record<string, string> = { name };
    if (url) params.assetUrl = String(url);
    if (assetId) params.assetId = String(assetId);
    if (petId) params.petId = String(petId);
    router.push({ pathname: '/(tabs)/store', params });
  };


  // ---------- Viewer ----------
  const [viewerVisible, setViewerVisible] = React.useState(false);
  const [viewerIndex, setViewerIndex] = React.useState(0);
  const setCurrentViewerItem = React.useCallback((item: GalleryItem | null) => {
    currentViewerItemRef.current = item;
    setActiveViewerItem(item);
  }, []);

  const openViewer = (index: number) => {
    if (selectMode) return;
    const item = displayItems[index] || null;
    setViewerIndex(index);
    setCurrentViewerItem(item);
    setViewerVisible(true);
  };
  const closeViewer = () => setViewerVisible(false);
  const focusedItem = activeViewerItem;
  const currentViewerItem = focusedItem || displayItems[viewerIndex] || null;
  const resolvedPetName = safeName(focusedItem?.petName) ?? '';

  React.useEffect(() => {
    const key = petIdParam ? `pet:${petIdParam}` : 'all';
    if (lastContextKeyRef.current === key) return;

    if (lastContextKeyRef.current === null) {
      lastContextKeyRef.current = key;
      return;
    }

    lastContextKeyRef.current = key;
    setViewerVisible(false);
    setEditModalVisible(false);
    setEditPrompt('');
    setEditTarget(null);
    setEditError(null);
    setEditJobId(null);
    setEditInFlight(false);
    setGeneratedAsset(null);
    setPendingFocusId(null);
    editingSourceRef.current = null;
    setPromptDismissArmed(false);
    setViewerIndex(0);
    setCurrentViewerItem(null);
  }, [petIdParam, setCurrentViewerItem]);

  React.useEffect(() => {
    if (!viewerVisible) return;
    if (displayItems.length === 0) {
      setViewerVisible(false);
      return;
    }

    const maxIndex = displayItems.length - 1;
    const boundedIndex = Math.max(0, Math.min(viewerIndex, maxIndex));
    if (boundedIndex !== viewerIndex) {
      setViewerIndex(boundedIndex);
      return;
    }

    const current = currentViewerItemRef.current;
    const currentKey = current?.id || current?.blobName || null;
    let next = displayItems[boundedIndex] || null;
    let nextKey = next?.id || next?.blobName || null;

    if (currentKey && (!nextKey || currentKey !== nextKey)) {
      const matchIndex = displayItems.findIndex((it) => {
        const key = it?.id || it?.blobName;
        return key && key === currentKey;
      });
      if (matchIndex >= 0) {
        if (matchIndex !== boundedIndex) {
          setViewerIndex(matchIndex);
        }
        next = displayItems[matchIndex] || null;
        nextKey = next?.id || next?.blobName || null;
      } else {
        // Pending asset not yet in displayItems; keep current selection until it arrives.
        return;
      }
    }

    setCurrentViewerItem(next);
  }, [viewerVisible, viewerIndex, displayItems, setCurrentViewerItem]);

  React.useEffect(() => {
    if (!editJobId || !editJob) return;

    if (editJob.status === 'failed') {
      setEditJobId(null);
      setEditError(editJob.err || 'AI edit failed. Please try again.');
      setViewerVisible(true);
      setEditModalVisible(true);
      setEditInFlight(false);
      setPendingFocusId(null);
      editingSourceRef.current = null;
      Alert.alert('Edit failed', editJob.err || 'Please try again.');
      return;
    }

    if (editJob.status === 'moderated') {
      const msg = editJob.moderation?.reason || 'This edit was blocked by our safety filters.';
      setEditJobId(null);
      setEditError(msg);
      setViewerVisible(true);
      setEditModalVisible(true);
      setEditInFlight(false);
      setPendingFocusId(null);
      editingSourceRef.current = null;
      Alert.alert('Blocked for safety', msg);
      return;
    }

    if (editJob.status === 'queued' || editJob.status === 'running') {
      setEditInFlight(true);
      return;
    }

    if (editJob.status === 'done' || editJob.status === 'succeeded') {
      const finishedAt = editJob.finishedAt || editJob.updatedAt || new Date().toISOString();
      const newAsset: GalleryItem = {
        id: editJob.id,
        petId: editJob.petId || editTarget?.petId,
        petName: editTarget?.petName ?? null,
        species: editJob.species || editTarget?.species || editTarget?.petSpecies || null,
        type: 'cartoon',
        blobName: editJob.resultBlobName,
        assetUrl: editJob.assetUrl,
        viewUrl: editJob.assetUrl,
        createdAt: finishedAt,
        accountId: editJob.accountId,
      };
      qc.invalidateQueries({ queryKey: galleryQueryKey }).catch(() => {});
      const focusKey = newAsset.id || newAsset.blobName || null;
      setGeneratedAsset(newAsset);
      setPendingFocusId(focusKey);
      setCurrentViewerItem(newAsset);
      setViewerIndex(0);
      setViewerVisible(true);
      setEditJobId(null);
      setEditTarget(null);
      setEditPrompt('');
      setEditError(null);
      setEditInFlight(false);
      editingSourceRef.current = null;
    }
  }, [editJobId, editJob, editTarget, qc, galleryQueryKey, setCurrentViewerItem]);

  React.useEffect(() => {
    if (!editJobId || !editJobPollError) return;
    Alert.alert('Cartoonize error', editJobPollError);
    setEditError(editJobPollError);
    setViewerVisible(true);
    setEditModalVisible(true);
    setEditInFlight(false);
    setEditJobId(null);
    setPendingFocusId(null);
    editingSourceRef.current = null;
  }, [editJobId, editJobPollError]);

  React.useEffect(() => {
    if (!editModalVisible) {
      setPromptDismissArmed(false);
      return;
    }
    setPromptDismissArmed(false);
    const t = setTimeout(() => setPromptDismissArmed(true), 160);
    return () => clearTimeout(t);
  }, [editModalVisible]);

  React.useEffect(() => {
    if (!pendingFocusId) return;
    const idx = displayItems.findIndex((it) => {
      if (!it) return false;
      if (it.id && it.id === pendingFocusId) return true;
      if (!it.id && it.blobName && it.blobName === pendingFocusId) return true;
      if (it.blobName && it.blobName === pendingFocusId) return true;
      return false;
    });
    if (idx >= 0) {
      if (viewerIndex !== idx) setViewerIndex(idx);
      if (!viewerVisible) setViewerVisible(true);
      requestAnimationFrame(() => {
        try {
          viewerListRef.current?.scrollToIndex({ index: idx, animated: false });
        } catch {}
      });
      const matchId = displayItems[idx]?.id || displayItems[idx]?.blobName;
      if (!generatedAsset || matchId === pendingFocusId) {
        setPendingFocusId(null);
      }
    }
  }, [pendingFocusId, displayItems, viewerIndex, viewerVisible, generatedAsset]);

  React.useEffect(() => {
    if (!viewerVisible) return;
    if (!displayItems.length) return;
    const idx = Math.max(0, Math.min(viewerIndex, displayItems.length - 1));
    requestAnimationFrame(() => {
      try {
        viewerListRef.current?.scrollToIndex({ index: idx, animated: false });
      } catch {}
    });
  }, [viewerVisible, viewerIndex, displayItems.length]);

  // ---------- Header anchoring for Select FAB ----------
  const HEADER_ROW_HEIGHT = 48;              // ScreenHeader inner row
  const HEADER_PADDING_TOP = insets.top + 6; // ScreenHeader paddingTop
  const SELECT_FAB_HEIGHT = 32;
  const selectFabTop = HEADER_PADDING_TOP + (HEADER_ROW_HEIGHT - SELECT_FAB_HEIGHT) / 2;

  const editKeyboardOffset = 0;
  const [keyboardVisible, setKeyboardVisible] = React.useState(false);
  const [keyboardHeight, setKeyboardHeight] = React.useState(0);

  React.useEffect(() => {
    const showEvent = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvent = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';

    const handleShow = (event: KeyboardEvent) => {
      setKeyboardVisible(true);
      const height = event?.endCoordinates?.height ?? event?.nativeEvent?.endCoordinates?.height ?? 0;
      setKeyboardHeight(height);
    };
    const handleHide = () => {
      setKeyboardVisible(false);
      setKeyboardHeight(0);
    };

    const show = Keyboard.addListener(showEvent, handleShow);
    const hide = Keyboard.addListener(hideEvent, handleHide);
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);

  const extraBottomPadding = React.useMemo(() => {
    if (!keyboardVisible) return 0;
    if (Platform.OS === 'android') return 100;
    const buffer = 20;
    return Math.max(0, keyboardHeight - buffer);
  }, [keyboardVisible, keyboardHeight]);

  const renderEditPrompt = () => (
    <View style={styles.promptOverlayWrap}>
      <TouchableWithoutFeedback
        onPress={() => {
          if (!promptDismissArmed) return;
          cancelEdit();
        }}
      >
        <View
          style={[
            styles.promptBackdrop,
            { paddingBottom: Math.max(insets.bottom, 24) + extraBottomPadding },
          ]}
        >
          <KeyboardAvoidingView
            behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
            keyboardVerticalOffset={editKeyboardOffset}
            style={styles.editSheetWrap}
          >
            <TouchableWithoutFeedback onPress={() => {}}>
              <View style={styles.editSheet}>
                <Text style={styles.editTitle}>AI Edit</Text>
                <Text style={styles.editSubtitle}>Describe the change you have in mind.</Text>
                <TextInput
                  value={editPrompt}
                  onChangeText={setEditPrompt}
                  editable={!isSubmittingEdit}
                  placeholder="e.g., add a blue bandana"
                  placeholderTextColor={Colors.placeholder}
                  multiline
                  style={styles.editInput}
                />
                {editError ? <Text style={styles.editErrorText}>{editError}</Text> : null}
                {pendingLegalDocs.length ? (
                  <LegalConsentCard
                    documents={filteredLegalDocs}
                    pendingDocuments={pendingLegalDocs}
                    selections={legalSelections}
                    onToggle={handleLegalToggle}
                    onViewDocument={handleViewLegalDoc}
                    loading={legalLoading}
                    error={legalError}
                    disabled={isSubmittingEdit}
                    variant="compact"
                    singleAttestation
                    attestationText={ipAttestationText}
                  />
                ) : null}
                {reminderRequired && ipAttestationText ? (
                  <IpConsentReminder
                    text={ipAttestationText}
                    checked={ipReminderChecked}
                    onToggle={() => setIpReminderChecked((prev) => !prev)}
                    onViewRules={() => handleViewLegalDoc('content-ip')}
                    disabled={isSubmittingEdit}
                  />
                ) : null}
                <Text style={styles.editNotice}>
                  By clicking Generate Cartoon you accept the Terms of Use, the Content & IP Rules, and the Privacy Policy.
                </Text>
                <View style={styles.editActions}>
                  <TouchableOpacity
                    style={styles.editCancelBtn}
                    onPress={cancelEdit}
                    disabled={isSubmittingEdit}
                    accessibilityRole="button"
                    accessibilityLabel="Cancel edit"
                  >
                    <Text style={styles.editCancelText}>Cancel</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={[styles.editPrimaryBtn, disableEditGenerate && { opacity: 0.6 }]}
                    onPress={startEditJob}
                    disabled={disableEditGenerate}
                    accessibilityRole="button"
                    accessibilityLabel="Generate cartoon"
                  >
                    <Text style={styles.editPrimaryText}>{isSubmittingEdit ? 'Starting…' : 'Generate'}</Text>
                  </TouchableOpacity>
                </View>
              </View>
            </TouchableWithoutFeedback>
          </KeyboardAvoidingView>
        </View>
      </TouchableWithoutFeedback>
    </View>
  );

  return (
    <View style={styles.container}>
      <ScreenHeader title="Gallery" {...(isScoped ? { onBack: () => router.back() } : {})} />

      {/* Floating "Select" button anchored to header */}
      {!selectMode && !isCartoonizing && displayItems.length > 0 && (
        <TouchableOpacity
          onPress={() => { setSelectMode(true); setSelected(new Set()); }}
          activeOpacity={0.9}
          style={[styles.selectFab, { top: selectFabTop, right: 12, height: SELECT_FAB_HEIGHT }]}
          accessibilityRole="button"
          accessibilityLabel="Enter selection mode"
        >
          <Text style={styles.selectFabText}>Select</Text>
        </TouchableOpacity>
      )}

      {initialLoading ? (
        <View style={styles.centerWrap}>
          <ActivityIndicator color={Colors.primary} />
          <Text style={[styles.dimText, { marginTop: 12 }]}>Loading your gallery…</Text>
        </View>
      ) : galleryQ.isError ? (
        <View style={styles.centerWrap}>
          <Text style={styles.errorText}>We're having some trouble loading your gallery right now. Try again later.</Text>
          <TouchableOpacity style={styles.btnRetry} onPress={() => galleryQ.refetch()}>
            <Text style={styles.btnRetryText}>Try again</Text>
          </TouchableOpacity>
        </View>
      ) : isCartoonizing ? (
        <View style={styles.centerWrap}>
          <ActivityIndicator color={Colors.primary} />
          <Text style={[styles.dimText, { marginTop: 12 }]}>Cartoonizing your edit…</Text>
          <Text style={styles.dimText}>We’ll open it once it’s ready.</Text>
        </View>
      ) : displayItems.length === 0 ? (
        <View style={styles.centerWrap}>
          <Text style={styles.emptyTitle}>No images yet</Text>
          <Text style={styles.dimText}>
            {isScoped ? 'Create a new cartoon for this pet to see it here.'
                      : 'Create a pet and generate a cartoon to fill your gallery.'}
          </Text>
        </View>
      ) : (
          <FlatList
            data={displayItems}
            keyExtractor={(it, i) => it.id ?? `${it.petId ?? 'all'}-${i}`}
            numColumns={COLS}
            columnWrapperStyle={{ gap: GAP, marginBottom: GAP }}
            contentContainerStyle={{ paddingHorizontal: PAD_H, paddingBottom: bottomPad + (selectMode ? 56 : 0), paddingTop: 12 }}
            scrollIndicatorInsets={{ bottom: bottomPad + (selectMode ? 56 : 0) }}
            refreshControl={
              <RefreshControl
                refreshing={galleryQ.isFetching && !galleryQ.isFetchingNextPage}
                onRefresh={() => galleryQ.refetch()}
              />
            }
            onEndReached={() => {
              if (galleryQ.hasNextPage && !galleryQ.isFetchingNextPage) {
                galleryQ.fetchNextPage();
              }
            }}
            onEndReachedThreshold={0.5}
            ListFooterComponent={galleryQ.isFetchingNextPage ? (
              <View style={{ paddingVertical: 16 }}>
                <ActivityIndicator color={Colors.primary} />
              </View>
            ) : null}
          renderItem={({ item, index }) => {
            const isSelected = selected.has(item.id);
            // Keep first row as high priority and everything else normal to avoid starving image loads.
            const priority = index < COLS ? 'high' : 'normal';
            return (
              <TouchableOpacity
                activeOpacity={0.9}
                onPress={() => (selectMode ? toggleId(item.id) : openViewer(index))}
                onLongPress={() => { if (!selectMode) { setSelectMode(true); setSelected(new Set([item.id])); } }}
                style={{ width: tileW, height: tileW, borderRadius: 10, overflow: 'hidden', backgroundColor: '#F3F4F6' }}
                accessibilityRole="imagebutton"
                accessibilityLabel={item.type ? `${item.type} image` : 'Gallery image'}
              >
                <RemoteImage
                  source={{ uri: item.assetUrl! }}
                  style={{ width: '100%', height: '100%' }}
                  contentFit="cover"
                  priority={priority}
                />
                {selectMode && (
                  <View style={styles.checkWrap}>
                    <View style={[styles.checkCircle, isSelected && styles.checkCircleSelected]}>
                      {isSelected && <Text style={styles.checkMark}>✓</Text>}
                    </View>
                  </View>
                )}
              </TouchableOpacity>
            );
          }}
        />
      )}

      {/* Selection action bar (above footer) */}
      {selectMode && (
        <View style={[styles.selectionBar, { paddingBottom: Math.max(insets.bottom, 12) + footerH }]}>
          <TouchableOpacity
            style={[styles.btnDelete, { opacity: selected.size ? 1 : 0.5 }]}
            disabled={!selected.size || deleteMutation.isPending}
            onPress={confirmBulkDelete}
          >
            <Text style={styles.btnDeleteText}>Delete{selected.size ? ` (${selected.size})` : ''}</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.btnCancel} onPress={clearSelection}>
            <Text style={styles.btnCancelText}>Cancel</Text>
          </TouchableOpacity>
        </View>
      )}

      <TouchableOpacity
        style={[styles.fab, { bottom: 12 + footerH + (selectMode ? 56 : 0) }]}
        activeOpacity={0.9}
        onPress={() => {
          if (isScoped && petIdParam) {
            router.push({ pathname: '/(tabs)/pets/new', params: { petId: String(petIdParam) } });
          } else {
            router.push('/(tabs)/pets/new');
          }
        }}
      >
        <Ionicons name="add" size={30} color="#fff" />
      </TouchableOpacity>


      <ScreenFooter />

      <Modal
        visible={viewerVisible}
        onRequestClose={closeViewer}
        animationType="fade"
        hardwareAccelerated
        statusBarTranslucent
        presentationStyle="overFullScreen"
      >
        <StatusBar barStyle="dark-content" backgroundColor="#F3F4F6" />
        <View style={[styles.viewerRoot, { paddingTop: insets.top, paddingBottom: insets.bottom }]}>
          <View style={styles.viewerTopBar}>
            <Pressable onPress={closeViewer} hitSlop={12} style={styles.viewerCloseBtn}>
              <Text style={styles.viewerCloseText}>Close</Text>
            </Pressable>
            <Text style={styles.viewerTitle} numberOfLines={1}>{resolvedPetName}</Text>
            <View style={{ width: 60 }} />
          </View>

          <FlatList
            ref={viewerListRef}
            data={displayItems}
            keyExtractor={(it, i) => it.id ?? `${it.petId ?? 'all'}-${i}`}
            style={[styles.viewerPager, { flex: 1 }]}              // fill vertical space
            contentContainerStyle={[styles.viewerPagerContent]}     // allow vertical centering
            horizontal
            pagingEnabled
            showsHorizontalScrollIndicator={false}
            initialScrollIndex={viewerIndex}
            onMomentumScrollEnd={(ev) => {
              const idx = Math.round(ev.nativeEvent.contentOffset.x / width);
              if (!Number.isNaN(idx)) {
                const bounded = Math.max(0, Math.min(idx, displayItems.length - 1));
                setViewerIndex(bounded);
                setCurrentViewerItem(displayItems[bounded] || null);
              }
            }}
            getItemLayout={(_, index) => ({ length: width, offset: width * index, index })}
            renderItem={({ item }) => (
              <View style={styles.viewerStage}>
                <RemoteImage
                  source={{ uri: item.assetUrl! }}
                  style={styles.viewerImage}
                  imageStyle={isCartoonizing ? styles.viewerImageProcessing : undefined}
                  contentFit="contain"
                  showIndicator={!isCartoonizing}
                />
              </View>
            )}
          />

          <View style={[styles.viewerBottomBar, { paddingBottom: Math.max(insets.bottom, 12) }]}>
            <View style={styles.viewerActionRow}>
              <Pressable
                onPress={shareFocused}
                disabled={!focusedItem?.assetUrl && !focusedItem?.viewUrl}
                accessibilityRole="button"
                accessibilityLabel="Share image"
                style={[styles.viewerIconBtn, styles.viewerIconBtnShare, (!focusedItem?.assetUrl && !focusedItem?.viewUrl) && { opacity: 0.6 }]}
                hitSlop={10}
              >
                <Ionicons name="share-outline" size={24} color="#fff" />
              </Pressable>

              <Pressable
                onPress={onStore}
                accessibilityRole="button"
                accessibilityLabel="Store"
                style={[styles.viewerIconBtn, styles.viewerIconBtnStore]}
                hitSlop={10}
              >
                <Ionicons name="cart-outline" size={24} color="#fff" />
              </Pressable>

              <Pressable
                onPress={onEdit}
                accessibilityRole="button"
                accessibilityLabel="Edit image"
                style={styles.viewerPillBtn}
                hitSlop={10}
              >
                <Text style={styles.viewerPillEmoji}>✨</Text>
                <Text style={styles.viewerPillText}>Edit</Text>
              </Pressable>

              <Pressable
                onPress={() => {
                  const current = currentViewerItem;
                  confirmDeleteOne(current?.id);
                }}
                disabled={deleteMutation.isPending || !currentViewerItem?.id}
                accessibilityRole="button"
                accessibilityLabel="Delete image"
                style={[styles.viewerIconBtn, deleteMutation.isPending && { opacity: 0.6 }]}
                hitSlop={10}
              >
                <Ionicons name="trash-outline" size={24} color="#fff" />
              </Pressable>
            </View>
          </View>

          {isCartoonizing && !editModalVisible && (
            <View pointerEvents="none" style={styles.editOverlay}>
              <View style={styles.editOverlayBackdrop} />
              <View style={[styles.editSheet, styles.editSheetProcessing]}>
                <View style={styles.processingWrap}>
                  <ActivityIndicator size="small" color={Colors.primary} />
                  <Text style={styles.processingTitle}>Cartoonizing your edit…</Text>
                  <Text style={styles.processingSubtitle}>Hang tight while we generate the new look.</Text>
                </View>
              </View>
            </View>
          )}

          {editModalVisible && renderEditPrompt()}

          <LegalDocumentModal
            visible={viewerVisible && legalModalVisible}
            documents={filteredLegalDocs}
            activeDocumentId={legalModalDoc}
            onSelectDocument={(docId) => setLegalModalDoc(docId)}
            onDismiss={() => setLegalModalVisible(false)}
          />
        </View>
      </Modal>

      <Modal
        visible={editModalVisible && !viewerVisible}
        transparent
        animationType="fade"
        onRequestClose={cancelEdit}
        presentationStyle="overFullScreen"
        statusBarTranslucent
      >
        {renderEditPrompt()}
      </Modal>

      <LegalDocumentModal
        visible={!viewerVisible && legalModalVisible}
        documents={filteredLegalDocs}
        activeDocumentId={legalModalDoc}
        onSelectDocument={(docId) => setLegalModalDoc(docId)}
        onDismiss={() => setLegalModalVisible(false)}
      />
    </View>
  );
}

const safeName = (v?: string | null) => {
  if (v == null) return undefined;
  const t = String(v).trim();
  return t && t.toLowerCase() !== 'undefined' && t.toLowerCase() !== 'null' ? t : undefined;
};

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#fff' },

  centerWrap: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 },
  dimText: { color: Colors.dim, textAlign: 'center', marginTop: 6 },
  errorText: { color: '#DC2626', textAlign: 'center', marginBottom: 12, fontWeight: '700' },
  emptyTitle: { color: Colors.text, fontWeight: '800', fontSize: 18, marginBottom: 6 },

  btnRetry: {
    marginTop: 8,
    backgroundColor: Colors.primary,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 10,
  },
  btnRetryText: { color: '#1F2937', fontWeight: '800' },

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

  // Floating select button
  selectFab: {
    position: 'absolute',
    zIndex: 5,
    alignSelf: 'flex-end',
    paddingHorizontal: 12,
    paddingVertical: 6,
    backgroundColor: 'rgba(255,255,255,0.96)',
    borderRadius: 16,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: '#E5E7EB',
    shadowColor: '#000',
    shadowOpacity: 0.12,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 3 },
    elevation: 3,
    justifyContent: 'center',
  },
  selectFabText: { color: '#111827', fontWeight: '700' },

  // Selection UI
  selectionBar: {
    position: 'absolute',
    left: 0, right: 0, bottom: 0,
    paddingTop: 10,
    paddingHorizontal: 16,
    backgroundColor: 'rgba(255,255,255,0.96)',
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: '#E5E7EB',
    flexDirection: 'row',
    gap: 12,
  },
  btnDelete: {
    flex: 1,
    backgroundColor: '#FF3B30',
    paddingVertical: 12,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  btnDeleteText: { color: 'white', fontWeight: '700' },
  btnCancel: {
    paddingVertical: 12,
    paddingHorizontal: 16,
    backgroundColor: '#F3F4F6',
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  btnCancelText: { color: '#111827', fontWeight: '600' },

  // Tile selection check
  checkWrap: { position: 'absolute', top: 8, right: 8 },
  checkCircle: {
    width: 24, height: 24, borderRadius: 12,
    backgroundColor: 'rgba(255,255,255,0.85)',
    borderWidth: 2, borderColor: '#D1D5DB',
    alignItems: 'center', justifyContent: 'center',
  },
  checkCircleSelected: { backgroundColor: '#2563EB', borderColor: '#1D4ED8' },
  checkMark: { color: 'white', fontWeight: '800' },

  // Viewer
  viewerRoot: { flex: 1, backgroundColor: '#F3F4F6' },
  viewerTopBar: {
    height: 56,
    paddingHorizontal: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  viewerTitle: {
    flex: 1,
    color: '#111827',
    textAlign: 'center',
    fontWeight: '800',
    fontSize: 16,
    marginHorizontal: 8,
  },
  viewerCloseBtn: { width: 60, alignItems: 'flex-start', justifyContent: 'center' },
  viewerCloseText: { color: '#111827', fontWeight: '700', fontSize: 14 },
  viewerBottomBar: {
    position: 'absolute',                   // NEW
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: 'rgba(0,0,0,0.35)',
    paddingHorizontal: 12,
    paddingTop: 8,
    // keep paddingBottom applied inline via insets in your JSX
  },
  viewerActions: {
    marginTop: 8,
    flexDirection: 'row',
    justifyContent: 'flex-end',
  },
  viewerPager: {
    // keep existing pager styles if you have them
    flex: 1, // NEW
  },
  viewerPagerContent: {
    flexGrow: 1, // NEW: so the item stage can center vertically
  },
  viewerStage: {
    // each slide
    width: Dimensions.get('window').width, // or your existing screenW
    height: '100%',
    alignItems: 'center',
    justifyContent: 'center',              // vertical + horizontal center
    backgroundColor: '#F3F4F6',
  },
  viewerImage: {
    width: '100%',
    height: '100%',                         // rely on resizeMode="contain" to preserve aspect
    backgroundColor: '#F3F4F6',
  },
  viewerImageProcessing: {
    opacity: 0.35,
  },
  // Center just sits in normal flow and stays centered

  viewerActionRow: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    paddingVertical: 6,
    paddingHorizontal: 12,
  },

  // Reuse your existing icon pill size/tints
  viewerIconBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: '#FF3B30', // delete color; Share/Store override below
    alignItems: 'center',
    justifyContent: 'center',
    marginHorizontal: 12,
  },
  viewerIconBtnShare: {
    backgroundColor: Colors.primary,
  },
  viewerIconBtnStore: {
    backgroundColor: Colors.primary,
  },

  // Edit pill (with outline from earlier)
  viewerPillBtn: {
    height: 44,
    paddingHorizontal: 14,
    borderRadius: 22,
    backgroundColor: 'rgba(0,0,0,0.45)',
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1.5,
    borderColor: 'rgba(255,255,255,0.9)',
    marginHorizontal: 12,
  },
  viewerPillEmoji: { fontSize: 18, marginRight: 6 },
  viewerPillText:  { color: '#fff', fontSize: 16, fontWeight: '600' },

  // Edit prompt overlay inside viewer
  editOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 24,
    zIndex: 20,
  },
  editOverlayBackdrop: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: 'rgba(0,0,0,0.45)',
  },
  promptOverlayWrap: {
    ...StyleSheet.absoluteFillObject,
    zIndex: 40,
  },
  promptBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.45)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 24,
  },
  editSheetWrap: {
    width: '100%',
    alignItems: 'center',
    justifyContent: 'center',
    flex: 1,
  },
  editSheet: {
    backgroundColor: '#fff',
    borderRadius: 18,
    padding: 20,
    gap: 12,
    width: '100%',
    maxWidth: 360,
    shadowColor: '#000',
    shadowOpacity: 0.2,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 6 },
    elevation: 8,
  },
  editSheetProcessing: {
    alignItems: 'center',
    gap: 16,
  },
  editTitle: { fontSize: 18, fontWeight: '800', color: Colors.text },
  editSubtitle: { color: Colors.dim, fontSize: 14 },
  editInput: {
    minHeight: 96,
    maxHeight: 160,
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    textAlignVertical: 'top',
    color: Colors.text,
    backgroundColor: '#F9FAFB',
  },
  editActions: { flexDirection: 'row', gap: 12, marginTop: 6 },
  editCancelBtn: {
    flex: 1,
    borderRadius: 12,
    paddingVertical: 14,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#F3F4F6',
  },
  editCancelText: { color: Colors.text, fontWeight: '600' },
  editPrimaryBtn: {
    flex: 1,
    borderRadius: 12,
    paddingVertical: 14,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Colors.accent ?? Colors.primary,
  },
  editPrimaryText: { color: '#1F2937', fontWeight: '800' },
  editNotice: { color: Colors.dim, fontSize: 12, textAlign: 'center' },
  editErrorText: { color: Colors.error ?? '#B00020', fontWeight: '600' },
  processingWrap: {
    alignItems: 'center',
    gap: 10,
  },
  processingTitle: { fontWeight: '700', fontSize: 16, color: Colors.text, textAlign: 'center' },
  processingSubtitle: { color: Colors.dim, textAlign: 'center', fontSize: 13 },
});
const API_BASE = resolveApiBase().replace(/\/+$/, '');
const needsAuthForUri = (uri?: string | null) => {
  if (!uri) return false;
  if (API_BASE && uri.startsWith(API_BASE)) return true;
  return uri.includes('/api/images');
};
