import * as React from 'react';
import {
  ActivityIndicator,
  StyleProp,
  StyleSheet,
  View,
  ViewStyle,
  ImageStyle,
} from 'react-native';
import { Image } from 'expo-image';

import { Colors } from '@/ui/colors';
import { resolveApiBase } from '@/lib/api.base';
import { buildAuthHeaders } from '@/lib/session';

type ExpoImageProps = React.ComponentProps<typeof Image>;

type RemoteImageProps = Omit<ExpoImageProps, 'style'> & {
  /**
   * Style applied to the container View. Use this instead of the native Image style.
   */
  style?: StyleProp<ViewStyle>;
  /**
   * Additional styles for the underlying Expo Image component.
   */
  imageStyle?: StyleProp<ImageStyle>;
  /**
   * Spinner color while loading.
   */
  indicatorColor?: string;
  /**
   * Toggle to hide the spinner even when an image is loading.
   */
  showIndicator?: boolean;
  /**
   * Toggle to hide the blurred placeholder while loading.
   */
  showPlaceholder?: boolean;
};

const DEFAULT_PLACEHOLDER = 'L5H2EC=PM+yV0g-mq.wG9c010J}I';
const API_BASE = resolveApiBase().replace(/\/+$/, '');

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
  onLoadStart,
  onLoadEnd,
  showPlaceholder = true,
  ...imageProps
}: RemoteImageProps) {
  const [loading, setLoading] = React.useState(true);
  const resolvedPlaceholder = showPlaceholder ? placeholder ?? DEFAULT_PLACEHOLDER : undefined;
  const sourceUri = React.useMemo(() => extractUri(imageProps.source), [imageProps.source]);
  const needsAuthHeaders = React.useMemo(() => {
    if (!sourceUri) return false;
    if (API_BASE && sourceUri.startsWith(API_BASE)) return true;
    // Handle local dev URLs that still hit /api/images but may not share the same base
    return sourceUri.includes('/api/images');
  }, [sourceUri]);
  const [authHeaders, setAuthHeaders] = React.useState<Record<string, string> | null>(null);

  React.useEffect(() => {
    if (!needsAuthHeaders) {
      setAuthHeaders(null);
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
        console.warn('[RemoteImage] auth header build failed', err);
        if (!cancelled) {
          setAuthHeaders({});
        }
      }
    })();
    return () => {
      cancelled = true;
      setAuthHeaders(null);
    };
  }, [needsAuthHeaders, sourceUri]);

  const resolvedSource = React.useMemo(() => {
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
  }, [needsAuthHeaders, authHeaders, imageProps.source, sourceUri]);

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

  const canRenderImage = !needsAuthHeaders || !!authHeaders;

  return (
    <View style={[styles.container, style]}>
      {canRenderImage ? (
        <Image
          {...imageProps}
          source={resolvedSource ?? imageProps.source}
          style={[StyleSheet.absoluteFillObject, imageStyle]}
          transition={transition}
          cachePolicy={cachePolicy}
          placeholder={resolvedPlaceholder}
          onLoadStart={handleLoadStart}
          onLoadEnd={handleLoadEnd}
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
