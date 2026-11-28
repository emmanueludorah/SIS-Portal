import React from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { ParentProfilePage } from './views/ParentProfilePage';
import './index.css';

// A parent opening a profile link (/?p=...) gets the profile form directly, without signing in
const parentToken = new URLSearchParams(window.location.search).get('p');

createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    {parentToken ? <ParentProfilePage token={parentToken} /> : <App />}
  </React.StrictMode>
);
