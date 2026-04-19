"use client";

import React, {
  createContext,
  useContext,
  useState,
  useMemo,
  useCallback,
} from "react";

type Language = "EN" | "GE";

interface Translations {
  heroHeading: string;
  loading: string;
  cta: string;
}

interface TranslationContextType {
  language: Language;
  toggleLanguage: () => void;
  t: Translations;
}

const TRANSLATIONS: Record<Language, Translations> = {
  EN: {
    heroHeading: "THE FUTURE OF AI IN GEORGIA",
    loading: "INITIALIZING SYSTEMS...",
    cta: "INITIATE SEQUENCE",
  },
  GE: {
    heroHeading: "AI-ის მომავალი საქართველოში",
    loading: "სისტემის ინიციალიზაცია...",
    cta: "თანმიმდევრობის დაწყება",
  },
};

const TranslationContext = createContext<TranslationContextType | undefined>(
  undefined
);

export const TranslationProvider: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const [language, setLanguage] = useState<Language>("EN");

  const toggleLanguage = useCallback(() => {
    setLanguage((prev) => (prev === "EN" ? "GE" : "EN"));
  }, []);

  const value = useMemo<TranslationContextType>(
    () => ({ language, toggleLanguage, t: TRANSLATIONS[language] }),
    [language, toggleLanguage]
  );

  return (
    <TranslationContext.Provider value={value}>
      {children}
    </TranslationContext.Provider>
  );
};

export const useTranslation = (): TranslationContextType => {
  const ctx = useContext(TranslationContext);
  if (!ctx)
    throw new Error("useTranslation must be used within a TranslationProvider");
  return ctx;
};
