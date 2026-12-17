import * as React from 'react';
import { ScrollViewStyleReset } from 'expo-router/html';

// Analytics is off unless you set your own IDs when building.
const GA_ID = process.env.EXPO_PUBLIC_GA_MEASUREMENT_ID;
const ADS_ID = process.env.EXPO_PUBLIC_GOOGLE_ADS_ID;

export default function Root({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <head>
        <meta charSet="utf-8" />
        <meta httpEquiv="X-UA-Compatible" content="IE=edge" />
        <meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1, shrink-to-fit=no" />
        <ScrollViewStyleReset />
        {GA_ID ? (
          <>
            {/* Google tag with Consent Mode v2 - loads immediately but defaults to denied */}
            <script async src={`https://www.googletagmanager.com/gtag/js?id=${GA_ID}`} />
            <script dangerouslySetInnerHTML={{ __html: `
              window.dataLayer = window.dataLayer || [];
              function gtag(){dataLayer.push(arguments);}
              window.gtag = gtag;

              // Default consent to denied for CCPA compliance
              gtag('consent', 'default', {
                'ad_storage': 'denied',
                'ad_user_data': 'denied',
                'ad_personalization': 'denied',
                'analytics_storage': 'denied',
                'wait_for_update': 500
              });

              gtag('js', new Date());
              gtag('config', '${GA_ID}');
              ${ADS_ID ? `gtag('config', '${ADS_ID}');` : ''}
            ` }} />
          </>
        ) : null}
        {/* Absolute paths so crawlers always hit the real file; cache-bust with ?v=2 */}
        <link rel="icon" href="/favicon.ico?v=2" sizes="any" type="image/x-icon" />
        <link rel="icon" href="/favicon-32.png?v=2" sizes="32x32" type="image/png" />
        <link rel="apple-touch-icon" href="/favicon-32.png?v=2" />
        <style dangerouslySetInnerHTML={{ __html: `
          html, body, #root {
            overflow-x: hidden;
            max-width: 100vw;
          }
        ` }} />
      </head>
      <body>{children}</body>
    </html>
  );
}
