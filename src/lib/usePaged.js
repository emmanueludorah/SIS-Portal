import { useEffect, useRef, useState } from 'react';
import { api, enc } from './api';

const qsOf = params => Object.entries(params).filter(([, v]) => v !== undefined && v !== null && v !== '').map(([k, v]) => `${k}=${enc(v)}`).join('&');

/* One page of any list from the server: GET path?params → { rows, total, page, pages, ...extra }.
   params null = nothing to load. refreshKey: change it to load again (e.g. data.now after a reload). */
export function usePaged(path, params, refreshKey) {
  const [state, setState] = useState({ rows: [], total: 0, page: 1, pages: 1, extra: {}, loading: !!params, error: '' });
  const key = params ? path + '?' + qsOf(params) : '';
  const seq = useRef(0);
  useEffect(() => {
    if (!params) return undefined;
    const my = ++seq.current;
    setState(s => ({ ...s, loading: true, error: '' }));
    const t = setTimeout(async () => {
      try {
        const { rows, total, page, pages, ...extra } = await api('GET', key);
        if (my === seq.current) setState({ rows, total, page, pages, extra, loading: false, error: '' });
      } catch (e) {
        if (my === seq.current) setState(s => ({ ...s, loading: false, error: e.message }));
      }
    }, params.q ? 250 : 0); // short pause while typing in a search box
    return () => clearTimeout(t);
  }, [key, refreshKey]); // eslint-disable-line react-hooks/exhaustive-deps
  return state;
}

/* Every matching row (for CSV export). */
export async function fetchAll(path, params) {
  const r = await api('GET', `${path}?${qsOf({ ...params, size: 'all', page: 1 })}`);
  return r.rows;
}
