import React, { useEffect, useRef, useState } from 'react';

/*
 * Real "Sign in with Google" (Google Identity Services).
 * Google shows its own account picker and gives us a signed ID token ("credential").
 * The server checks that token with Google before signing anyone in, so nothing here is trusted on its own.
 * Needs GOOGLE_CLIENT_ID on the server; see README → "Google sign-in".
 */

let gisPromise = null;
function loadGoogleScript() {
  if (typeof window === 'undefined') return Promise.reject(new Error('No browser'));
  if (window.google?.accounts?.id) return Promise.resolve(window.google);
  if (!gisPromise) {
    gisPromise = new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = 'https://accounts.google.com/gsi/client';
      s.async = true;
      s.defer = true;
      s.onload = () => (window.google?.accounts?.id ? resolve(window.google) : reject(new Error('Google sign-in did not load')));
      s.onerror = () => { gisPromise = null; reject(new Error('Could not load Google sign-in')); };
      document.head.appendChild(s);
    });
  }
  return gisPromise;
}

// Name and email from the token, only to pre-fill the form (the server re-checks everything)
export function readGoogleCredential(credential) {
  try {
    const part = String(credential).split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    const json = decodeURIComponent(atob(part).split('').map(c => '%' + c.charCodeAt(0).toString(16).padStart(2, '0')).join(''));
    const p = JSON.parse(json);
    return { email: String(p.email || '').toLowerCase(), name: p.name || '', picture: p.picture || '' };
  } catch {
    return { email: '', name: '', picture: '' };
  }
}

/* Google's official button. text: 'signin_with' | 'signup_with' | 'continue_with' */
export function GoogleSignInButton({ clientId, text = 'continue_with', onCredential, onError, width = 320 }) {
  const box = useRef(null);
  const cb = useRef(onCredential);
  cb.current = onCredential;
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let off = false;
    loadGoogleScript()
      .then(google => {
        if (off || !box.current) return;
        google.accounts.id.initialize({
          client_id: clientId,
          callback: r => r && r.credential && cb.current(r.credential),
          ux_mode: 'popup',
          auto_select: false,
          cancel_on_tap_outside: true,
          context: text === 'signup_with' ? 'signup' : 'signin'
        });
        box.current.innerHTML = '';
        google.accounts.id.renderButton(box.current, {
          type: 'standard', theme: 'outline', size: 'large', shape: 'pill', text, logo_alignment: 'left',
          width: Math.max(200, Math.min(400, Math.round(width)))
        });
      })
      .catch(e => { if (!off) { setFailed(true); if (onError) onError(e.message); } });
    return () => { off = true; };
  }, [clientId, text, width]); // eslint-disable-line react-hooks/exhaustive-deps

  if (failed) {
    return (
      <div className="w-full text-center text-[13px] text-[#4A5C73] border border-dashed border-[#CBD7E1] rounded-lg px-3 py-2.5">
        Google sign-in could not load. Check your internet connection, or use your email and password.
      </div>
    );
  }
  return <div ref={box} className="w-full flex justify-center min-h-11" aria-label="Sign in with Google" />;
}
