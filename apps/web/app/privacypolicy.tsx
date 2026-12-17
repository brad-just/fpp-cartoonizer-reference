import * as React from 'react';
import { LegalDocumentPage } from '@web/components/LegalDocumentPage';

export default function PrivacyPolicyScreen() {
  return (
    <LegalDocumentPage
      pageTitle="Privacy Policy"
      pageSubtitle="How we collect, use, and protect your information."
      idCandidates={['privacy-policy']}
      titleKeywords={['privacy']}
    />
  );
}
