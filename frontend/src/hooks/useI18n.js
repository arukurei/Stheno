import { useState, useEffect, useCallback } from 'react';

/**
 * Подписывает компонент на смену языка (`stheno:lang-changed`) и возвращает функцию перевода `t`.
 * @returns {{ t: (key: string) => string }}
 */
export const useI18n = () => {
  const [, setLangTick] = useState(0);

  useEffect(() => {
    const onLang = () => setLangTick((tick) => tick + 1);
    document.addEventListener('stheno:lang-changed', onLang);
    return () => document.removeEventListener('stheno:lang-changed', onLang);
  }, []);

  const t = useCallback((key) => (window.t ? window.t(key) : key), []);
  return { t };
};