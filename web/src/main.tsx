import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import '@fontsource/barlow/400.css';
import '@fontsource/barlow/500.css';
import '@fontsource/barlow/600.css';
import '@fontsource/barlow/700.css';
import '@fontsource/barlow-semi-condensed/600.css';
import '@fontsource/barlow-semi-condensed/700.css';
import './styles.css';
import { App } from './App';
import { RegistryProvider, ToastProvider } from './lib/context';
import { ViewModeProvider } from './lib/view';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter basename="/app">
      <ViewModeProvider>
        <ToastProvider>
          <RegistryProvider>
            <App />
          </RegistryProvider>
        </ToastProvider>
      </ViewModeProvider>
    </BrowserRouter>
  </StrictMode>,
);
