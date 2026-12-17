import React, { useMemo, useState } from "react";
import { X, Shield, FileText, AlertTriangle, ExternalLink } from "lucide-react";
import { useI18n } from "../../i18n";
import {
  CURRENT_TERMS_VERSION,
  LEGAL_LAST_UPDATED_DATE,
  getLegalDocument,
  type LegalDocKind,
} from "./legalContent";

interface LegalDocumentModalProps {
  doc: LegalDocKind | null;
  onClose: () => void;
  onSwitchDoc: (next: LegalDocKind) => void;
}

export const LegalDocumentModal: React.FC<LegalDocumentModalProps> = ({
  doc,
  onClose,
  onSwitchDoc,
}) => {
  const { t, language } = useI18n();
  const [activeSectionId, setActiveSectionId] = useState<string | null>(null);

  const content = useMemo(() => {
    if (!doc) return null;
    return getLegalDocument(language, doc);
  }, [doc, language]);

  if (!doc || !content) return null;

  const standaloneUrl = `${window.location.pathname}?legal=${doc}`;

  const scrollToSection = (sectionId: string) => {
    setActiveSectionId(sectionId);
    const el = document.getElementById(`legal-section-${doc}-${sectionId}`);
    if (el) {
      el.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6"
      style={{
        backgroundColor: "rgba(5, 10, 22, 0.78)",
        backdropFilter: "blur(8px)",
      }}
      role="dialog"
      aria-modal="true"
      aria-labelledby="legal-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="w-full max-w-4xl max-h-[92vh] rounded-2xl flex flex-col overflow-hidden shadow-2xl"
        style={{
          backgroundColor: "var(--surface-elevated, #0f172a)",
          border: "1px solid var(--border-subtle, rgba(148,163,184,0.22))",
          color: "var(--text-primary, #f8fafc)",
        }}
      >
        {/* Header */}
        <div
          className="px-4 sm:px-6 py-4 flex flex-wrap items-center justify-between gap-3"
          style={{
            borderBottom: "1px solid var(--border-subtle, rgba(148,163,184,0.16))",
            backgroundColor: "var(--surface-card, rgba(15, 23, 42, 0.92))",
          }}
        >
          <div className="flex items-center gap-3 min-w-0">
            <div
              className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0"
              style={{
                background:
                  doc === "privacy"
                    ? "rgba(16, 185, 129, 0.16)"
                    : "rgba(59, 130, 246, 0.16)",
                color: doc === "privacy" ? "#10b981" : "#60a5fa",
              }}
            >
              {doc === "privacy" ? <Shield size={20} /> : <FileText size={20} />}
            </div>
            <div className="min-w-0">
              <h2 id="legal-modal-title" className="text-lg sm:text-xl font-bold truncate">
                {content.title}
              </h2>
              <p className="text-xs opacity-75 truncate">{content.subtitle}</p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <div
              className="flex rounded-lg p-1"
              style={{ backgroundColor: "rgba(148, 163, 184, 0.12)" }}
            >
              <button
                type="button"
                onClick={() => onSwitchDoc("privacy")}
                className="px-3 py-1.5 rounded-md text-xs font-semibold transition-all cursor-pointer"
                style={{
                  backgroundColor:
                    doc === "privacy" ? "rgba(16, 185, 129, 0.2)" : "transparent",
                  color: doc === "privacy" ? "#34d399" : "inherit",
                }}
              >
                {t("legal.privacyPolicy")}
              </button>
              <button
                type="button"
                onClick={() => onSwitchDoc("terms")}
                className="px-3 py-1.5 rounded-md text-xs font-semibold transition-all cursor-pointer"
                style={{
                  backgroundColor:
                    doc === "terms" ? "rgba(59, 130, 246, 0.22)" : "transparent",
                  color: doc === "terms" ? "#93c5fd" : "inherit",
                }}
              >
                {t("legal.termsOfService")}
              </button>
            </div>

            <a
              href={standaloneUrl}
              target="_blank"
              rel="noopener noreferrer"
              title={t("legal.openStandaloneLink")}
              className="p-2 rounded-lg hover:opacity-80 transition-opacity"
              style={{
                backgroundColor: "rgba(148, 163, 184, 0.12)",
              }}
            >
              <ExternalLink size={16} />
            </a>

            <button
              type="button"
              onClick={onClose}
              aria-label={t("common.close")}
              className="p-2 rounded-lg hover:opacity-80 transition-opacity cursor-pointer"
              style={{
                backgroundColor: "rgba(148, 163, 184, 0.12)",
              }}
            >
              <X size={18} />
            </button>
          </div>
        </div>

        {/* Metadata + Placeholder Banner */}
        <div
          className="px-4 sm:px-6 py-3 flex flex-wrap items-center justify-between gap-2 text-xs"
          style={{
            borderBottom: "1px solid var(--border-subtle, rgba(148,163,184,0.14))",
            backgroundColor: "rgba(15, 23, 42, 0.55)",
          }}
        >
          <div className="flex flex-wrap items-center gap-4">
            <span>
              <strong className="opacity-70">{content.effectiveLabel}:</strong>{" "}
              {LEGAL_LAST_UPDATED_DATE}
            </span>
            <span>
              <strong className="opacity-70">{content.versionLabel}:</strong>{" "}
              {CURRENT_TERMS_VERSION}
            </span>
          </div>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-5 space-y-5">
          {/* Explicit Operator Placeholder Banner */}
          <div
            className="rounded-xl p-3.5 flex items-start gap-3 text-xs leading-relaxed"
            style={{
              backgroundColor: "rgba(245, 158, 11, 0.1)",
              border: "1px solid rgba(245, 158, 11, 0.35)",
              color: "#fcd34d",
            }}
          >
            <AlertTriangle size={16} className="shrink-0 mt-0.5" />
            <div>
              <div className="font-semibold mb-0.5">{t("legal.operatorNoticeTitle")}</div>
              <p className="opacity-90">{content.placeholderBanner}</p>
            </div>
          </div>

          {/* Quick Section Jump Directory */}
          <div
            className="rounded-xl p-3"
            style={{
              backgroundColor: "rgba(148, 163, 184, 0.06)",
              border: "1px solid rgba(148, 163, 184, 0.14)",
            }}
          >
            <div className="text-[11px] uppercase tracking-wider font-semibold opacity-70 mb-2">
              {t("legal.sectionsDirectoryLabel")}
            </div>
            <div className="flex flex-wrap gap-1.5">
              {content.sections.map((section) => (
                <button
                  key={section.id}
                  type="button"
                  onClick={() => scrollToSection(section.id)}
                  className="text-left text-[11px] px-2.5 py-1 rounded-md transition-colors cursor-pointer"
                  style={{
                    backgroundColor:
                      activeSectionId === section.id
                        ? "rgba(59, 130, 246, 0.22)"
                        : "rgba(148, 163, 184, 0.1)",
                    color: activeSectionId === section.id ? "#93c5fd" : "inherit",
                  }}
                >
                  {section.heading}
                </button>
              ))}
            </div>
          </div>

          {/* Sections */}
          <div className="space-y-5">
            {content.sections.map((section) => (
              <section
                key={section.id}
                id={`legal-section-${doc}-${section.id}`}
                className="rounded-xl p-4 sm:p-5 space-y-2.5"
                style={{
                  backgroundColor: "rgba(148, 163, 184, 0.05)",
                  border: "1px solid rgba(148, 163, 184, 0.12)",
                }}
              >
                <h3 className="text-sm sm:text-base font-bold text-blue-300">
                  {section.heading}
                </h3>
                {section.paragraphs.map((para, idx) => (
                  <p key={idx} className="text-xs sm:text-sm leading-relaxed opacity-90">
                    {para}
                  </p>
                ))}
                {section.bullets && section.bullets.length > 0 && (
                  <ul className="list-disc pl-5 space-y-1.5 text-xs sm:text-sm leading-relaxed opacity-85">
                    {section.bullets.map((bullet, bIdx) => (
                      <li key={bIdx}>{bullet}</li>
                    ))}
                  </ul>
                )}
              </section>
            ))}
          </div>
        </div>

        {/* Footer */}
        <div
          className="px-4 sm:px-6 py-3 flex items-center justify-end gap-3"
          style={{
            borderTop: "1px solid var(--border-subtle, rgba(148,163,184,0.16))",
            backgroundColor: "var(--surface-card, rgba(15, 23, 42, 0.92))",
          }}
        >
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-lg text-xs font-semibold transition-opacity hover:opacity-90 cursor-pointer"
            style={{
              background: "linear-gradient(135deg, #2563eb, #1d4ed8)",
              color: "#ffffff",
            }}
          >
            {t("common.close")}
          </button>
        </div>
      </div>
    </div>
  );
};
