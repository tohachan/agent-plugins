import React from 'react';
import { createRoot } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { CatalogPage } from './pages/catalog/index.js';

const client = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity, retry: false } } });
createRoot(document.querySelector('#root')).render(
  React.createElement(QueryClientProvider, { client }, React.createElement(CatalogPage)),
);
