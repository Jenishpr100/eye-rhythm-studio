import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { Suite } from './Suite.tsx';
import './index.css';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Suite />
  </StrictMode>,
);
