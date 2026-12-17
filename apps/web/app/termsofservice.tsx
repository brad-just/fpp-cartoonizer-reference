import * as React from 'react';
import { LegalDocumentPage } from '@web/components/LegalDocumentPage';

export default function TermsOfServiceScreen() {
  return (
    <LegalDocumentPage
      pageTitle="Terms of Service"
      pageSubtitle="The terms that govern using Furrywise."
      idCandidates={['terms-of-use']}
      titleKeywords={['terms']}
    />
  );
}
