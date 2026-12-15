import type { ReactNode } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

export interface AppContainerProps {
  defaultTheme?: string;
  children?: ReactNode;
}

const defaultQueryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: 1,
      refetchOnWindowFocus: false,
    },
  },
});

export function AppContainer({ children }: AppContainerProps) {
  return <QueryClientProvider client={defaultQueryClient}>{children}</QueryClientProvider>;
}
