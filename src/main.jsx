import React from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { ParentProfilePage } from './views/ParentProfilePage';
import { LEGAL_PATHS, LegalPage } from './views/LegalPage';
import './index.css';

// A parent opening a profile link (/?p=...) gets the profile form directly, without signing in
const parentToken = new URLSearchParams(window.location.search).get('p');
// Public Privacy Policy and Terms of Service pages
const legal = LEGAL_PATHS[window.location.pathname.replace(/\/+$/, '')];

createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    {legal ? <LegalPage page={legal} /> : parentToken ? <ParentProfilePage token={parentToken} /> : <App />}
  </React.StrictMode>
);
