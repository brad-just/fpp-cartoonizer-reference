import * as React from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  Image,
  TouchableOpacity,
  ActivityIndicator,
  Alert,
  useWindowDimensions,
} from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';

import { Colors } from '@shared/ui/colors';
import { getJob, createCartoonizeJob, createShareLink } from '@shared/lib/api.extra';
import { createPet, upsertPet, type PetAsset } from '@shared/lib/petsApi';
import { getGuestAccountId } from '@shared/lib/session';
import { buildCartoonizerBasePrompt } from '@shared/lib/prompts';
import { useCart } from '@shared/stores/cart';
import * as shop from '@shared/lib/shopApi';
import { RemoteImage } from '@web/ui/RemoteImage';
import { ProductDetailModal } from '@web/components/ProductDetailModal';
import * as analytics from '@web/lib/analytics';
import Constants from 'expo-constants';

type Job = {
  id: string;
  status: 'queued' | 'running' | 'done' | 'failed' | 'succeeded' | 'moderated';
  assetUrl?: string;
  resultBlobName?: string;
  err?: string;
  species?: string;
  moderation?: { reason?: string };
};

const SHARE_ICONS = {
  facebook: require('../../assets/Facebook_Logo_Primary.png'),
  reddit: require('../../assets/Reddit_Icon_FullColor.png'),
  x: require('../../assets/X-logo-white.png'),
};

export default function PetsPreviewWebScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{
    jobId?: string;
    name?: string;
    species?: string;
    petId?: string;
    srcBlobName?: string;
    accountId?: string;
  }>();

  const petName = typeof params.name === 'string' && params.name.trim() ? params.name : 'Your pet';
  const speciesParam = typeof params.species === 'string' && params.species.trim() ? params.species : 'Other';
  const jobId = typeof params.jobId === 'string' ? params.jobId : '';
  const petIdParam = typeof params.petId === 'string' ? params.petId : undefined;
  const accountIdParam = typeof params.accountId === 'string' ? params.accountId : undefined;
  const srcBlobName = typeof params.srcBlobName === 'string' ? params.srcBlobName : undefined;
  const { width } = useWindowDimensions();
  const isWideLayout = width >= 1024;
  const isNarrowLayout = width < 640;
  const isNarrowModal = width < 640;
  const detailImageSize = React.useMemo(() => Math.min(width - 48, 420), [width]);
  const detailCardStyle = React.useMemo(() => {
    const maxWidth = Math.min(width - 24, 960);
    return { maxWidth };
  }, [width]);
  const { add } = useCart();

  const [job, setJob] = React.useState<Job | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [saving, setSaving] = React.useState(false);
  const [regenerating, setRegenerating] = React.useState(false);
  const [selectedPromptIds, setSelectedPromptIds] = React.useState<string[]>([]);
  const [progress, setProgress] = React.useState(0);
  const [funFactIndex, setFunFactIndex] = React.useState(0);
  const progressStartRef = React.useRef<number | null>(null);
  const savingRef = React.useRef(false);
  const savedJobIdRef = React.useRef<string | null>(null);
  const [catalog, setCatalog] = React.useState<shop.ProductDef[]>([]);
  const [storeAssets, setStoreAssets] = React.useState<shop.StoreAsset[]>([]);
  const [loadingCatalog, setLoadingCatalog] = React.useState(true);
  const [loadingStore, setLoadingStore] = React.useState(false);
  const [storeError, setStoreError] = React.useState<string | null>(null);
  const [detailAssetId, setDetailAssetId] = React.useState<string | null>(null);
  const [detailProductId, setDetailProductId] = React.useState<string | null>(null);
  const [detailVariantId, setDetailVariantId] = React.useState<string | null>(null);
  const [shareId, setShareId] = React.useState<string | null>(null);
  const [shareError, setShareError] = React.useState<string | null>(null);
  const [shareLoading, setShareLoading] = React.useState(false);
  const [copyLabel, setCopyLabel] = React.useState('Copy Link');
  const copyResetRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const requestedAssetsRef = React.useRef<Set<string>>(new Set());
  const requestTimestampsRef = React.useRef<Map<string, number>>(new Map());
  const detailOpenTimeRef = React.useRef<number | null>(null);

  const STALE_SUBMITTED_MS = 45_000;
  const RESUBMIT_COOLDOWN_MS = 15_000;
  const FAILED_RETRY_COOLDOWN_MS = 10_000;

  const funFacts = React.useMemo(() => {
    const facts = [
      'Sit Tight: This takes about 45 seconds',
      'Make sure to use a well lit photo',
      'Your pet is adorable',
      'Just a few more seconds',
      'We offer shirts, stickers, and framed photos',
      'Returns are accepted within 30 days of delivery',
      'Share your creation on social media using the sharing links',
      'We donate 10% of profits to care for stray cats',
    ];
    // Shuffle the array using Fisher-Yates algorithm
    const shuffled = [...facts];
    for (let i = shuffled.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
    }
    return shuffled;
  }, []);

  const promptPetName = petName === 'Your pet' ? 'your pet' : petName;
  const promptOptions = React.useMemo(
    () => [
      {
        id: 'cuter',
        label: `Make ${promptPetName} cuter`,
        prompt: `Make ${promptPetName} cuter.`,
      },
      { id: 'smile', label: 'Add a smile', prompt: 'Add a smile.' },
      { id: 'hat', label: 'Add a hat', prompt: 'Add a hat.' },
      { id: 'valentines', label: 'Add a Valentine\'s Day theme', prompt: 'Add a Valentines Day theme.' },
    ],
    [promptPetName]
  );
  const userPrompt = React.useMemo(() => {
    const prompts = promptOptions
      .filter((opt) => selectedPromptIds.includes(opt.id))
      .map((opt) => opt.prompt);
    return prompts.length ? prompts.join(' ') : undefined;
  }, [promptOptions, selectedPromptIds]);

  React.useEffect(() => {
    if (!jobId) {
      setError('Missing job ID.');
      return;
    }
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let failureCount = 0;
    const MAX_FAILURES = 3;
    let isPolling = false;

    const poll = async () => {
      if (cancelled || isPolling) return;
      isPolling = true;

      try {
        const next = await getJob(jobId);
        if (cancelled) return;

        // Reset failure count on success
        failureCount = 0;

        setJob(next as Job);
        setError(next?.err || null);
        if (next?.status === 'queued' || next?.status === 'running') {
          timer = setTimeout(poll, 4000);
        }
      } catch (err: any) {
        if (cancelled) return;

        // Increment failure count
        failureCount++;

        // Only show error if we've had multiple consecutive failures
        // This prevents showing transient network errors
        if (failureCount >= MAX_FAILURES) {
          setError(err?.message || 'Unable to load status.');
        }

        // Continue polling even on error - the job is still processing
        timer = setTimeout(poll, 5000);
      } finally {
        isPolling = false;
      }
    };

    // Handle page visibility changes
    const handleVisibilityChange = () => {
      if (typeof document === 'undefined' || cancelled) return;

      if (document.visibilityState === 'visible') {
        // When page becomes visible, immediately poll for updates
        // Use a small delay to ensure the page is fully active
        if (timer) clearTimeout(timer);
        timer = setTimeout(() => {
          if (!cancelled) poll();
        }, 200);
      }
    };

    // Add passive event listener for better mobile performance
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', handleVisibilityChange, { passive: true });
    }

    poll();

    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', handleVisibilityChange);
      }
    };
  }, [jobId]);

  // Warmup polling effect - keeps mockup function warm during cartoon processing
  React.useEffect(() => {
    if (!job || (job.status !== 'queued' && job.status !== 'running')) {
      return;
    }

    let cancelled = false;
    let warmupTimer: ReturnType<typeof setTimeout> | null = null;

    const warmupMockupFunction = async () => {
      if (cancelled) return;

      const mockupBase =
        ((Constants as any)?.expoConfig?.extra?.mockupFunctionUrl ||
          (Constants as any)?.manifest?.extra?.mockupFunctionUrl ||
          process.env.EXPO_PUBLIC_MOCKUP_FUNCTION_URL ||
          '') as string;

      if (!mockupBase?.trim()) {
        return;
      }

      try {
        const warmupUrl = `${mockupBase.trim().replace(/\/+$/, '')}/api/warmup`;
        await fetch(warmupUrl, {
          method: 'GET',
          headers: { 'Content-Type': 'application/json' },
        });
      } catch (err) {
        // Silently fail - warmup is best-effort
      }

      if (!cancelled) {
        warmupTimer = setTimeout(warmupMockupFunction, 45000);
      }
    };

    warmupMockupFunction();

    return () => {
      cancelled = true;
      if (warmupTimer) clearTimeout(warmupTimer);
    };
  }, [job?.status]);

  const ready = job?.status === 'succeeded' || job?.status === 'done';
  const moderated = job?.status === 'moderated';
  const canShare = ready && !moderated && !!job?.resultBlobName;

  React.useEffect(() => {
    setShareId(null);
    setShareError(null);
    setShareLoading(false);
    setCopyLabel('Copy Link');
  }, [jobId]);

  React.useEffect(() => {
    return () => {
      if (copyResetRef.current) {
        clearTimeout(copyResetRef.current);
      }
    };
  }, []);

  const shareMeta = React.useMemo(() => {
    if (!canShare) return null;
    const extraShareBase =
      ((Constants as any)?.expoConfig?.extra?.shareBase ||
        (Constants as any)?.manifest?.extra?.shareBase ||
        '') as string;
    const envShareBase =
      extraShareBase ||
      (process.env as any)?.EXPO_PUBLIC_SHARE_BASE ||
      (process.env as any)?.EXPO_PUBLIC_WEB_BASE ||
      '';
    const trimmedShareBase = typeof envShareBase === 'string' ? envShareBase.trim().replace(/\/+$/, '') : '';
    const fallbackBase =
      typeof window !== 'undefined' && window.location?.origin ? window.location.origin : '';
    const shareBase = trimmedShareBase || fallbackBase;
    if (!shareBase) return null;
    const label = petName === 'Your pet' ? 'my pet' : petName;
    const title = `Furrywise cartoon of ${label}`;
    const text = `Meet ${label} in a Furrywise cartoon.`;
    const params = new URLSearchParams();
    params.set('name', label);
    if (speciesParam) params.set('species', speciesParam);
    if (typeof window !== 'undefined' && window.location?.origin) {
      params.set('app', window.location.origin);
    }
    return { shareBase, params: params.toString(), title, text };
  }, [canShare, petName, speciesParam]);

  const buildShareUrl = React.useCallback(
    (id: string) => {
      if (!shareMeta) return '';
      return `${shareMeta.shareBase}/share/${encodeURIComponent(id)}?${shareMeta.params}`;
    },
    [shareMeta]
  );

  const shareTargets = React.useMemo(() => {
    if (!canShare) return [];
    return [
      { id: 'facebook', label: 'Facebook', icon: SHARE_ICONS.facebook },
      { id: 'reddit', label: 'Reddit', icon: SHARE_ICONS.reddit },
      { id: 'x', label: 'X', icon: SHARE_ICONS.x },
      { id: 'copy', label: copyLabel },
    ];
  }, [canShare, copyLabel]);

  const handleShare = React.useCallback(async (target: { id: string }) => {
    if (!shareMeta || !jobId) {
      setShareError('Share link unavailable.');
      return;
    }
    if (shareLoading) return;
    let activeShareId = shareId;
    let usedAsync = false;
    if (!activeShareId) {
      setShareLoading(true);
      setShareError(null);
      try {
        const res = await createShareLink(jobId);
        activeShareId = res?.shareId || '';
        usedAsync = true;
        if (!activeShareId) {
          setShareError('Unable to prepare share link.');
          return;
        }
        setShareId(activeShareId);
      } catch (err: any) {
        setShareError(err?.message || 'Unable to prepare share link.');
        return;
      } finally {
        setShareLoading(false);
      }
    }
    const shareUrl = buildShareUrl(activeShareId);
    if (!shareUrl) {
      setShareError('Unable to prepare share link.');
      return;
    }
    analytics.trackShare({
      method: target.id as 'facebook' | 'reddit' | 'x' | 'copy',
      contentType: 'cartoon',
      itemId: jobId,
    });
    if (target.id === 'copy') {
      if (typeof window === 'undefined') return;
      const link = shareUrl;
      const setCopied = (nextLabel: string) => {
        setCopyLabel(nextLabel);
        if (copyResetRef.current) {
          clearTimeout(copyResetRef.current);
        }
        copyResetRef.current = setTimeout(() => setCopyLabel('Copy Link'), 2000);
      };
      const fallbackCopy = () => {
        if (typeof document === 'undefined') return;
        const area = document.createElement('textarea');
        area.value = link;
        area.setAttribute('readonly', '');
        area.style.position = 'absolute';
        area.style.left = '-9999px';
        document.body.appendChild(area);
        area.select();
        try {
          document.execCommand('copy');
          setCopied('Copied!');
        } catch {
          window.prompt('Copy this link', link);
        }
        document.body.removeChild(area);
      };
      // Use fallback when we've awaited something, as clipboard API requires user gesture context
      if (!usedAsync && navigator?.clipboard?.writeText) {
        navigator.clipboard
          .writeText(link)
          .then(() => setCopied('Copied!'))
          .catch(fallbackCopy);
      } else {
        fallbackCopy();
      }
      return;
    }
    if (typeof window !== 'undefined') {
      const encodedUrl = encodeURIComponent(shareUrl);
      let targetUrl = '';
      if (target.id === 'facebook') {
        targetUrl = `https://www.facebook.com/sharer/sharer.php?u=${encodedUrl}`;
      } else if (target.id === 'reddit') {
        targetUrl = `https://www.reddit.com/submit?url=${encodedUrl}&title=${encodeURIComponent(shareMeta.title)}`;
      } else if (target.id === 'x') {
        targetUrl = `https://twitter.com/intent/tweet?url=${encodedUrl}&text=${encodeURIComponent(shareMeta.text)}`;
      }
      if (targetUrl) {
        window.open(targetUrl, '_blank', 'noopener,noreferrer');
      }
    }
  }, [shareMeta, jobId, shareId, shareLoading, buildShareUrl]);

  React.useEffect(() => {
    let active = true;
    shop
      .fetchCatalog()
      .then((data) => {
        if (active) setCatalog(data);
      })
      .catch((err) => setStoreError(err?.message || 'Unable to load catalog'))
      .finally(() => active && setLoadingCatalog(false));
    return () => {
      active = false;
    };
  }, []);

  const fetchScopeData = React.useCallback(async () => {
    if (!jobId) return { assets: [] } as shop.StoreScopeResponse;
    return shop.fetchStoreAssetMockups(jobId);
  }, [jobId]);

  React.useEffect(() => {
    if (!ready || !jobId) return;
    let active = true;
    setLoadingStore(true);
    setStoreError(null);
    setStoreAssets([]);
    requestedAssetsRef.current.clear();
    requestTimestampsRef.current.clear();
    fetchScopeData()
      .then((res) => {
        if (active) setStoreAssets(res.assets ?? []);
      })
      .catch((err) => {
        if (active) setStoreError(err?.message || 'Unable to load mockups');
      })
      .finally(() => active && setLoadingStore(false));
    return () => {
      active = false;
    };
  }, [ready, jobId, fetchScopeData]);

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
      return candidates.every((ts) => !ts);
    },
    [STALE_SUBMITTED_MS]
  );

  const assetNeedsMockups = React.useCallback(
    (asset: shop.StoreAsset): 'missing' | 'failed' | 'stale-submitted' | 'stale-rendering' | 'no-image' | null => {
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
          }
        }
      }
      return null;
    },
    [catalog, isStaleSubmitted, STALE_SUBMITTED_MS]
  );

  const assetHasPending = React.useCallback((asset: shop.StoreAsset) => {
    return (asset.mockups || []).some(
      (mockup) => mockup.status === 'rendering' || mockup.status === 'submitted'
    );
  }, []);

  React.useEffect(() => {
    if (!catalog.length || !storeAssets.length || loadingStore) return;
    const toQueue: string[] = [];
    for (const asset of storeAssets) {
      const need = assetNeedsMockups(asset);
      if (!need) continue;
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
    if (!toQueue.length) return;
    shop.requestStoreMockups(toQueue).catch(() => {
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
          setStoreAssets(res.assets);
        }
      } catch {
        // ignore poll errors
      }
    };
    poll();
    const timer = setInterval(poll, 5000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [hasActivePending, loadingStore, fetchScopeData]);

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

  const tiles = React.useMemo(() => {
    if (!storeAssets.length || !catalog.length) return [];
    const asset = storeAssets[0];
    return catalog.map((product) => {
      const variant = product.variants?.[0] ?? null;
      const previewKey = variant ? `${asset.assetId}|${product.id}|${variant.id}` : null;
      const preview = previewKey ? mockupLookup.get(previewKey) : undefined;
      return {
        id: `${asset.assetId}-${product.id}-${variant?.id || 'na'}`,
        asset,
        product,
        variant,
        preview,
      };
    });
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

  React.useEffect(() => {
    if (!jobId) return;
    progressStartRef.current = null;
    savedJobIdRef.current = null;
    savingRef.current = false;
    setProgress(0);
    setFunFactIndex(0);
  }, [jobId]);

  // Handle page visibility to restore touch responsiveness on mobile
  React.useEffect(() => {
    const handleGlobalVisibilityChange = () => {
      if (typeof document === 'undefined') return;

      if (document.visibilityState === 'visible' && typeof window !== 'undefined') {
        // Force a reflow to re-attach event handlers
        // This is a workaround for React Native Web losing touch handlers
        requestAnimationFrame(() => {
          // Dispatch a resize event to force React Native Web to re-initialize
          window.dispatchEvent(new Event('resize'));

          // Also try to force a reflow by reading layout
          if (document.body) {
            void document.body.offsetHeight;
          }
        });
      }
    };

    const handleFocus = () => {
      // Trigger the same recovery on focus
      if (typeof window !== 'undefined') {
        requestAnimationFrame(() => {
          window.dispatchEvent(new Event('resize'));
        });
      }
    };

    if (typeof document !== 'undefined') {
      // Listen for visibility changes at the component level
      document.addEventListener('visibilitychange', handleGlobalVisibilityChange, { passive: true });

      // Also listen for focus events to catch iOS Safari edge cases
      window.addEventListener('focus', handleFocus, { passive: true });
    }

    return () => {
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', handleGlobalVisibilityChange);
        window.removeEventListener('focus', handleFocus);
      }
    };
  }, []);

  React.useEffect(() => {
    if (ready || moderated || error) return;
    const interval = setInterval(() => {
      setFunFactIndex((prev) => (prev + 1) % funFacts.length);
    }, 10_000);
    return () => clearInterval(interval);
  }, [ready, moderated, error, funFacts.length]);

  React.useEffect(() => {
    if (ready) {
      setProgress(1);
      return;
    }
    if (moderated || error) {
      return;
    }
    const start = progressStartRef.current ?? Date.now();
    progressStartRef.current = start;
    const totalMs = 45_000;
    const tick = () => {
      const elapsed = Date.now() - start;
      const ratio = Math.min(elapsed / totalMs, 0.95);
      setProgress(ratio);
    };
    tick();
    const interval = setInterval(tick, 500);
    return () => clearInterval(interval);
  }, [ready, moderated, error]);

  const persistPet = React.useCallback(async (options?: { redirect?: boolean; silent?: boolean; updateState?: boolean }) => {
    const redirect = options?.redirect !== false;
    const silent = options?.silent ?? false;
    const updateState = options?.updateState ?? false;

    if (!job || !job.assetUrl || !job.resultBlobName) {
      if (!silent) {
        Alert.alert('Still working', 'Please wait for the cartoon to finish before saving.');
      }
      return;
    }
    if (savingRef.current) return;
    if (savedJobIdRef.current === jobId) {
      return;
    }
    savingRef.current = true;
    if (updateState) setSaving(true);
    try {
      const accountId = accountIdParam || (await getGuestAccountId());
      const asset: PetAsset = {
        id: job.id,
        jobId,
        type: 'cartoon',
        assetUrl: job.assetUrl,
        blobName: job.resultBlobName,
        createdAt: new Date().toISOString(),
        species: job.species || speciesParam,
      };

      let targetPetId = petIdParam;
      if (targetPetId) {
        await upsertPet({
          id: targetPetId,
          name: petName,
          species: speciesParam,
          thumbnailImageUrl: job.assetUrl,
          generatedAssets: [asset],
        });
      } else {
        const created = await createPet({
          accountId,
          name: petName,
          species: speciesParam,
          thumbnailImageUrl: job.assetUrl,
          generatedAssets: [asset],
          userId: undefined,
        });
        targetPetId = created.id;
      }

      if (redirect) {
        savedJobIdRef.current = jobId;
        router.replace({
          pathname: '/store',
          params: targetPetId ? { petId: targetPetId } : undefined,
        });
      }
    } catch (err: any) {
      if (!silent) {
        Alert.alert('Unable to save pet', err?.message || 'Please try again.');
      }
    } finally {
      savingRef.current = false;
      if (updateState) setSaving(false);
    }
  }, [job, jobId, petIdParam, petName, speciesParam, router, accountIdParam]);

  const handleSave = React.useCallback(async () => {
    await persistPet({ redirect: true, silent: false, updateState: true });
  }, [persistPet]);

  React.useEffect(() => {
    return () => {
      void persistPet({ redirect: false, silent: true, updateState: false });
    };
  }, [persistPet]);

  const handleRegenerate = React.useCallback(async () => {
    const effectiveSource =
      job?.resultBlobName && (job.status === 'done' || job.status === 'succeeded')
        ? job.resultBlobName
        : srcBlobName;
    if (!jobId || !effectiveSource || !petIdParam) return;
    setRegenerating(true);
    setSelectedPromptIds([]);
    try {
      const basePromptMode =
        job?.resultBlobName && effectiveSource === job.resultBlobName ? 'cartoon' : 'photo';
      const basePrompt = buildCartoonizerBasePrompt({
        mode: basePromptMode,
        petName,
        species: speciesParam,
      });
      const next = await createCartoonizeJob(petIdParam, effectiveSource, 'default', petName, {
        basePrompt,
        userPrompt,
        species: speciesParam,
      });
      router.replace({
        pathname: '/pets/preview',
        params: {
          jobId: next.jobId,
          name: petName,
          species: speciesParam,
          petId: petIdParam,
          srcBlobName,
        },
      });
    } catch (err: any) {
      Alert.alert('Unable to regenerate', err?.message || 'Please try again.');
    } finally {
      setRegenerating(false);
    }
  }, [jobId, srcBlobName, petIdParam, petName, speciesParam, router, job, userPrompt]);

  const togglePrompt = React.useCallback((id: string) => {
    setSelectedPromptIds((prev) => (prev[0] === id ? [] : [id]));
  }, []);

  return (
    <ScrollView contentContainerStyle={[styles.wrap, isWideLayout && styles.wrapWide, isNarrowLayout && styles.wrapNarrow]}>
      <View style={styles.header}>
        <Text style={[styles.title, isNarrowLayout && styles.titleNarrow]}>Cartoon preview</Text>
      </View>

      <View style={[styles.contentRow, isWideLayout && styles.contentRowWide]}>
        <View style={[styles.card, isWideLayout && styles.cardWide]}>
          {moderated ? (
            <View style={styles.center}>
              <Text style={styles.alertTitle}>Content blocked</Text>
              <Text style={styles.dim}>{job.moderation?.reason || 'Our filters blocked this result.'}</Text>
            </View>
          ) : error ? (
            <View style={styles.center}>
              <Text style={styles.alertTitle}>{error}</Text>
            </View>
          ) : !ready ? (
            <View style={styles.center}>
              <View style={styles.progressTrack}>
                <View style={[styles.progressFill, { width: `${Math.round(progress * 100)}%` }]} />
              </View>
              <Text style={styles.funFact}>{funFacts[funFactIndex]}</Text>
            </View>
          ) : (
            <>
              <Image source={{ uri: job.assetUrl }} style={styles.preview} resizeMode="contain" />
              <Text style={styles.petName}>{petName}</Text>
            </>
          )}
        </View>

        <View style={[styles.actionColumn, isWideLayout && styles.actionColumnWide]}>
          {moderated ? (
            <TouchableOpacity style={styles.secondary} onPress={() => router.replace('/pets/new')}>
              <Text style={styles.secondaryText}>Try another photo</Text>
            </TouchableOpacity>
          ) : ready ? (
            <>
              <View style={styles.promptCard}>
                <Text style={styles.promptTitle}>Quick Edits • Select and Regenerate</Text>
                <View style={styles.promptChips}>
                  {promptOptions.map((opt) => {
                    const selected = selectedPromptIds.includes(opt.id);
                    return (
                      <TouchableOpacity
                        key={opt.id}
                        onPress={() => togglePrompt(opt.id)}
                        disabled={regenerating || saving}
                        style={[
                          styles.promptChip,
                          selected && styles.promptChipSelected,
                          (regenerating || saving) && { opacity: 0.6 },
                        ]}
                      >
                        <Text style={[styles.promptChipText, selected && styles.promptChipTextSelected]}>
                          {opt.label}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              </View>
              <TouchableOpacity
                style={[styles.secondary, regenerating && { opacity: 0.6 }]}
                onPress={handleRegenerate}
                disabled={regenerating}
              >
                <Text style={styles.secondaryText}>Regenerate</Text>
              </TouchableOpacity>
              <TouchableOpacity style={[styles.primary, saving && { opacity: 0.6 }]} onPress={handleSave} disabled={saving}>
                {saving ? <ActivityIndicator color="#fff" /> : <Text style={styles.primaryText}>Save & View Store</Text>}
              </TouchableOpacity>

              {canShare ? (
                <View style={styles.shareCard}>
                  <Text style={styles.shareTitle}>Share your cartoon</Text>
                  <Text style={styles.shareHint}>Opens a prefilled post you can edit before sharing.</Text>
                  {shareLoading ? (
                    <View style={styles.shareLoading}>
                      <ActivityIndicator size="small" color={Colors.primary} />
                      <Text style={styles.shareHint}>Preparing share link…</Text>
                    </View>
                  ) : shareError ? (
                    <Text style={styles.shareError}>{shareError}</Text>
                  ) : (
                    <View style={styles.shareButtons}>
                      {shareTargets.map((target) => {
                        const isDark = target.id === 'x';
                        const showLabel = target.id !== 'x';
                        return (
                          <TouchableOpacity
                            key={target.id}
                            style={[styles.shareButton, isDark && styles.shareButtonDark]}
                            onPress={() => handleShare(target)}
                          >
                            <View style={styles.shareButtonRow}>
                              {target.icon ? <Image source={target.icon} style={styles.shareIcon} /> : null}
                              {showLabel ? (
                                <Text style={[styles.shareButtonText, isDark && styles.shareButtonTextDark]}>
                                  {target.label}
                                </Text>
                              ) : null}
                            </View>
                          </TouchableOpacity>
                        );
                      })}
                    </View>
                  )}
                </View>
              ) : null}

              <View style={styles.mockupsSection}>
                <Text style={styles.mockupsTitle}>Available Products</Text>
                {storeError ? <Text style={styles.mockupsError}>{storeError}</Text> : null}
                {loadingCatalog || loadingStore ? (
                  <View style={styles.mockupsLoading}>
                    <ActivityIndicator size="small" color={Colors.primary} />
                    <Text style={styles.mockupsHint}>Loading mockups…</Text>
                  </View>
                ) : tiles.length ? (
                  <ScrollView
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    contentContainerStyle={styles.mockupsRow}
                  >
                    {tiles.map((tile) => {
                      const pending =
                        !tile.preview ||
                        tile.preview.status === 'rendering' ||
                        tile.preview.status === 'submitted';
                      const failed = tile.preview?.status === 'failed';
                      const uri = tile.preview?.imageUrls?.[0] || tile.asset.viewUrl || tile.asset.assetUrl;
                      return (
                        <TouchableOpacity
                          key={tile.id}
                          style={styles.mockupTile}
                          activeOpacity={0.9}
                          onPress={() => {
                            setDetailAssetId(tile.asset.assetId);
                            setDetailProductId(tile.product?.id ?? null);
                            setDetailVariantId(tile.variant?.id ?? null);
                          }}
                        >
                          <View style={styles.mockupImageWrap}>
                            <RemoteImage source={{ uri }} style={styles.mockupImage} contentFit="cover" />
                            {pending ? (
                              <View style={styles.mockupStatus}>
                                <ActivityIndicator size="small" color="#fff" />
                              </View>
                            ) : null}
                            {failed ? <Text style={styles.mockupStatusText}>Mockup failed</Text> : null}
                          </View>
                          <Text style={styles.mockupLabel} numberOfLines={1}>
                            {tile.product?.name}
                          </Text>
                        </TouchableOpacity>
                      );
                    })}
                  </ScrollView>
                ) : (
                  <Text style={styles.mockupsHint}>Mockups will appear here shortly.</Text>
                )}
              </View>
            </>
          ) : null}
        </View>
      </View>

      <TouchableOpacity style={styles.link} onPress={() => router.push('/pets')}>
        <Text style={styles.linkText}>Back to pets</Text>
      </TouchableOpacity>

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
              storeScope: 'asset',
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
            source: 'preview_page',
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
    backgroundColor: '#fff',
    borderRadius: 24,
    padding: 32,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: '#e5e7eb',
    gap: 20,
    maxWidth: 1200,
    width: '100%',
    alignSelf: 'center',
  },
  wrapWide: {
    gap: 24,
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
  header: {
    gap: 8,
  },
  contentRow: {
    width: '100%',
    gap: 24,
  },
  contentRowWide: {
    flexDirection: 'row',
    alignItems: 'stretch',
    gap: 32,
  },
  card: {
    borderRadius: 24,
    borderWidth: 1,
    borderColor: '#e5e7eb',
    padding: 24,
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 300,
    backgroundColor: '#f8fafc',
    width: '100%',
    alignSelf: 'stretch',
  },
  cardWide: {
    flex: 1,
    maxWidth: 640,
    minHeight: 420,
  },
  center: {
    alignItems: 'center',
    gap: 8,
    width: '100%',
  },
  dim: {
    color: Colors.dim,
    textAlign: 'center',
  },
  alertTitle: {
    color: Colors.error ?? '#b00020',
    fontWeight: '700',
    textAlign: 'center',
  },
  preview: {
    width: '100%',
    maxWidth: 380,
    aspectRatio: 1,
    borderRadius: 16,
    marginBottom: 12,
    alignSelf: 'center',
  },
  petName: {
    fontSize: 20,
    fontWeight: '700',
    color: Colors.text,
  },
  actionColumn: {
    width: '100%',
    gap: 16,
  },
  actionColumnWide: {
    flex: 1,
    maxWidth: 400,
    paddingLeft: 32,
    alignSelf: 'stretch',
    justifyContent: 'flex-start',
    flexShrink: 0,
  },
  progressTrack: {
    width: '100%',
    maxWidth: 360,
    minWidth: 220,
    height: 12,
    borderRadius: 999,
    backgroundColor: '#e2e8f0',
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: '#cbd5f5',
    alignSelf: 'center',
  },
  progressFill: {
    height: '100%',
    backgroundColor: Colors.primary,
    borderRadius: 999,
  },
  funFact: {
    marginTop: 16,
    fontSize: 14,
    color: Colors.dim,
    textAlign: 'center',
    fontWeight: '500',
    maxWidth: 360,
    width: '100%',
  },
  promptCard: {
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#e5e7eb',
    padding: 14,
    backgroundColor: '#fff',
    gap: 10,
  },
  promptTitle: {
    fontWeight: '700',
    color: Colors.text,
  },
  promptChips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  promptChip: {
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: '#e5e7eb',
    backgroundColor: '#f8fafc',
  },
  promptChipSelected: {
    borderColor: Colors.primary,
    backgroundColor: '#e9f0ff',
  },
  promptChipText: {
    fontSize: 13,
    fontWeight: '600',
    color: Colors.text,
  },
  promptChipTextSelected: {
    color: Colors.primary,
  },
  shareCard: {
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#e5e7eb',
    padding: 14,
    backgroundColor: '#fff',
    gap: 8,
  },
  shareTitle: {
    fontWeight: '700',
    color: Colors.text,
  },
  shareHint: {
    fontSize: 12,
    color: Colors.dim,
  },
  shareLoading: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  shareError: {
    fontSize: 12,
    fontWeight: '600',
    color: Colors.error ?? '#b00020',
  },
  shareButtons: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  shareButtonRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  shareButton: {
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: '#e5e7eb',
    backgroundColor: '#f8fafc',
  },
  shareButtonDark: {
    backgroundColor: '#0f172a',
    borderColor: '#0f172a',
  },
  shareButtonText: {
    fontSize: 13,
    fontWeight: '600',
    color: Colors.text,
  },
  shareButtonTextDark: {
    color: '#fff',
  },
  shareIcon: {
    width: 18,
    height: 18,
    resizeMode: 'contain',
  },
  primary: {
    backgroundColor: Colors.primary,
    paddingVertical: 14,
    borderRadius: 999,
    alignItems: 'center',
    width: '100%',
  },
  primaryText: {
    color: '#fff',
    fontWeight: '700',
  },
  secondary: {
    paddingVertical: 12,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: Colors.primary,
    alignItems: 'center',
  },
  secondaryText: {
    color: Colors.primary,
    fontWeight: '700',
  },
  mockupsSection: {
    gap: 10,
  },
  mockupsTitle: {
    fontWeight: '700',
    color: Colors.text,
  },
  mockupsRow: {
    gap: 12,
    paddingRight: 8,
  },
  mockupTile: {
    width: 110,
    gap: 6,
  },
  mockupImageWrap: {
    width: '100%',
    aspectRatio: 1,
    borderRadius: 12,
    overflow: 'hidden',
    backgroundColor: '#f8fafc',
    borderWidth: 1,
    borderColor: '#e5e7eb',
  },
  mockupImage: {
    width: '100%',
    height: '100%',
  },
  mockupLabel: {
    fontSize: 12,
    fontWeight: '600',
    color: Colors.text,
  },
  mockupStatus: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(15,23,42,0.45)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  mockupStatusText: {
    color: Colors.dim,
    fontSize: 11,
    textAlign: 'center',
  },
  mockupsHint: {
    color: Colors.dim,
    fontSize: 12,
  },
  mockupsError: {
    color: Colors.error ?? '#b00020',
    fontSize: 12,
    fontWeight: '600',
  },
  mockupsLoading: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  link: {
    alignSelf: 'flex-start',
  },
  linkText: {
    color: Colors.primary,
    fontWeight: '700',
  },
});
