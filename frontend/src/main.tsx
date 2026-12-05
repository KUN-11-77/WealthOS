import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App, Boundary } from './app/App.tsx';
import './styles.css';

const root = document.getElementById('root');
if (!root) throw new Error('missing #root');
createRoot(root).render(
  <StrictMode>
    <Boundary>
      <App />
    </Boundary>
  </StrictMode>,
);
