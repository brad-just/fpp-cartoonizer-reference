// apps/mobile/app/--/expo-auth-session.tsx
import { useEffect } from 'react';
import * as WebBrowser from 'expo-web-browser';
import { useRouter } from 'expo-router';

export default function AuthSessionSink() {
  const router = useRouter();

  useEffect(() => {
    WebBrowser.maybeCompleteAuthSession();

    const id = setTimeout(() => {
      if (router.canGoBack()) {
        router.back();
      } else {
        router.replace('/login');
      }
    }, 0);

    return () => clearTimeout(id);
  }, [router]);

  return null;
}
