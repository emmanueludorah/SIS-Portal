import React from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { ParentProfilePage } from './views/ParentProfilePage';
import { ParentApp } from './views/ParentApp';
import { LEGAL_PATHS, LegalPage } from './views/LegalPage';
import './index.css';

// A parent opening a profile link (/?p=...) gets the profile form directly, without signing in
const parentToken = new URLSearchParams(window.location.search).get('p');
// A parent opening their family link (/?f=...) gets the parent app
const familyToken = new URLSearchParams(window.location.search).get('f');
// Public Privacy Policy and Terms of Service pages
const legal = LEGAL_PATHS[window.location.pathname.replace(/\/+$/, '')];

createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    {legal ? <LegalPage page={legal} /> : familyToken ? <ParentApp token={familyToken} /> : parentToken ? <ParentProfilePage token={parentToken} /> : <App />}
  </React.StrictMode>
);
