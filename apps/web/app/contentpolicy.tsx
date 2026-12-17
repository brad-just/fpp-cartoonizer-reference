import * as React from 'react';
import { LegalDocumentPage } from '@web/components/LegalDocumentPage';

export default function ContentPolicyScreen() {
  return (
    <LegalDocumentPage
      pageTitle="Content & IP Policy"
      pageSubtitle="Rules for uploads, copyrights, and acceptable content."
      idCandidates={['content-ip']}
      titleKeywords={['content', 'ip']}
    />
  );
}
