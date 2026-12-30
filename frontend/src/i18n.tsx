import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';

export type Language = 'zh-CN' | 'en';
interface LocaleValue {
  language: Language;
  setLanguage: (value: Language) => void;
  t: (zh: string, en: string) => string;
}
const LocaleContext = createContext<LocaleValue>({
  language: 'zh-CN', setLanguage: () => {}, t: zh => zh,
});

export function LanguageProvider({ children }: { children: ReactNode }) {
  const [language, setLanguage] = useState<Language>(() => {
    try { return localStorage.getItem('netcase.language') === 'en' ? 'en' : 'zh-CN'; }
    catch { return 'zh-CN'; }
  });
  useEffect(() => {
    document.documentElement.lang = language;
    try { localStorage.setItem('netcase.language', language); } catch { /* Optional preference. */ }
  }, [language]);
  return <LocaleContext.Provider value={{ language, setLanguage,
    t: (zh, en) => language === 'en' ? en : zh }}>{children}</LocaleContext.Provider>;
}

// Provider and its context hook share one module to keep locale setup together.
// eslint-disable-next-line react-refresh/only-export-components
export const useI18n = () => useContext(LocaleContext);
