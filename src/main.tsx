import React from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import './index.css';
import './lib/chartSetup';
import { enforceNoFraming } from './lib/frameGuard';
import { installGlobalErrorHandlers } from './lib/errorReporting';

enforceNoFraming();
installGlobalErrorHandlers();

// Register Service Worker for PWA (only in production to avoid cache issues during development)
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker
      .register('/sw.js', { scope: '/' })
      .then((registration) => {
        console.log('✅ SW registered:', registration.scope);
      })
      .catch((error) => {
        console.log('❌ SW registration failed:', error);
      });
  });
}

createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
