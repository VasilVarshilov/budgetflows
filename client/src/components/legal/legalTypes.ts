export type LegalDocKind = "privacy" | "terms";

export const CURRENT_TERMS_VERSION = "2.0-community";
export const LEGAL_LAST_UPDATED_DATE = "2026-12-16";

export interface LegalSection {
  id: string;
  heading: string;
  paragraphs: string[];
  bullets?: string[];
}

export interface LegalDocumentContent {
  title: string;
  subtitle: string;
  effectiveLabel: string;
  versionLabel: string;
  placeholderBanner: string;
  sections: LegalSection[];
}

export interface LocaleLegalBundle {
  privacy: LegalDocumentContent;
  terms: LegalDocumentContent;
}
