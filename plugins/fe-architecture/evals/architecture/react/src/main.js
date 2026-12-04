import React from 'react';
import { createRoot } from 'react-dom/client';
import { CatalogPage } from './pages/catalog/index.js';

createRoot(document.querySelector('#root')).render(React.createElement(CatalogPage));
