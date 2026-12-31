import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import en from '../locales/en.json';
import es from '../locales/es.json';

export type Locale = 'es' | 'en';
export type TranslationKey = keyof typeof en;

const TRANSLATIONS: Record<Locale, Record<TranslationKey, string>> = {
  en,
  es,
};

interface I18nContextValue {
  locale: Locale;
  detectedRegion: string;
  setLocale: (lang: Locale) => void;
  t: (key: TranslationKey) => string;
}

const STORAGE_KEY = 'sherlock-db-lang-v2';

function detectRegion(): string {
  try {
    const lang =
      typeof navigator !== 'undefined' ? navigator.language || 'en-US' : 'en-US';
    const parts = lang.split('-');
    if (parts.length > 1) return parts[1].toUpperCase();
  } catch {
    // ignore
  }
  return 'Global';
}

const I18nContext = createContext<I18nContextValue>({
  locale: 'en',
  detectedRegion: 'Global',
  setLocale: () => {},
  t: (k) => TRANSLATIONS.en[k],
});

export const I18nProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [detectedRegion] = useState(() => detectRegion());
  const [locale, setLocaleState] = useState<Locale>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved === 'es' || saved === 'en') return saved;
    } catch {
      // ignore storage errors
    }
    return 'en';
  });

  useEffect(() => {
    document.documentElement.lang = locale;
    try {
      localStorage.setItem(STORAGE_KEY, locale);
    } catch {
      // ignore storage errors
    }
  }, [locale]);

  const setLocale = useCallback((lang: Locale) => {
    setLocaleState(lang);
  }, []);

  const t = useCallback(
    (key: TranslationKey): string => TRANSLATIONS[locale][key] ?? TRANSLATIONS.en[key],
    [locale]
  );

  return (
    <I18nContext.Provider
      value={{
        locale,
        detectedRegion,
        setLocale,
        t,
      }}
    >
      {children}
    </I18nContext.Provider>
  );
};

export const useI18n = (): I18nContextValue => useContext(I18nContext);
