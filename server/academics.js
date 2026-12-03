'use strict';
/*
 * Academics: term results and report cards (class position, subject statistics, cumulative session
 * results, attendance, comments), end-of-session promotion, and bulk student import from Excel/CSV.
 */

const TERM_ORDER = l => { const m = /Term\s*(\d+)/i.exec(String(l)); return m ? +m[1] : 0; };
const sessionOf = l => String(l).split(', ').slice(1).join(', ');
const round1 = n => Math.round(n * 10) / 10;
const LEVELS = [['Creche', 1], ['Nursery', 3], ['KG', 3], ['Primary', 6], ['Grade', 6], ['JSS', 3], ['SS', 3]]; // Grade = primary, as some schools name it
const GRADUATE = '__graduate__';

function principalSuggestion(avg) {
  if (avg == null) return '';
  if (avg >= 75) return 'An outstanding result. Keep up the excellent work.';
  if (avg >= 60) return 'A very good performance. Keep it up.';
  if (avg >= 50) return 'A good result, but there is room for improvement.';
  if (avg >= 40) return 'A fair result. More effort is needed next term.';
  return 'A weak result. Needs serious improvement and close support at home and in school.';
}
// Early years comments, based on how many skills are Achieved
function earlyTeacherSuggestion(c, n) {
  const a = n ? (c.Achieved || 0) / n : 0;
  if (a >= 0.7) return 'A happy, confident learner who is doing very well in class. Keep it up!';
  if (a >= 0.4) return 'Making good progress and growing in confidence. Keep practising at home.';
  return 'Settling in well and learning step by step. Reading and counting together at home will help.';
}
function earlyPrincipalSuggestion(c, n) {
  const a = n ? (c.Achieved || 0) / n : 0;
  if (a >= 0.7) return 'Wonderful progress this term. Well done!';
  if (a >= 0.4) return 'Good progress. We are proud of the growth shown this term.';
  return 'We will keep supporting this child closely. Thank you for working with us.';
}
function teacherSuggestion(avg) {
  if (avg == null) return '';
  if (avg >= 75) return 'An excellent, hardworking student. Well done.';
  if (avg >= 60) return 'A diligent student who participates well in class.';
  if (avg >= 50) return 'A good student who can do better with more concentration.';
  if (avg >= 40) return 'Can do much better with more effort and regular study.';
  return 'Needs to take studies more seriously and attend extra lessons.';
}

module.exports = function createAcademics(ctx) {
  const { route, fail, one, all, run, tx, nowIso, today, str, school, activeTerm, termLabel, settingsOf, gradeOf, audit, isPhone, isEmail, nextAdm, subjectsOf, isEarlyCls, earlyOff, RATINGS, ADMIN, schemeOf, partsOf, splitScore } = ctx;

  run(`CREATE TABLE IF NOT EXISTS report_comments(school_id INTEGER NOT NULL, term TEXT NOT NULL, student_id TEXT NOT NULL, teacher_comment TEXT, principal_comment TEXT,
    updated TEXT NOT NULL, PRIMARY KEY(school_id, term, student_id))`);
  run(`CREATE TABLE IF NOT EXISTS promotions(id INTEGER PRIMARY KEY, school_id INTEGER NOT NULL, session TEXT NOT NULL, student_id TEXT NOT NULL, from_class TEXT NOT NULL,
    to_class TEXT, decision TEXT NOT NULL, prev_status TEXT, prev_card TEXT, at TEXT NOT NULL, by_user INTEGER)`);
  run('CREATE INDEX IF NOT EXISTS ix_promotions ON promotions(school_id, session)');
  run('CREATE TABLE IF NOT EXISTS promotion_runs(school_id INTEGER NOT NULL, session TEXT NOT NULL, terms TEXT NOT NULL, at TEXT NOT NULL, PRIMARY KEY(school_id, session))');

  const termByLabel = (sid, label) => all('SELECT * FROM terms WHERE school_id=?', sid).find(x => termLabel(x) === label) || null;

  /* ======================= results ======================= */
  // Published term labels for a school, newest first
  function termLabels(sid) {
    const fromSheets = all("SELECT DISTINCT t.name, t.session, t.id FROM sheets sh JOIN terms t ON t.id=sh.term_id WHERE sh.school_id=? AND sh.status='Published' ORDER BY t.id DESC", sid).map(termLabel);
    const past = all('SELECT DISTINCT p.term FROM past_results p JOIN students s ON s.id=p.student_id WHERE s.school_id=?', sid).map(r => r.term)
      .sort((a, b) => sessionOf(b).localeCompare(sessionOf(a)) || TERM_ORDER(b) - TERM_ORDER(a));
    return [...new Set(fromSheets.concat(past))];
  }

  // Classes that have published results in a term (the class each student was in at that time)
  function classesForTerm(sid, label) {
    const t = termByLabel(sid, label), out = new Set();
    if (t) all("SELECT DISTINCT class_name FROM sheets WHERE school_id=? AND term_id=? AND status='Published'", sid, t.id).forEach(r => out.add(r.class_name));
    all('SELECT DISTINCT p.class_name FROM past_results p JOIN students s ON s.id=p.student_id WHERE s.school_id=? AND p.term=? AND p.class_name IS NOT NULL', sid, label).forEach(r => out.add(r.class_name));
    return [...out].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  }

  // The class a student was in for a term (from their published scores), so history survives promotion
  function studentTermClass(sid, studentId, label) {
    const t = termByLabel(sid, label);
    if (t) {
      const r = one("SELECT sh.class_name FROM scores sc JOIN sheets sh ON sh.id=sc.sheet_id WHERE sh.school_id=? AND sh.term_id=? AND sh.status='Published' AND sc.student_id=? LIMIT 1", sid, t.id, studentId);
      if (r) return r.class_name;
    }
    const p = one('SELECT class_name FROM past_results WHERE student_id=? AND term=? LIMIT 1', studentId, label);
    return p ? p.class_name : null;
  }

  // Raw scores for one class in one term
  function cohortRows(sid, label, cls) {
    const rows = [], t = termByLabel(sid, label);
    if (t) {
      const schemes = {};
      all("SELECT sc.*, sh.subject, sh.scheme sh_scheme, sh.school_id FROM scores sc JOIN sheets sh ON sh.id=sc.sheet_id WHERE sh.school_id=? AND sh.term_id=? AND sh.class_name=? AND sh.status='Published'", sid, t.id, cls)
        .forEach(r => {
          const scheme = schemes[r.sheet_id] || (schemes[r.sheet_id] = schemeOf({ scheme: r.sh_scheme, school_id: r.school_id }));
          const x = splitScore(scheme, partsOf(r));
          if (!x.any) return; // no scores entered for this student
          rows.push({ sid: r.student_id, subject: r.subject, ca: x.ca, exam: x.exam, caMax: x.caMax, examMax: x.examMax, remark: r.remark || '' });
        });
    }
    all('SELECT p.* FROM past_results p JOIN students s ON s.id=p.student_id WHERE s.school_id=? AND p.term=? AND p.class_name=?', sid, label, cls)
      .forEach(r => rows.push({ sid: r.student_id, subject: r.subject, ca: r.ca, exam: r.exam, remark: r.remark || '' }));
    return rows;
  }

  // Totals, grades, subject positions/statistics and class position for one class in one term
  function baseResults(sid, label, cls) {
    const grades = settingsOf(school(sid)).grades, rows = cohortRows(sid, label, cls);
    const bySubj = {};
    rows.forEach(r => { r.total = round1(r.ca + r.exam); r.grade = gradeOf(r.total, grades); (bySubj[r.subject] = bySubj[r.subject] || []).push(r); });
    Object.values(bySubj).forEach(list => {
      const totals = list.map(r => r.total), avg = round1(totals.reduce((a, b) => a + b, 0) / totals.length), hi = Math.max(...totals), lo = Math.min(...totals);
      list.forEach(r => { r.pos = 1 + list.filter(o => o.total > r.total).length; r.of = list.length; r.classAvg = avg; r.high = hi; r.low = lo; });
    });
    const ids = [...new Set(rows.map(r => r.sid))];
    const names = {}; ids.forEach(id => { const s = one('SELECT name FROM students WHERE id=?', id); names[id] = s ? s.name : id; });
    const out = ids.map(id => {
      const mine = rows.filter(r => r.sid === id).sort((a, b) => a.subject.localeCompare(b.subject)), total = round1(mine.reduce((a, r) => a + r.total, 0));
      return { id, name: names[id], rows: mine, total, max: mine.length * 100, subjects: mine.length, exact: total / mine.length, avg: round1(total / mine.length) };
    });
    out.forEach(s => { s.pos = 1 + out.filter(o => o.exact > s.exact).length; s.of = out.length; s.grade = gradeOf(s.avg, grades); });
    const classAvg = out.length ? round1(out.reduce((a, s) => a + s.exact, 0) / out.length) : null;
    out.forEach(s => { s.classAvg = classAvg; delete s.exact; });
    return out.sort((a, b) => a.pos - b.pos || a.name.localeCompare(b.name));
  }

  // Early years: skill ratings per subject, no totals, averages or positions
  function earlyResults(sid, label, cls) {
    const t = termByLabel(sid, label);
    if (!t) return [];
    const byStudent = {};
    all("SELECT sc.student_id, sc.rating, sc.remark, sh.subject FROM scores sc JOIN sheets sh ON sh.id=sc.sheet_id WHERE sh.school_id=? AND sh.term_id=? AND sh.class_name=? AND sh.status='Published' AND sc.rating IS NOT NULL", sid, t.id, cls)
      .forEach(r => (byStudent[r.student_id] = byStudent[r.student_id] || []).push({ subject: r.subject, rating: r.rating, remark: r.remark || '' }));
    return Object.keys(byStudent).map(id => {
      const st = one('SELECT name FROM students WHERE id=?', id), rows = byStudent[id].sort((a, b) => a.subject.localeCompare(b.subject));
      const counts = {}; RATINGS.forEach(k => { counts[k] = rows.filter(r => r.rating === k).length; });
      return { id, name: st ? st.name : id, early: true, rows, subjects: rows.length, counts };
    }).sort((a, b) => a.name.localeCompare(b.name));
  }

  // Full report cards: base results + cumulative session results, attendance, comments, next term, promotion
  function termResults(sid, label, cls) {
    if (earlyOff(sid, cls)) return []; // early years report cards turned off
    const early = isEarlyCls(cls);
    const out = early ? earlyResults(sid, label, cls) : baseResults(sid, label, cls);
    if (!out.length) return out;
    const grades = settingsOf(school(sid)).grades;
    const t = termByLabel(sid, label), session = sessionOf(label);

    // cumulative: earlier published terms of the same session, same class (classes don't change within a session)
    const earlier = early ? [] : termLabels(sid).filter(l => sessionOf(l) === session && TERM_ORDER(l) < TERM_ORDER(label)).sort((a, b) => TERM_ORDER(a) - TERM_ORDER(b));
    if (earlier.length) {
      const sessionTerms = earlier.concat(label), byTerm = {};
      earlier.forEach(l => { byTerm[l] = {}; baseResults(sid, l, cls).forEach(s => { byTerm[l][s.id] = s; }); });
      out.forEach(s => {
        byTerm[label] = byTerm[label] || {}; byTerm[label][s.id] = s;
        const subjects = [...new Set(sessionTerms.flatMap(l => (byTerm[l][s.id] ? byTerm[l][s.id].rows.map(r => r.subject) : [])))].sort();
        const subj = subjects.map(name => {
          const scores = sessionTerms.map(l => { const r = byTerm[l][s.id] && byTerm[l][s.id].rows.find(x => x.subject === name); return r ? r.total : null; });
          const have = scores.filter(v => v != null);
          return { subject: name, scores, avg: have.length ? round1(have.reduce((a, b) => a + b, 0) / have.length) : null };
        });
        const termAvgs = sessionTerms.map(l => (byTerm[l][s.id] ? byTerm[l][s.id].avg : null)), have = termAvgs.filter(v => v != null);
        s.cum = { terms: sessionTerms, subjects: subj, termAvgs, avg: have.length ? round1(have.reduce((a, b) => a + b, 0) / have.length) : null };
      });
      out.forEach(s => { s.cum.pos = 1 + out.filter(o => o.cum.avg > s.cum.avg).length; s.cum.of = out.length; s.cum.grade = s.cum.avg == null ? '' : gradeOf(s.cum.avg, grades); });
    }

    // attendance for the term (days the school recorded attendance vs days the student was present)
    if (t && t.starts) {
      const end = t.ends && t.ends < today() ? t.ends : today();
      const opened = one('SELECT COUNT(DISTINCT date) n FROM attendance WHERE school_id=? AND date BETWEEN ? AND ?', sid, t.starts, end).n;
      if (opened) out.forEach(s => {
        const present = one("SELECT COUNT(*) n FROM attendance WHERE student_id=? AND date BETWEEN ? AND ? AND (arr IS NOT NULL OR status IN ('Present','Late'))", s.id, t.starts, end).n;
        s.attendance = { present, opened, absent: Math.max(0, opened - present) };
      });
    }

    // next term begins, form teacher, comments, promotion decision (end of session)
    const next = t ? one('SELECT * FROM terms WHERE school_id=? AND id>? ORDER BY id LIMIT 1', sid, t.id) : null;
    const ft = one('SELECT u.name FROM classes c JOIN users u ON u.id=c.form_teacher_id WHERE c.school_id=? AND c.name=?', sid, cls);
    out.forEach(s => {
      const c = one('SELECT * FROM report_comments WHERE school_id=? AND term=? AND student_id=?', sid, label, s.id);
      s.comments = { teacher: c ? c.teacher_comment || '' : '', principal: c ? c.principal_comment || '' : '' };
      s.suggested = early // based on this term's ratings / average
        ? { teacher: earlyTeacherSuggestion(s.counts, s.subjects), principal: earlyPrincipalSuggestion(s.counts, s.subjects) }
        : { teacher: teacherSuggestion(s.avg), principal: principalSuggestion(s.avg) };
      s.nextTermBegins = next && next.starts ? next.starts : null;
      s.formTeacher = ft ? ft.name : null;
      const p = one('SELECT decision, to_class FROM promotions WHERE school_id=? AND session=? AND student_id=? ORDER BY id DESC LIMIT 1', sid, session, s.id);
      if (p) s.promotion = { decision: p.decision, to: p.to_class };
    });
    return out;
  }

  // Every published term for one student, each computed within the class they were in at that time
  function resultsForStudent(sid, studentId) {
    return termLabels(sid).map(l => {
      const cls = studentTermClass(sid, studentId, l);
      if (!cls) return null;
      const r = termResults(sid, l, cls).find(x => x.id === studentId);
      return r ? Object.assign({ term: l, cls }, r) : null;
    }).filter(Boolean);
  }

  const isFormTeacher = (u, cls) => !!one('SELECT 1 FROM classes WHERE school_id=? AND name=? AND form_teacher_id=?', u.school_id, cls, u.id);
  const canSeeClass = (u, cls) => { if (u.role !== 'admin' && !isFormTeacher(u, cls)) fail(403, 'Only the form teacher of this class or a School Admin can do that.'); };

  route('GET', '/api/reportcards/classes', ['admin', 'teacher'], ({ user, query }) => {
    let classes = classesForTerm(user.school_id, str(query.term)).filter(c => !earlyOff(user.school_id, c));
    if (user.role === 'teacher') classes = classes.filter(c => isFormTeacher(user, c));
    return { classes };
  });
  route('GET', '/api/reportcards', ['admin', 'teacher'], ({ user, query }) => {
    const cls = str(query.cls), term = str(query.term);
    canSeeClass(user, cls);
    return { students: termResults(user.school_id, term, cls) };
  });
  route('PUT', '/api/reportcards/comments', ['admin', 'teacher'], ({ user, body }) => {
    const cls = str(body.cls), term = str(body.term);
    canSeeClass(user, cls);
    const ids = new Set(termResults(user.school_id, term, cls).map(s => s.id)); // early years use ratings, not scores
    const list = Array.isArray(body.comments) ? body.comments.slice(0, 500) : [];
    let n = 0;
    tx(() => list.forEach(c => {
      if (!ids.has(c.id)) return;
      const cur = one('SELECT * FROM report_comments WHERE school_id=? AND term=? AND student_id=?', user.school_id, term, c.id) || {};
      const teacher = c.teacher !== undefined ? str(c.teacher, 500) : cur.teacher_comment || '';
      const principal = user.role === 'admin' && c.principal !== undefined ? str(c.principal, 500) : cur.principal_comment || '';
      run(`INSERT INTO report_comments(school_id,term,student_id,teacher_comment,principal_comment,updated) VALUES(?,?,?,?,?,?)
        ON CONFLICT(school_id,term,student_id) DO UPDATE SET teacher_comment=excluded.teacher_comment, principal_comment=excluded.principal_comment, updated=excluded.updated`,
        user.school_id, term, c.id, teacher, principal, nowIso());
      n++;
    }));
    audit(user, `Saved report card comments: ${cls}, ${term} (${n} student${n === 1 ? '' : 's'})`);
    return { ok: true, n };
  });

  /* ======================= promotion ======================= */
  const bumpSession = s => { const m = /^(\d{4})\/(\d{4})$/.exec(s || ''); return m ? `${+m[1] + 1}/${+m[2] + 1}` : `${new Date().getFullYear()}/${new Date().getFullYear() + 1}`; };

  // Suggest the next class: "JSS 1A" -> "JSS 2A", "JSS 3A" -> "SS 1A", "SS 3 Science" -> graduate
  function suggestTarget(name, existing) {
    const m = /^(Creche|Nursery|KG|Primary|Grade|JSS|SS)\s*(\d*)(\s*)(.*)$/i.exec(name.trim());
    if (!m) return '';
    // keep the arm/department exactly as written: "JSS 1A" -> "A", "SS 1 Science" -> " Science"
    const idx = LEVELS.findIndex(l => l[0].toLowerCase() === m[1].toLowerCase()), level = +m[2] || 1, suffix = m[4] ? m[3] + m[4] : '';
    const [stage, max] = LEVELS[idx];
    if (existing.includes(`${stage} ${level + 1}${suffix}`)) return `${stage} ${level + 1}${suffix}`; // e.g. a school that runs Grade 7–9
    if (level < max) return `${stage} ${level + 1}${suffix}`;
    if (stage === 'SS') return GRADUATE;
    // move to the first level of the next stage the school actually runs (Primary after Nursery/KG, JSS after Primary, SS after JSS)
    const nextStages = stage === 'Creche' ? ['Nursery', 'KG', 'Primary', 'Grade'] : stage === 'Nursery' || stage === 'KG' ? ['Primary', 'Grade'] : stage === 'Primary' || stage === 'Grade' ? ['JSS'] : ['SS'];
    for (const ns of nextStages) {
      const same = `${ns} 1${suffix}`;
      if (existing.includes(same)) return same;
      const any = existing.find(c => new RegExp(`^${ns}\\s*1(?!\\d)`, 'i').test(c));
      if (any) return any;
    }
    return `${nextStages[0]} 1${suffix}`; // will be created
  }

  function sessionState(sid) {
    const terms = all('SELECT * FROM terms WHERE school_id=? ORDER BY id', sid), t = activeTerm(sid);
    const session = t ? t.session : (terms.length ? terms[terms.length - 1].session : '');
    const sessionTerms = terms.filter(x => x.session === session);
    return { terms, t, session, sessionTerms, isLastTerm: !!t && t.id === Math.max(...sessionTerms.map(x => x.id)), nextSession: bumpSession(session) };
  }

  // Average of a student's term averages across the session (used to recommend promote / repeat)
  function sessionAverages(sid, session, cls) {
    const map = {};
    termLabels(sid).filter(l => sessionOf(l) === session).forEach(l => baseResults(sid, l, cls).forEach(s => { (map[s.id] = map[s.id] || []).push(s.avg); }));
    const out = {}; Object.keys(map).forEach(id => { out[id] = round1(map[id].reduce((a, b) => a + b, 0) / map[id].length); });
    return out;
  }

  route('GET', '/api/promotion', ADMIN, ({ user, query }) => {
    const sid = user.school_id, st = sessionState(sid), pass = Math.max(0, Math.min(100, +query.pass || 40));
    const classes = all('SELECT name, department FROM classes WHERE school_id=? ORDER BY name', sid).map(c => c.name);
    const studs = all("SELECT id, name, class_name FROM students WHERE school_id=? AND status='Active' ORDER BY class_name, name", sid);
    const avgByClass = {};
    [...new Set(studs.map(s => s.class_name))].forEach(c => { avgByClass[c] = sessionAverages(sid, st.session, c); });
    const used = [...new Set(studs.map(s => s.class_name))].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
    return {
      session: st.session, nextSession: st.nextSession, activeTerm: st.t ? termLabel(st.t) : null, isLastTerm: st.isLastTerm,
      done: !!one('SELECT 1 FROM promotions WHERE school_id=? AND session=?', sid, st.session),
      undoable: lastPromotion(sid) ? lastPromotion(sid).session : null,
      passMark: pass, existingClasses: classes,
      classes: used.map(c => ({ name: c, students: studs.filter(s => s.class_name === c).length, target: suggestTarget(c, classes) })),
      students: studs.map(s => {
        const avg = avgByClass[s.class_name][s.id] ?? null;
        return { id: s.id, name: s.name, cls: s.class_name, avg, recommend: avg != null && avg < pass ? 'repeat' : 'promote' };
      })
    };
  });

  route('POST', '/api/promotion', ADMIN, ({ user, body }) => {
    const sid = user.school_id, st = sessionState(sid);
    if (!st.session) fail(400, 'Set up your terms first.');
    if (one('SELECT 1 FROM promotions WHERE school_id=? AND session=?', sid, st.session)) fail(409, `Students have already been promoted for ${st.session}.`);
    const recent = lastPromotion(sid);
    if (recent) fail(409, `Students were just promoted out of ${recent.session}. Undo that promotion first, or wait until ${recent.next} has results.`);
    const targets = body.classTargets || {}, decisions = body.decisions || {};
    const start = /^\d{4}-\d{2}-\d{2}$/.test(String(body.nextSessionStart || '')) ? body.nextSessionStart : null;
    const studs = all("SELECT s.*, c.status card FROM students s LEFT JOIN cards c ON c.student_id=s.id WHERE s.school_id=? AND s.status='Active'", sid);
    if (!studs.length) fail(400, 'There are no active students to promote.');
    const existing = all('SELECT name FROM classes WHERE school_id=?', sid).map(c => c.name);
    const count = { promoted: 0, repeated: 0, graduated: 0, withdrawn: 0, newClasses: [] };
    const plan = studs.map(s => {
      let d = ['promote', 'repeat', 'graduate', 'withdraw'].includes(decisions[s.id]) ? decisions[s.id] : 'promote';
      let to = s.class_name;
      if (d === 'promote') {
        const tgt = str(targets[s.class_name], 60) || suggestTarget(s.class_name, existing) || s.class_name;
        if (tgt === GRADUATE) d = 'graduate'; else to = tgt;
      }
      return { s, d, to: d === 'graduate' || d === 'withdraw' ? null : to };
    });
    tx(() => {
      plan.forEach(({ to }) => {
        if (to && !existing.includes(to)) {
          run('INSERT INTO classes(school_id,name,form_teacher_id) VALUES(?,?,NULL)', sid, to);
          subjectsOf(to).forEach(sj => run('INSERT OR IGNORE INTO assignments(school_id,class_name,subject,teacher_id) VALUES(?,?,?,NULL)', sid, to, sj));
          existing.push(to); count.newClasses.push(to);
        }
      });
      plan.forEach(({ s, d, to }) => {
        run('INSERT INTO promotions(school_id,session,student_id,from_class,to_class,decision,prev_status,prev_card,at,by_user) VALUES(?,?,?,?,?,?,?,?,?,?)',
          sid, st.session, s.id, s.class_name, to, d, s.status, s.card || null, nowIso(), user.id);
        if (d === 'graduate' || d === 'withdraw') {
          run('UPDATE students SET status=? WHERE id=?', d === 'graduate' ? 'Graduated' : 'Withdrawn', s.id);
          run("UPDATE cards SET status='Deactivated' WHERE student_id=? AND status='Active'", s.id);
          count[d === 'graduate' ? 'graduated' : 'withdrawn']++;
        } else {
          run('UPDATE students SET class_name=? WHERE id=?', to, s.id);
          count[d === 'repeat' || to === s.class_name ? 'repeated' : 'promoted']++;
        }
      });
      // close this session, open the next one (remember term statuses so undo can restore them exactly)
      run('INSERT OR REPLACE INTO promotion_runs(school_id,session,terms,at) VALUES(?,?,?,?)', sid, st.session, JSON.stringify(st.sessionTerms.map(x => [x.id, x.status])), nowIso());
      run("UPDATE terms SET status='Closed' WHERE school_id=? AND session=?", sid, st.session);
      [['Term 1', 'Active', start], ['Term 2', 'Scheduled', null], ['Term 3', 'Scheduled', null]]
        .forEach(([name, status, starts]) => run('INSERT INTO terms(school_id,session,name,starts,status) VALUES(?,?,?,?,?)', sid, st.nextSession, name, starts, status));
    });
    audit(user, `End of session ${st.session}: ${count.promoted} promoted, ${count.repeated} repeating, ${count.graduated} graduated, ${count.withdrawn} withdrawn. ${st.nextSession} Term 1 is now active.`);
    return { ok: true, session: st.session, nextSession: st.nextSession, ...count };
  });

  function lastPromotion(sid) {
    const p = one('SELECT session FROM promotions WHERE school_id=? ORDER BY id DESC LIMIT 1', sid);
    if (!p) return null;
    const next = bumpSession(p.session), nextTerms = all('SELECT * FROM terms WHERE school_id=? AND session=?', sid, next);
    const ids = nextTerms.map(t => t.id);
    if (!ids.length) return null;
    const ph = ids.map(() => '?').join(',');
    // undo is only safe before the new session has published results or invoices
    if (one(`SELECT 1 FROM sheets WHERE school_id=? AND term_id IN (${ph}) AND status<>'Draft'`, sid, ...ids)) return null;
    if (one(`SELECT 1 FROM invoices WHERE school_id=? AND term_id IN (${ph})`, sid, ...ids)) return null;
    return { session: p.session, next, ids, ph };
  }
  route('POST', '/api/promotion/undo', ADMIN, ({ user }) => {
    const sid = user.school_id, lp = lastPromotion(sid);
    if (!lp) fail(400, 'This promotion can no longer be undone (results or invoices already exist for the new session).');
    const rows = all('SELECT * FROM promotions WHERE school_id=? AND session=?', sid, lp.session);
    tx(() => {
      rows.forEach(p => {
        run('UPDATE students SET class_name=?, status=? WHERE id=? AND school_id=?', p.from_class, p.prev_status || 'Active', p.student_id, sid);
        if (p.prev_card) run('UPDATE cards SET status=? WHERE student_id=?', p.prev_card, p.student_id);
      });
      run(`DELETE FROM sheets WHERE school_id=? AND term_id IN (${lp.ph})`, sid, ...lp.ids);
      run(`DELETE FROM terms WHERE school_id=? AND id IN (${lp.ph})`, sid, ...lp.ids);
      const snap = one('SELECT terms FROM promotion_runs WHERE school_id=? AND session=?', sid, lp.session);
      if (snap) JSON.parse(snap.terms).forEach(([id, status]) => run('UPDATE terms SET status=? WHERE id=? AND school_id=?', status, id, sid));
      else { const last = one('SELECT id FROM terms WHERE school_id=? AND session=? ORDER BY id DESC LIMIT 1', sid, lp.session); if (last) run("UPDATE terms SET status='Active' WHERE id=?", last.id); }
      run('DELETE FROM promotions WHERE school_id=? AND session=?', sid, lp.session);
      run('DELETE FROM promotion_runs WHERE school_id=? AND session=?', sid, lp.session);
    });
    audit(user, `Undid end-of-session promotion for ${lp.session}`);
    return { ok: true, session: lp.session, students: rows.length };
  });

  /* ======================= bulk import ======================= */
  const normGender = g => { const v = String(g || '').trim().toLowerCase(); return v === 'm' || v === 'male' || v === 'boy' ? 'Male' : v === 'f' || v === 'female' || v === 'girl' ? 'Female' : ''; };
  const normPhone = p => {
    let v = String(p == null ? '' : p).replace(/[\s\-().]/g, '');
    if (/^[789]\d{9}$/.test(v)) v = '0' + v;          // Excel dropped the leading 0
    if (/^234[789]\d{9}$/.test(v)) v = '+' + v;
    return v;
  };
  const validDate = d => /^\d{4}-\d{2}-\d{2}$/.test(d) && !isNaN(Date.parse(d + 'T12:00:00'));

  function checkRow(r, ctxRow) {
    const errors = [];
    const v = {
      firstName: str(r.firstName, 80), middleName: str(r.middleName, 80), surname: str(r.surname, 80),
      gender: normGender(r.gender), dob: str(r.dob, 10), cls: str(r.cls, 60).replace(/\s+/g, ' '),
      admissionDate: str(r.admissionDate, 10), admissionNo: str(r.admissionNo, 30).toUpperCase(),
      guardianName: str(r.guardianName, 100), guardianPhone: normPhone(r.guardianPhone), guardianEmail: str(r.guardianEmail, 160).toLowerCase(),
      guardianRel: str(r.guardianRel, 40) || 'Parent', address: str(r.address, 300), stateOrigin: str(r.stateOrigin, 80), lga: str(r.lga, 80)
    };
    if (!v.firstName) errors.push('First name is missing');
    if (!v.surname) errors.push('Surname is missing');
    if (!v.gender) errors.push('Gender must be Male or Female');
    if (v.dob && !validDate(v.dob)) errors.push('Date of birth is not a valid date');
    else if (v.dob && (v.dob > today() || v.dob < '1990-01-01')) errors.push('Date of birth looks wrong');
    if (!v.cls) errors.push('Class is missing');
    else if (!ctxRow.createClasses && !ctxRow.classes.includes(v.cls)) errors.push(`Class "${v.cls}" does not exist`);
    if (v.admissionDate && !validDate(v.admissionDate)) errors.push('Admission date is not a valid date');
    if (!v.guardianName) errors.push('Guardian name is missing');
    if (!isPhone(v.guardianPhone)) errors.push('Guardian phone must be a Nigerian number, e.g. 08031234567');
    if (!v.guardianEmail) errors.push('Guardian email is missing');
    else if (!isEmail(v.guardianEmail)) errors.push('Guardian email is not valid');
    if (v.admissionNo) {
      if (!/^[A-Z0-9/_-]{3,30}$/.test(v.admissionNo)) errors.push('Admission number may only use letters, numbers, / - _');
      else if (one('SELECT 1 FROM students WHERE id=?', v.admissionNo)) errors.push(`Admission number ${v.admissionNo} is already used`);
      else if (ctxRow.seenAdm.has(v.admissionNo)) errors.push(`Admission number ${v.admissionNo} appears twice in the file`);
      ctxRow.seenAdm.add(v.admissionNo);
    }
    const fullName = [v.firstName, v.middleName, v.surname].filter(Boolean).join(' ');
    if (v.firstName && v.surname && v.cls) {
      const key = (fullName + '|' + v.cls + '|' + v.dob).toLowerCase();
      const dup = one("SELECT id FROM students WHERE school_id=? AND lower(name)=? AND class_name=? AND COALESCE(dob,'')=? AND status<>'Draft'", ctxRow.sid, fullName.toLowerCase(), v.cls, v.dob);
      if (dup) errors.push(`Already registered as ${dup.id}`);
      else if (ctxRow.seenKey.has(key)) errors.push('Same student appears twice in the file');
      ctxRow.seenKey.add(key);
    }
    return { v, fullName, errors };
  }

  route('POST', '/api/students/import', ADMIN, ({ user, body }) => {
    const sid = user.school_id, rows = Array.isArray(body.rows) ? body.rows : [];
    if (!rows.length) fail(400, 'The file has no student rows.');
    if (rows.length > 2000) fail(400, 'Import up to 2,000 students at a time. Split the file and try again.');
    const createClasses = body.createClasses !== false;
    const c = { sid, createClasses, classes: all('SELECT name FROM classes WHERE school_id=?', sid).map(x => x.name), seenAdm: new Set(), seenKey: new Set() };
    const checked = rows.map((r, i) => Object.assign({ row: +r._row || i + 2 }, checkRow(r || {}, c)));
    const valid = checked.filter(x => !x.errors.length);
    const newClasses = [...new Set(valid.map(x => x.v.cls).filter(n => !c.classes.includes(n)))];
    const summary = { total: checked.length, valid: valid.length, invalid: checked.length - valid.length, newClasses,
      results: checked.map(x => ({ row: x.row, name: x.fullName, cls: x.v.cls, errors: x.errors })) };
    if (body.dryRun) return Object.assign({ ok: true, dryRun: true }, summary);
    if (!valid.length) fail(400, 'No rows are ready to import. Fix the errors and try again.', summary);

    const t = activeTerm(sid), created = [];
    tx(() => {
      newClasses.forEach(n => {
        run('INSERT INTO classes(school_id,name,form_teacher_id) VALUES(?,?,NULL)', sid, n);
        subjectsOf(n).forEach(sj => run('INSERT OR IGNORE INTO assignments(school_id,class_name,subject,teacher_id) VALUES(?,?,?,NULL)', sid, n, sj));
      });
      valid.forEach(x => {
        const v = x.v, id = v.admissionNo || nextAdm(sid);
        run(`INSERT INTO students(id,school_id,name,class_name,gender,dob,enrolled,status,first_name,middle_name,surname,nationality,state_origin,lga,address,admission_type,session,term,billing_term_id,confirmation)
          VALUES(?,?,?,?,?,?,?,'Active',?,?,?,'Nigerian',?,?,?,'Imported',?,?,?,?)`,
          id, sid, x.fullName, v.cls, v.gender, v.dob || null, v.admissionDate || today(), v.firstName, v.middleName, v.surname, v.stateOrigin, v.lga, v.address,
          t ? t.session : null, t ? t.name : null, t ? t.id : null, JSON.stringify({ imported: true, importedAt: nowIso(), by: user.email }));
        run('INSERT INTO guardians(student_id,name,phone,email,rel,address) VALUES(?,?,?,?,?,?)', id, v.guardianName, v.guardianPhone, v.guardianEmail, v.guardianRel, v.address);
        run("INSERT INTO cards(student_id,status,ver) VALUES(?,'Not issued',1)", id);
        if (t) all("SELECT id FROM sheets WHERE school_id=? AND term_id=? AND class_name=? AND status IN ('Draft','Returned')", sid, t.id, v.cls)
          .forEach(sh => run('INSERT OR IGNORE INTO scores(sheet_id,student_id) VALUES(?,?)', sh.id, id));
        created.push(id);
      });
    });
    audit(user, `Imported ${created.length} student${created.length === 1 ? '' : 's'} from a spreadsheet${newClasses.length ? ` (new classes: ${newClasses.join(', ')})` : ''}`);
    return Object.assign({ ok: true, created: created.length, ids: created }, summary);
  });

  return { termLabels, termResults, resultsForStudent, classesForTerm, suggestTarget, GRADUATE };
};
