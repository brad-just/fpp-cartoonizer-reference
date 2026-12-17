import * as React from 'react';
import {
  View,
  Text,
  ActivityIndicator,
  Image,
  StyleSheet,
  TouchableOpacity,
  TextInput,
  ScrollView,
} from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { ScreenHeader } from '@/ui/ScreenHeader';
import { ScreenFooter, FooterSpacer } from '@/ui/ScreenFooter';
import { getJob, createCartoonizeJob } from '@/lib/api.extra';
import { buildCartoonizerBasePrompt } from '@/lib/prompts';
import { createPet, type Pet, type PetAsset, upsertPet } from '@/lib/petsApi';
import { Colors } from '@/ui/colors';
import { getGuestAccountId } from '@/lib/session';
import { useLegalDocuments } from '@/hooks/useLegalDocuments';
import { LegalConsentCard } from '@/ui/LegalConsentCard';
import { LegalDocumentModal } from '@/ui/LegalDocumentModal';
import { isDocumentAccepted, getContentIpAcceptance } from '@/lib/legalHelpers';

type JobStatus = 'queued' | 'running' | 'done' | 'failed' | 'succeeded' | 'moderated';
type Job = {
  id: string;
  status: JobStatus;
  resultBlobName?: string;
  assetUrl?: string;
  err?: string;
  species?: string;
  moderation?: {
    reason?: string;
  };
};

function asString(v: any): string | undefined {
  if (typeof v === 'string') return v;
  if (Array.isArray(v) && typeof v[0] === 'string') return v[0];
  if (v != null && v !== '') return String(v);
  return undefined;
}

async function fetchJob(jobId: string): Promise<Job | null> {
  const j = await getJob(jobId).catch((e: any) => {
    throw new Error(String(e?.message || e));
  });
  return j as Job;
}

export default function Preview() {
  const router = useRouter();
  const params = useLocalSearchParams<{
    jobId?: string;
    name?: string;
    species?: string;
    accountId?: string;
    anonId?: string; // compat
    petId?: string;
    srcBlobName?: string;
  }>();

  const petName = (asString((params as any).name)?.trim() || 'Your pet');
  const speciesParam = asString((params as any).species) || 'Other';

  const initialJobId =
    asString((params as any).jobId) ||
    asString((params as any).id) ||
    asString((params as any).job) ||
    asString((params as any).job_id) ||
    '';

  const [jobId, setJobId] = React.useState(initialJobId);

  const accountIdParam =
    asString((params as any).accountId) ||
    asString((params as any).anonId) ||
    undefined;

  const petIdParam = asString((params as any).petId);
  const srcBlobName = asString((params as any).srcBlobName);

  const [job, setJob] = React.useState<Job | null>(null);
  const [error, setErr] = React.useState<string | null>(null);
  const [prompt, setPrompt] = React.useState('');
  const [saving, setSaving] = React.useState(false);
  const [regenerating, setRegenerating] = React.useState(false);
  const [assetHistory, setAssetHistory] = React.useState<PetAsset[]>([]);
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
  const pendingLegalDocs = React.useMemo(
    () => filteredLegalDocs.filter((doc) => !isDocumentAccepted(doc)),
    [filteredLegalDocs]
  );
  const pendingLegalIds = React.useMemo(
    () => pendingLegalDocs.map((doc) => doc.id),
    [pendingLegalDocs]
  );
  const legalReady = !legalLoading && !legalError;
  const legalSelectionsComplete = pendingLegalIds.every((id) => legalSelections[id]);
  const contentIpAcceptance = React.useMemo(
    () => getContentIpAcceptance(legalDocuments),
    [legalDocuments]
  );

  // simple poller
  const sessionRef = React.useRef(0);
  const timerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);

  const refresh = React.useCallback(async () => {
    if (!jobId) return;
    const sess = ++sessionRef.current;
    try {
      const j = await fetchJob(jobId);
      if (sessionRef.current !== sess) return;
      setJob(j);
      setErr(j?.status === 'moderated' ? null : j?.err || null);
      if (j?.status === 'queued' || j?.status === 'running') {
        timerRef.current && clearTimeout(timerRef.current);
        timerRef.current = setTimeout(refresh, 1100);
      }
    } catch (e: any) {
      setErr(String(e?.message || e));
    }
  }, [jobId]);

  React.useEffect(() => {
    refresh();
    return () => {
      timerRef.current && clearTimeout(timerRef.current);
    };
  }, [refresh]);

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

  const ready = job?.status === 'succeeded' || job?.status === 'done';
  const disabledNext = !ready || saving;
  const regenerateDisabled =
    regenerating || saving || !legalReady || (pendingLegalDocs.length > 0 && !legalSelectionsComplete);

  React.useEffect(() => {
    if (!job || !ready || !job.assetUrl) return;
    setAssetHistory((prev) => {
      const key = job.id || job.jobId;
      const exists = prev.some((asset) => asset.jobId === job.id || asset.id === key);
      if (exists) return prev;
      const speciesForAsset = job.species || speciesParam;
      const next: PetAsset = {
        id: job.id,
        jobId,
        type: 'cartoon',
        assetUrl: job.assetUrl,
        blobName: job.resultBlobName,
        createdAt: new Date().toISOString(),
        prompt: prompt || undefined,
        sourceBlobName: srcBlobName,
        species: speciesForAsset,
        contentIpAcceptance: contentIpAcceptance || undefined,
      };
      return [...prev, next];
    });
  }, [job, ready, job?.assetUrl, job?.resultBlobName, jobId, prompt, srcBlobName, contentIpAcceptance]);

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

  const onRegenerate = React.useCallback(async () => {
    // Prefer refining from the latest cartoon result; fall back to original upload
    const effectiveSource =
      (job?.resultBlobName && (job?.status === 'succeeded' || job?.status === 'done'))
        ? job.resultBlobName
        : srcBlobName;

    if (!petIdParam || !effectiveSource) {
      router.back();
      return;
    }
    try {
      setRegenerating(true);
      setErr(null);
      if (!legalReady) {
        setErr('Please wait for the Content & IP Rules to load.');
        return;
      }
      const docsNeedingConsent = pendingLegalDocs;
      if (docsNeedingConsent.length) {
        const missing = docsNeedingConsent.filter((doc) => !legalSelections[doc.id]);
        if (missing.length) {
          setErr('Please agree to the Content & IP Rules before generating.');
          return;
        }
        try {
          await acceptLegalDocuments({
            documentIds: docsNeedingConsent.map((doc) => doc.id),
          });
          setLegalSelections({});
        } catch (err: any) {
          setErr(err?.message || 'Unable to record agreement. Please try again.');
          return;
        }
      }
      const basePromptMode: 'photo' | 'cartoon' =
        job?.resultBlobName && effectiveSource === job.resultBlobName ? 'cartoon' : 'photo';
      const basePrompt = buildCartoonizerBasePrompt({
        mode: basePromptMode,
        petName,
        species: speciesParam,
      });
      if (job && (job.status === 'done' || job.status === 'succeeded') && job.assetUrl) {
        setAssetHistory((prev) => {
          const key = job.id || job.jobId;
          const exists = prev.some((asset) => asset.jobId === job.id || asset.id === key);
          if (exists) return prev;
          const speciesForAsset = job.species || speciesParam;
          return [
            ...prev,
            {
              id: job.id,
              jobId,
              type: 'cartoon',
              assetUrl: job.assetUrl,
              blobName: job.resultBlobName,
              createdAt: new Date().toISOString(),
              prompt: prompt || undefined,
              sourceBlobName: srcBlobName,
              species: speciesForAsset,
              contentIpAcceptance: contentIpAcceptance || undefined,
            },
          ];
        });
      }
      setJob(null);
      const { jobId: newJobId } = await createCartoonizeJob(
        petIdParam,
        effectiveSource,
        'default',
        petName,
        {
          basePrompt,
          // pass the user's incremental edit prompt (optional)
          userPrompt: (prompt || '').trim() || undefined,
          species: speciesParam,
          contentIpAcceptance,
        }
      );
      setJobId(newJobId);
      refresh();
    } catch (e: any) {
      setErr(e?.message || 'Failed to start a new render');
    } finally {
      setRegenerating(false);
    }
  }, [
    petIdParam,
    srcBlobName,
    job,
    prompt,
    refresh,
    router,
    pendingLegalDocs,
    legalReady,
    legalSelections,
    acceptLegalDocuments,
    contentIpAcceptance,
  ]);

  const onNext = React.useCallback(async () => {
    if (!job || !ready) return;
    if (saving) return;

    setSaving(true);
    try {
      const accountId = accountIdParam || (await getGuestAccountId());
      const nowAsset: PetAsset = {
        id: job.id,
        jobId,
        type: 'cartoon',
        assetUrl: job.assetUrl!,
        blobName: job.resultBlobName!,
        createdAt: new Date().toISOString(),
        prompt: prompt || undefined,
        species: job.species || speciesParam,
        contentIpAcceptance: contentIpAcceptance || undefined,
      };
      const assets = (() => {
        const seen = new Set<string>();
        const out: PetAsset[] = [];
        const add = (asset: PetAsset | null | undefined) => {
          if (!asset) return;
          const key = asset.jobId || asset.blobName || asset.id;
          if (!key || seen.has(key)) return;
          seen.add(key);
          out.push(asset);
        };
        assetHistory.forEach((a) => add(a));
        add(nowAsset);
        return out;
      })();

      let petId = petIdParam;
      let savedPet: Pet;
      if (petId) {
        savedPet = await upsertPet({
          id: petId,
          name: petName || undefined,
          species: speciesParam,
          thumbnailImageUrl: job.assetUrl!,
          generatedAssets: assets,
        });
      } else {
        const created = await createPet({
          accountId,
          name: petName || 'My Pet',
          species: speciesParam,
          thumbnailImageUrl: job.assetUrl!,
          generatedAssets: assets,
          userId: undefined,
          petId: petIdParam,
        });
        savedPet = created as Pet;
        petId = savedPet.id;
      }

      if (petId) {
        router.push({ pathname: '/(tabs)/store', params: { petId } });
      } else {
        router.push('/(tabs)/store');
      }
    } catch (e: any) {
      const msg = e?.message || 'Failed to save your pet';
      setErr(msg);
    } finally {
      setSaving(false);
    }
  }, [
    job,
    ready,
    saving,
    accountIdParam,
    jobId,
    petIdParam,
    petName,
    speciesParam,
    router,
    assetHistory,
    prompt,
    contentIpAcceptance,
  ]);

  return (
    <View style={styles.screen}>
      <ScreenHeader title="Preview" onBack={() => router.back()} />

      <ScrollView contentContainerStyle={styles.content}>
        {/* Preview image */}
        <View style={styles.card}>
          {!job ? (
            <View style={[styles.center, { height: 220 }]}>
              <ActivityIndicator />
              <Text style={styles.dim}>Starting…</Text>
            </View>
          ) : job?.status === 'moderated' ? (
            <View style={[styles.center, styles.moderatedWrap]}>
              <Ionicons name="shield-checkmark" size={36} color="#F59E0B" />
              <Text style={styles.moderatedTitle}>Content Blocked</Text>
              <Text style={styles.moderatedText}>
                {job?.moderation?.reason || 'Our safety filters blocked this result. Try a different prompt.'}
              </Text>
            </View>
          ) : error ? (
            <View style={[styles.center, { gap: 8, paddingVertical: 24 }]}>
              <Ionicons name="alert-circle" size={20} color={Colors.error ?? '#B00020'} />
              <Text style={{ color: Colors.error ?? '#B00020', fontWeight: '700' }}>{error}</Text>
            </View>
          ) : !ready ? (
            <View style={[styles.center, { gap: 8, paddingVertical: 24 }]}>
              <ActivityIndicator />
              <Text style={styles.dim}>Cartoonizing {petName}. This might take few minutes…</Text>
              <Text style={styles.dimSmall}>{job?.status}</Text>
            </View>
          ) : (
            <>
              <Image source={{ uri: job.assetUrl! }} style={styles.img} resizeMode="contain" />
              <Text style={styles.name}>{petName}</Text>
            </>
          )}
        </View>

        {/* Prompt / tweaks */}
        <View style={styles.card}>
          <Text style={styles.label}>Prompt (optional)</Text>
          <TextInput
            value={prompt}
            onChangeText={setPrompt}
            placeholder="e.g., add a blue bandana"
            placeholderTextColor={Colors.placeholder}
            style={styles.input}
          />
        </View>

        <LegalConsentCard
          documents={filteredLegalDocs}
          pendingDocuments={pendingLegalDocs}
          selections={legalSelections}
          onToggle={handleLegalToggle}
          onViewDocument={handleViewLegalDoc}
          loading={legalLoading}
          error={legalError}
          disabled={regenerating}
        />

        {/* Actions */}
        <View style={styles.actionsRow}>
          <TouchableOpacity
            onPress={onRegenerate}
            disabled={regenerateDisabled}
            style={[styles.btnOutline, regenerateDisabled && { opacity: 0.5 }]}
          >
            <Text style={styles.btnOutlineText}>{regenerating ? 'Regenerating…' : 'Regenerate'}</Text>
          </TouchableOpacity>

          <TouchableOpacity
            onPress={onNext}
            disabled={disabledNext}
            style={[styles.btnPrimary, disabledNext && { opacity: 0.5 }]}
          >
            <Text style={styles.btnPrimaryText}>Save</Text>
          </TouchableOpacity>
        </View>

        <FooterSpacer />
      </ScrollView>

      <LegalDocumentModal
        visible={legalModalVisible}
        documents={filteredLegalDocs}
        activeDocumentId={legalModalDoc}
        onSelectDocument={(docId) => setLegalModalDoc(docId)}
        onDismiss={() => setLegalModalVisible(false)}
      />

      <ScreenFooter />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: Colors.bg },
  content: { padding: 16, gap: 16, paddingBottom: 32 },

  card: {
    backgroundColor: Colors.card ?? '#FFFFFF',
    borderRadius: 14,
    padding: 12,
    gap: 8,
    shadowColor: '#000',
    shadowOpacity: 0.05,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 3 },
  },
  center: { alignItems: 'center', justifyContent: 'center' },
  img: { width: '100%', height: 220, borderRadius: 10, backgroundColor: '#F3F4F6' },
  name: { marginTop: 8, fontWeight: '800', color: Colors.text, fontSize: 18, textAlign: 'center' },

  label: { fontWeight: '800', color: Colors.text },
  input: {
    backgroundColor: '#fff',
    borderRadius: 12,
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderWidth: 1,
    borderColor: Colors.border,
    color: Colors.text,
  },
  help: { color: Colors.dim, fontSize: 12 },
  dim: { color: Colors.dim, marginTop: 8, textAlign: 'center' },
  dimSmall: { color: Colors.dim, fontSize: 12, textAlign: 'center' },

  actionsRow: { flexDirection: 'row', gap: 12 },

  // Style-guide orange for primary
  btnPrimary: {
    flex: 1,
    backgroundColor: Colors.accent, // exact brand orange
    borderRadius: 12,
    paddingVertical: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  btnPrimaryText: { color: '#1F2937', fontWeight: '800', fontSize: 16 },

  btnOutline: {
    flex: 1,
    borderWidth: 1,
    borderColor: Colors.primary,
    borderRadius: 12,
    paddingVertical: 14,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#fff',
  },
  btnOutlineText: { color: Colors.primary, fontWeight: '800', fontSize: 16 },
  moderatedWrap: {
    gap: 8,
    paddingVertical: 32,
    paddingHorizontal: 12,
  },
  moderatedTitle: {
    fontWeight: '800',
    fontSize: 18,
    color: '#F59E0B',
  },
  moderatedText: {
    textAlign: 'center',
    color: Colors.dim,
    fontSize: 14,
  },
});
