import type { SupportedLanguage } from "../../i18n/types";
import { LEGAL_BUNDLES_PRIMARY } from "./legalContentPrimary";
import { LEGAL_BUNDLES_ROMANCE } from "./legalContentRomance";
import type { LegalDocumentContent, LegalDocKind, LocaleLegalBundle } from "./legalTypes";

export {
  CURRENT_TERMS_VERSION,
  LEGAL_LAST_UPDATED_DATE,
  PRIVACY_POLICY_LAST_UPDATED_DATE,
} from "./legalTypes";
export type { LegalDocKind, LegalDocumentContent, LegalSection, LocaleLegalBundle } from "./legalTypes";

export const LEGAL_BUNDLES: Record<SupportedLanguage, LocaleLegalBundle> = {
  ...LEGAL_BUNDLES_PRIMARY,
  ...LEGAL_BUNDLES_ROMANCE,
};

export function getLegalDocument(language: SupportedLanguage, kind: LegalDocKind): LegalDocumentContent {
  const bundle = LEGAL_BUNDLES[language] || LEGAL_BUNDLES.en;
  return bundle[kind];
}
