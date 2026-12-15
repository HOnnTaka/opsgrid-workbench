import './polyfills';
import './configure-backend-csrf';
import React from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, HashRouter } from 'react-router-dom';
import { ErrorBoundary } from 'react-error-boundary';

import { AppContainer } from '@/platform-kit/components/AppContainer';
import { DashboardErrorFallback } from '@client/src/components/ui/DashboardErrorFallback';

import RoutesComponent from './app.tsx';
import './index.css';
import { createPortal } from 'react-dom';
import { Toaster } from '@client/src/components/ui/sonner';
import { ThemeProvider } from '@/components/theme-provider';
import { LocaleProvider } from '@/i18n';

function resolveBrowserBasename(): string {
  const raw = (process.env.CLIENT_BASE_PATH || import.meta.env.BASE_URL || '/').trim();
  if (!raw || raw === '.' || raw === './' || raw === '/') {
    return '/';
  }
  const stripped = raw.replace(/\/+$/, '');
  return stripped.startsWith('/') ? stripped : '/';
}

const KNOWN_APP_ROUTE_PREFIXES = [
  '/home',
  '/overview',
  '/analysis/',
  '/workbench/',
  '/planning/',
  '/data/',
  '/config/',
  '/admin',
];

function shouldUseHashRouter(basename: string): boolean {
  if (import.meta.env.VITE_DEMO_STATIC === 'true') {
    return true;
  }
  if (typeof window === 'undefined') {
    return false;
  }
  const { protocol, hostname, pathname, hash } = window.location;
  if (protocol === 'file:' || hostname.endsWith('.github.io')) {
    return true;
  }
  if (hash.startsWith('#/')) {
    return true;
  }
  if (basename === '/' && pathname && pathname !== '/') {
    const isKnownRoute = KNOWN_APP_ROUTE_PREFIXES.some(
      (prefix) => pathname === prefix.replace(/\/$/, '') || pathname.startsWith(prefix),
    );
    if (!isKnownRoute) {
      return true;
    }
  }
  return false;
}

const CLIENT_BASE_PATH = resolveBrowserBasename();
const USE_HASH_ROUTER = shouldUseHashRouter(CLIENT_BASE_PATH);

const MainApp = () => {
  const content = (
    <LocaleProvider>
      <ThemeProvider
        attribute="class"
        defaultTheme="light"
        enableSystem
        disableTransitionOnChange
        storageKey="inventory-dashboard-theme"
      >
        <AppContainer defaultTheme="light">
          <ErrorBoundary
            fallbackRender={({ error, resetErrorBoundary }) => (
              <DashboardErrorFallback
                error={error}
                resetErrorBoundary={resetErrorBoundary}
                isRoot={true}
              />
            )}
          >
            <RoutesComponent />
            {createPortal(<Toaster />, document.body)}
          </ErrorBoundary>
        </AppContainer>
      </ThemeProvider>
    </LocaleProvider>
  );

  if (USE_HASH_ROUTER) {
    return <HashRouter>{content}</HashRouter>;
  }

  return <BrowserRouter basename={CLIENT_BASE_PATH}>{content}</BrowserRouter>;
};

createRoot(document.getElementById('root')!).render(<MainApp />);
