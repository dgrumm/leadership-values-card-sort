import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './theme/tokens.css';
import { applyStyle, DEFAULT_STYLE } from './theme/styles';
import { App } from './App';

applyStyle(DEFAULT_STYLE);
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
