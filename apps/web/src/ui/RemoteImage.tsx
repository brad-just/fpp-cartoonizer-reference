import * as React from 'react';
import { ActivityIndicator, Platform, StyleProp, StyleSheet, View, ViewStyle, ImageStyle } from 'react-native';
import { Image } from 'expo-image';

import { Colors } from '@shared/ui/colors';
import { resolveApiBase } from '@shared/lib/api.base';
import { buildAuthHeaders } from '@shared/lib/session';

type ExpoImageProps = React.ComponentProps<typeof Image>;

type RemoteImageProps = Omit<ExpoImageProps, 'style'> & {
  style?: StyleProp<ViewStyle>;
  imageStyle?: StyleProp<ImageStyle>;
  indicatorColor?: string;
  showIndicator?: boolean;
  showPlaceholder?: boolean;
};

const DEFAULT_PLACEHOLDER = 'L5H2EC=PM+yV0g-mq.wG9c010J}I';
const API_BASE = resolveApiBase().replace(/\/+$/, '');
const urlCache = new Map<string, string>();

function extractUri(source: ExpoImageProps['source']): string | null {
  if (!source) return null;
  if (Array.isArray(source)) {
    const first = source[0] as any;
    return typeof first?.uri === 'string' ? first.uri : null;
  }
  if (typeof source === 'object' && 'uri' in source && typeof (source as any).uri === 'string') {
    return (source as any).uri;
  }
  return null;
}

export function RemoteImage({
  style,
  imageStyle,
  indicatorColor = Colors.primary,
  showIndicator = true,
  transition = 200,
  cachePolicy = 'memory-disk',
  placeholder,
  showPlaceholder = true,
  onLoadStart,
  onLoadEnd,
  onError,
  ...imageProps
}: RemoteImageProps) {
  const [loading, setLoading] = React.useState(true);
  const sourceUri = React.useMemo(() => extractUri(imageProps.source), [imageProps.source]);
  const needsAuthHeaders = React.useMemo(() => {
    if (!sourceUri) return false;
    if (API_BASE && sourceUri.startsWith(API_BASE)) return true;
    return sourceUri.includes('/api/images');
  }, [sourceUri]);

  const resolvedPlaceholder = showPlaceholder ? placeholder ?? DEFAULT_PLACEHOLDER : undefined;
  const [authHeaders, setAuthHeaders] = React.useState<Record<string, string> | null>(null);
  const [resolvedUri, setResolvedUri] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (!needsAuthHeaders) {
      setAuthHeaders(null);
      setResolvedUri(null);
      return;
    }
    let cancelled = false;
    (async () => {
      try {
        const headers = await buildAuthHeaders();
        if (!cancelled) {
          setAuthHeaders(headers);
        }
      } catch (err) {
        console.warn('[RemoteImage:web] auth header build failed', err);
        if (!cancelled) setAuthHeaders({});
      }
    })();
    return () => {
      cancelled = true;
      setAuthHeaders(null);
      setResolvedUri(null);
    };
  }, [needsAuthHeaders, sourceUri]);

  // On web, resolve a SAS URL via the API (JSON first, redirect fallback) so the final blob load is headerless.
  React.useEffect(() => {
    if (Platform.OS !== 'web' || !needsAuthHeaders) {
      setResolvedUri(null);
      setLoading(false);
      return;
    }
    let cancelled = false;
    (async () => {
      if (!authHeaders || !sourceUri) return;
      try {
        // First attempt: ask the API for a JSON-resolved SAS URL to avoid opaque redirects.
        const resolver = new URL(sourceUri);
        resolver.searchParams.set('resolve', '1');
        const cacheKey = resolver.toString();
        const cached = urlCache.get(cacheKey);
        if (cached) {
          setResolvedUri(cached);
          return;
        }

        const res = await fetch(cacheKey, {
          method: 'GET',
          headers: { ...authHeaders, accept: 'application/json' },
          redirect: 'manual',
        });
        if (cancelled) return;

        if (res.status === 200) {
          const data = await res.json().catch(() => null);
          const urlFromJson = (data && typeof data.url === 'string' && data.url) || null;
          if (urlFromJson) {
            urlCache.set(cacheKey, urlFromJson);
            setResolvedUri(urlFromJson);
            return;
          }
        }

        // Fallback: manual redirect so we can read Location if exposed.
        const resManual = await fetch(sourceUri, { method: 'GET', headers: authHeaders, redirect: 'manual' });
        if (cancelled) return;

        const status = resManual.status;
        const location = resManual.headers.get('location') || resManual.headers.get('Location');
        const redirectUrl = location || (resManual.url && resManual.url !== sourceUri ? resManual.url : null);

        if (redirectUrl) {
          setResolvedUri(redirectUrl);
          return;
        }

        console.warn('[RemoteImage:web] Unable to resolve image URL', { status });
        setResolvedUri(null);
        setLoading(false);
      } catch (err) {
        if (cancelled) return;
        console.warn('[RemoteImage:web] resolveUrl failed', err);
        setResolvedUri(null);
        setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [authHeaders, needsAuthHeaders, sourceUri]);

  const resolvedSource = React.useMemo(() => {
    if (Platform.OS === 'web') {
      if (resolvedUri) return { uri: resolvedUri } as any;
      if (needsAuthHeaders) return null;
      return imageProps.source;
    }

    if (!needsAuthHeaders) {
      return imageProps.source;
    }
    if (!authHeaders) {
      return null;
    }

    const mergeHeaders = (entry: any) => {
      if (!entry || typeof entry !== 'object') {
        return entry;
      }
      if (typeof entry.uri === 'string') {
        return {
          ...entry,
          headers: {
            ...(entry.headers || {}),
            ...authHeaders,
          },
        };
      }
      return entry;
    };

    if (Array.isArray(imageProps.source)) {
      return imageProps.source.map((entry) => mergeHeaders(entry));
    }

    if (typeof imageProps.source === 'object' && imageProps.source !== null) {
      return mergeHeaders(imageProps.source);
    }

    const uri = sourceUri;
    if (!uri) return imageProps.source;
    return { uri, headers: { ...authHeaders } };
  }, [needsAuthHeaders, authHeaders, imageProps.source, sourceUri, resolvedUri]);

  const handleLoadStart = React.useCallback(
    (event: Parameters<NonNullable<ExpoImageProps['onLoadStart']>>[0]) => {
      setLoading(true);
      onLoadStart?.(event);
    },
    [onLoadStart]
  );

  const handleLoadEnd = React.useCallback(
    (event: Parameters<NonNullable<ExpoImageProps['onLoadEnd']>>[0]) => {
      setLoading(false);
      onLoadEnd?.(event);
    },
    [onLoadEnd]
  );

  const handleError = React.useCallback(
    (event: Parameters<NonNullable<ExpoImageProps['onError']>>[0]) => {
      const uri = resolvedUri || sourceUri || extractUri(imageProps.source);
      console.error('[RemoteImage:web] load failed', uri, event?.nativeEvent);
      onError?.(event);
    },
    [onError, imageProps.source, resolvedUri, sourceUri]
  );

  const canRenderImage = React.useMemo(() => {
    if (Platform.OS === 'web') {
      return !needsAuthHeaders || (!!authHeaders && !!resolvedUri);
    }
    return !needsAuthHeaders || !!authHeaders;
  }, [needsAuthHeaders, authHeaders, resolvedUri]);

  const placeholderProp = React.useMemo(() => {
    if (!resolvedPlaceholder) return undefined;
    if (Platform.OS === 'web' && typeof resolvedPlaceholder === 'string') {
      return { blurhash: resolvedPlaceholder } as any;
    }
    return resolvedPlaceholder;
  }, [resolvedPlaceholder]);

  return (
    <View style={[styles.container, style]}>
      {canRenderImage ? (
        <Image
          {...imageProps}
          source={resolvedSource ?? imageProps.source}
          style={[StyleSheet.absoluteFillObject, imageStyle]}
          transition={transition}
          cachePolicy={cachePolicy}
          placeholder={placeholderProp}
          onLoadStart={handleLoadStart}
          onLoadEnd={handleLoadEnd}
          onError={handleError}
        />
      ) : null}
      {showIndicator && loading ? (
        <View style={styles.loader}>
          <ActivityIndicator color={indicatorColor} />
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    position: 'relative',
    overflow: 'hidden',
  },
  loader: {
    ...StyleSheet.absoluteFillObject,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
