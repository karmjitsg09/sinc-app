import React from 'react';
import { LEGAL_CATEGORIES, LEGAL_DOCUMENTS } from '../../lib/legal/documents';
import { LinkRow, SettingsGroup } from './SettingsParts';

export default function LegalSection() {
  return (
    <>
      {LEGAL_CATEGORIES.map((category) => (
        <SettingsGroup key={category} title={category}>
          {LEGAL_DOCUMENTS.filter((doc) => doc.category === category).map((doc) => (
            <LinkRow key={doc.slug} label={doc.title} text={doc.description} href={doc.href} />
          ))}
        </SettingsGroup>
      ))}
    </>
  );
}
