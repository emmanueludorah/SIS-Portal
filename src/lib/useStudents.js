import { useEffect, useRef, useState } from 'react';
import { api, enc } from './api';

/* One page of students from the server, with search and filters.
   params: { q, cls, status, card, att, page, size } or null (nothing to load).
   refreshKey: change it to load again (e.g. data.now after a reload). */
export function useStudentPage(params, refreshKey) {
  const [state, setState] = useState({ rows: [], total: 0, page: 1, pages: 1, stats: null, loading: !!params, error: '' });
  const key = params ? JSON.stringify(params) : '';
  const seq = useRef(0);
  useEffect(() => {
    if (!params) return undefined;
    const my = ++seq.current;
    setState(s => ({ ...s, loading: true, error: '' }));
    // wait a moment while the user is typing in the search box
    const t = setTimeout(async () => {
      const qs = Object.entries(params).filter(([, v]) => v !== undefined && v !== null && v !== '').map(([k, v]) => `${k}=${enc(v)}`).join('&');
      try {
        const r = await api('GET', `/api/students?${qs}`);
        if (my === seq.current) setState({ rows: r.rows, total: r.total, page: r.page, pages: r.pages, stats: r.stats, loading: false, error: '' });
      } catch (e) {
        if (my === seq.current) setState(s => ({ ...s, loading: false, error: e.message }));
      }
    }, params.q ? 250 : 0);
    return () => clearTimeout(t);
  }, [key, refreshKey]); // eslint-disable-line react-hooks/exhaustive-deps
  return state;
}

/* Full record of one student (profile page). */
export function useStudentDetail(id, refreshKey) {
  const [state, setState] = useState({ student: null, loading: false, error: '' });
  useEffect(() => {
    if (!id) { setState({ student: null, loading: false, error: '' }); return undefined; }
    let off = false;
    setState(s => ({ student: s.student && s.student.id === id ? s.student : null, loading: true, error: '' }));
    api('GET', `/api/students/${enc(id)}`)
      .then(r => { if (!off) setState({ student: r.student, loading: false, error: '' }); })
      .catch(e => { if (!off) setState({ student: null, loading: false, error: e.message }); });
    return () => { off = true; };
  }, [id, refreshKey]);
  return state;
}

/* Every student in one class (reports, report cards). */
export async function classRoster(cls, status = 'Active') {
  if (!cls) return [];
  const r = await api('GET', `/api/students?cls=${enc(cls)}&status=${enc(status)}&size=all`);
  return r.rows;
}

/* Full records for a list of student ids (e.g. the students on a report card list). */
export async function studentsByIds(ids) {
  if (!ids || !ids.length) return [];
  const r = await api('GET', `/api/students?ids=${enc(ids.slice(0, 500).join(','))}&status=All&size=all`);
  return r.rows;
}
