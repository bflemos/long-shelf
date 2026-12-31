import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import '@fontsource-variable/archivo/wdth.css';
import './styles.css';
import { closestLanguage, isLanguage, language, setLanguage } from '../shared/i18n.ts';
import { App } from './App.tsx';
import { call } from './api.ts';

// Known before the first screen, so that no text appears in another language first.
try {
  const saved = (await call<{ language: string | null }>('/settings')).language;
  if (isLanguage(saved)) setLanguage(saved);
  else {
    setLanguage(closestLanguage(navigator.languages));
    await call('/settings', 'PUT', { language: language() }); // so that the server answers in it too
  }
} catch { setLanguage(closestLanguage(navigator.languages)); }
document.documentElement.lang = language();

const client = new QueryClient({ defaultOptions: { queries: { retry: 1, staleTime: 30_000 } } });
createRoot(document.getElementById('root')!).render(<StrictMode><QueryClientProvider client={client}><App /></QueryClientProvider></StrictMode>);
