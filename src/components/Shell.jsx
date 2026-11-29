import React, { useEffect, useState } from 'react';
import {
  Activity, Award, BarChart3, Bell, BookOpen, Building2, CalendarDays,
  CheckCircle2, ClipboardCheck, CreditCard, GraduationCap, IdCard,
  LayoutDashboard, LogOut, Menu, Monitor, PenLine, QrCode, ScrollText,
  Settings, UserCircle, Users, X, ArrowUpCircle, MessageSquareText, LifeBuoy, Megaphone, ShieldCheck, Lock
} from 'lucide-react';
import { ROLE_LABEL, fmtDay, fmtWhen } from '../lib/format';

const NAV_ICONS = {
  overview: LayoutDashboard,
  dashboard: LayoutDashboard,
  schools: Building2,
  users: Users,
  billing: CreditCard,
  audit: ScrollText,
  health: Activity,
  students: GraduationCap,
  staff: Users,
  classes: BookOpen,
  results: Award,
  cbt: Monitor,
  idcards: IdCard,
  attendance: ClipboardCheck,
  gate: QrCode,
  pickup: ShieldCheck,
  events: CalendarDays,
  notifications: Bell,
  reports: BarChart3,
  settings: Settings,
  scores: PenLine,
  approvals: CheckCircle2,
  profile: UserCircle,
  promotion: ArrowUpCircle,
  comments: MessageSquareText,
  support: LifeBuoy,
  updates: Megaphone
};

export function Shell({
  role, user, schoolLogo, navItems, screen, events = [], eventsUnread = 0, onMarkEventsSeen,
  updates = [], updatesUnread = 0, onMarkUpdatesSeen, supportRecent = [], supportUnread = 0, onOpenSupport, onNav, onSignOut, children
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [bellOpen, setBellOpen] = useState(false);
  const sub = user?.school ? user.school.name : 'SIS Platform';
  const logo = schoolLogo ?? user?.school?.logo ?? '';
  const showBell = role !== 'gate';
  const showEvents = role === 'student' || role === 'teacher';
  const bellCount = (showEvents ? eventsUnread : 0) + updatesUnread + supportUnread;
  const [unreadSnap, setUnreadSnap] = useState({}); // which updates were unread when the panel opened
  const [openUpdate, setOpenUpdate] = useState(null);

  useEffect(() => {
    setMenuOpen(false);
    setBellOpen(false);
  }, [screen]);

  useEffect(() => {
    if (!menuOpen && !bellOpen) return;
    const onKey = e => {
      if (e.key === 'Escape') {
        setMenuOpen(false);
        setBellOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [menuOpen, bellOpen]);

  const toggleBell = () => {
    const next = !bellOpen;
    if (next) {
      setUnreadSnap(Object.fromEntries(updates.filter(u => u.unread).map(u => [u.id, true])));
      if (showEvents && eventsUnread > 0 && onMarkEventsSeen) onMarkEventsSeen();
      if (updatesUnread > 0 && onMarkUpdatesSeen) onMarkUpdatesSeen();
    }
    setBellOpen(next);
  };

  const recentEvents = events.slice().sort((a, b) => (b.created || '').localeCompare(a.created || '')).slice(0, 5);

  return (
    <div className="grid grid-cols-[240px_1fr] max-md:grid-cols-1 min-h-screen max-md:min-h-0">
      <aside
        aria-label="Main navigation"
        className="bg-linear-to-b from-sis-navy via-sis-navy to-[#0E3157] text-white px-3 py-4 flex flex-col gap-0.5 sticky top-0 self-start h-screen overflow-visible max-md:static max-md:h-auto max-md:p-3 max-md:gap-3 no-print z-20"
      >
        <div className="flex items-center justify-between gap-2 px-2 pb-5 pt-2 mb-2 border-b border-white/15 max-md:border-b-0 max-md:p-0 max-md:mb-0 relative">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              aria-label={menuOpen ? 'Close navigation menu' : 'Open navigation menu'}
              aria-expanded={menuOpen}
              aria-controls="sis-nav-menu"
              onClick={() => setMenuOpen(v => !v)}
              className="md:hidden inline-flex items-center justify-center w-9 h-9 rounded-lg border border-white/25 bg-white/10 hover:bg-white/15 text-white flex-none"
            >
              {menuOpen ? <X className="w-5 h-5" aria-hidden="true" /> : <Menu className="w-5 h-5" aria-hidden="true" />}
            </button>

            {logo ? (
              <img
                src={logo}
                alt={sub}
                className="w-10 h-10 max-md:w-8.5 max-md:h-8.5 rounded-xl bg-white object-contain p-0.5 flex-none"
              />
            ) : (
              <span className="relative w-10 h-10 max-md:w-8.5 max-md:h-8.5 rounded-xl bg-white text-sis-navy font-extrabold text-[15px] max-md:text-[13px] flex items-center justify-center flex-none tracking-tight shadow-[0_6px_18px_-6px_rgba(15,157,168,0.8)]">
                SIS
                <span aria-hidden="true" className="absolute -top-1 -right-1 w-3 h-3 rounded-full bg-sis-blue border-2 border-sis-navy" />
              </span>
            )}
            <div className="flex flex-col min-w-0 leading-4.5 text-white/80">
              <b className="text-white text-[14px] whitespace-nowrap">{ROLE_LABEL[role]}</b>
              <span className="text-[12px] truncate">{sub}</span>
            </div>
          </div>

          {showBell ? (
            <div className="flex items-center flex-none">
              <button
                type="button"
                aria-label={`Notifications${bellCount ? ` (${bellCount} new)` : ''}`}
                aria-expanded={bellOpen}
                onClick={toggleBell}
                className="relative inline-flex items-center justify-center w-9 h-9 rounded-lg border border-white/25 bg-white/10 hover:bg-white/20 text-white transition-colors"
              >
                <Bell className="w-4 h-4" aria-hidden="true" />
                {bellCount > 0 ? (
                  <span className="absolute -top-1.5 -right-1.5 min-w-4.5 h-4.5 px-1 rounded-full bg-[#DC2626] text-white text-[10px] font-bold flex items-center justify-center leading-none">
                    {bellCount > 9 ? '9+' : bellCount}
                  </span>
                ) : null}
              </button>
            </div>
          ) : null}

          {showBell && bellOpen ? (
            <div
              role="region"
              aria-label="Notifications"
              className="absolute top-full left-0 md:left-2 right-0 md:right-auto md:w-90 mt-2 bg-white text-[#0B2545] rounded-xl shadow-[0_12px_32px_rgba(11,37,69,0.22)] border border-sis-border p-3 z-40 flex flex-col gap-3 max-h-[75vh] overflow-auto"
            >
              {(role === 'admin' || role === 'super') ? (
                <section className="flex flex-col gap-1.5">
                  <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-sis-border">
                    <strong className="text-[13px] text-sis-navy">{role === 'super' ? 'Support inbox' : 'Support'}</strong>
                    <button type="button" onClick={() => { setBellOpen(false); onNav('support'); }} className="text-[12px] font-semibold text-sis-azure hover:text-sis-azure-hover hover:underline bg-transparent border-0 p-0 cursor-pointer">
                      {role === 'super' ? 'Open inbox' : 'Contact support'}
                    </button>
                  </div>
                  {supportRecent.length ? supportRecent.map(t => (
                    <button key={t.id} type="button" onClick={() => { setBellOpen(false); if (onOpenSupport) onOpenSupport(t.id); else onNav('support'); }}
                      className="text-left p-2 rounded-lg hover:bg-sis-bg border border-transparent hover:border-sis-border bg-transparent flex gap-2 items-start">
                      <span className="mt-1.5 w-2 h-2 rounded-full bg-[#DC2626] flex-none" aria-label="New" />
                      <span className="min-w-0">
                        <span className="block text-[13px] font-semibold truncate">{t.title}</span>
                        <span className="block text-[11px] text-[#4A5C73]">{fmtWhen(t.at)}</span>
                      </span>
                    </button>
                  )) : <div className="text-[12px] text-[#4A5C73] py-1">{role === 'super' ? 'No unread messages from schools.' : 'No new replies.'}</div>}
                </section>
              ) : null}

              <section className="flex flex-col gap-1.5">
                <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-sis-border">
                  <strong className="text-[13px] text-sis-navy">What&rsquo;s new in SIS</strong>
                  {role === 'super' ? (
                    <button type="button" onClick={() => { setBellOpen(false); onNav('updates'); }} className="text-[12px] font-semibold text-sis-azure hover:text-sis-azure-hover hover:underline bg-transparent border-0 p-0 cursor-pointer">
                      Post an update
                    </button>
                  ) : null}
                </div>
                {updates.length ? updates.slice(0, 6).map(u => {
                  const isNew = !!unreadSnap[u.id];
                  const expanded = openUpdate === u.id;
                  return (
                    <button key={u.id} type="button" onClick={() => setOpenUpdate(expanded ? null : u.id)} aria-expanded={expanded}
                      className={`text-left p-2 rounded-lg border bg-transparent flex gap-2 items-start ${isNew ? 'border-[#B3E0E4] bg-sis-tint/40' : 'border-transparent hover:bg-sis-bg hover:border-sis-border'}`}>
                      <span className={`mt-1.5 w-2 h-2 rounded-full flex-none ${isNew ? 'bg-sis-blue' : 'bg-transparent'}`} aria-label={isNew ? 'New' : undefined} />
                      <span className="min-w-0">
                        <span className="block text-[13px] font-semibold">{u.title}</span>
                        <span className={`block text-[12px] text-[#4A5C73] whitespace-pre-line ${expanded ? '' : 'line-clamp-2'}`}>{u.body}</span>
                        <span className="block text-[11px] text-[#94A3B8] mt-0.5">{fmtWhen(u.created)}</span>
                      </span>
                    </button>
                  );
                }) : <div className="text-[12px] text-[#4A5C73] py-1">No updates yet.</div>}
              </section>

              {showEvents ? (
                <section className="flex flex-col gap-1.5">
                  <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-sis-border">
                    <strong className="text-[13px] text-sis-navy">School events</strong>
                    <button type="button" onClick={() => { setBellOpen(false); onNav('events'); }} className="text-[12px] font-semibold text-sis-azure hover:text-sis-azure-hover hover:underline bg-transparent border-0 p-0 cursor-pointer">
                      View calendar
                    </button>
                  </div>
                  {recentEvents.length ? recentEvents.map(ev => (
                    <button key={ev.id} type="button" onClick={() => { setBellOpen(false); onNav('events'); }}
                      className="text-left p-2 rounded-lg hover:bg-sis-bg border border-transparent hover:border-sis-border transition-colors bg-transparent">
                      <div className="text-[13px] font-semibold text-[#0B2545] truncate">{ev.title}</div>
                      <div className="text-[11px] text-[#4A5C73]">
                        {fmtDay(ev.eventDate)}{ev.startTime ? ` · ${ev.startTime}` : ''}{ev.location ? ` · ${ev.location}` : ''}
                      </div>
                    </button>
                  )) : <div className="text-[12px] text-[#4A5C73] py-1">No school events posted yet.</div>}
                </section>
              ) : null}
            </div>
          ) : null}
        </div>

        {menuOpen ? (
          <div
            aria-hidden="true"
            onClick={() => setMenuOpen(false)}
            className="md:hidden fixed inset-0 bg-[#0B2545]/50 z-40"
          />
        ) : null}

        <div
          id="sis-nav-menu"
          className={`${
            menuOpen
              ? 'max-md:fixed max-md:inset-y-0 max-md:left-0 max-md:w-64 max-md:bg-sis-navy max-md:p-3 max-md:z-50 max-md:shadow-[4px_0_24px_rgba(11,37,69,0.35)] max-md:overflow-auto flex'
              : 'hidden'
          } flex-col gap-1 md:flex md:flex-1 md:overflow-auto md:p-0 md:border-0 md:bg-transparent`}
        >
          <div className="hidden max-md:flex items-center justify-between gap-2 px-1 pb-3 mb-2 border-b border-white/15">
            <div className="flex items-center gap-2.5 min-w-0">
              {logo ? (
                <img src={logo} alt={sub} className="w-8 h-8 rounded-lg bg-white object-contain p-0.5 flex-none" />
              ) : (
                <span className="w-8 h-8 rounded-lg bg-white text-sis-navy font-extrabold text-[13px] flex items-center justify-center flex-none">SIS</span>
              )}
              <div className="flex flex-col min-w-0 leading-4 text-white/80">
                <b className="text-white text-[13px] truncate">{ROLE_LABEL[role]}</b>
                <span className="text-[11px] truncate">{sub}</span>
              </div>
            </div>
            <button
              type="button"
              aria-label="Close navigation menu"
              onClick={() => setMenuOpen(false)}
              className="inline-flex items-center justify-center w-8 h-8 rounded-lg border border-white/25 bg-white/10 hover:bg-white/15 text-white flex-none"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
          {navItems.map(([k, label, lock]) => {
            const active = k === screen;
            const Icon = NAV_ICONS[k] || LayoutDashboard;
            return (
              <button
                key={k}
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  onNav(k);
                }}
                aria-current={active ? 'page' : undefined}
                className={`flex items-center justify-between w-full text-left px-3 py-2 rounded-lg text-[14px] leading-5 relative whitespace-nowrap transition-all ${
                  active
                    ? 'bg-sis-blue text-white font-semibold shadow-[0_8px_22px_-8px_rgba(15,157,168,0.95)]'
                    : 'text-white/80 font-normal hover:bg-white/8 hover:text-white hover:translate-x-0.5'
                }`}
              >
                {active ? (
                  <span
                    aria-hidden="true"
                    className="absolute -left-3 top-2 bottom-2 w-1 rounded-r bg-sis-accent shadow-[0_0_12px_2px_rgba(95,211,219,0.7)] max-md:hidden"
                  />
                ) : null}
                <span className="flex items-center gap-2.5 min-w-0">
                  <Icon className={`w-4 h-4 flex-none ${active ? 'opacity-100' : 'opacity-75'}`} aria-hidden="true" />
                  <span className="truncate">{label}</span>
                </span>
                {lock ? <Lock className={`w-3.5 h-3.5 flex-none ${active ? 'opacity-90' : 'opacity-50'}`} aria-label="Not in your plan" /> : null}
                {k === 'support' && supportUnread > 0 ? (
                  <span className="ml-2 min-w-5 h-5 px-1.5 rounded-full bg-[#DC2626] text-white text-[11px] font-bold inline-flex items-center justify-center">
                    {supportUnread > 9 ? '9+' : supportUnread}
                  </span>
                ) : null}
                {k === 'events' && eventsUnread > 0 ? (
                  <span className="ml-2 min-w-5 h-5 px-1.5 rounded-full bg-[#DC2626] text-white text-[11px] font-bold inline-flex items-center justify-center">
                    {eventsUnread > 9 ? '9+' : eventsUnread}
                  </span>
                ) : null}
              </button>
            );
          })}

          <div className="mt-auto pt-3 px-2 pb-2 border-t border-white/15 flex items-center gap-2.5 flex-none text-[12px] text-white/70 max-md:mt-1">
            <span aria-hidden="true" className="w-9 h-9 rounded-full bg-linear-to-br from-sis-blue to-sis-azure text-white font-bold text-[13px] flex items-center justify-center flex-none ring-2 ring-white/15">
              {(user?.name || '?').split(' ').filter(Boolean).slice(0, 2).map(w => w[0]).join('').toUpperCase()}
            </span>
            <span className="flex flex-col gap-0.5 min-w-0">
              <strong className="text-white truncate">{user?.name}</strong>
              <span className="truncate">{user?.email}</span>
            </span>
          </div>

          <button
            type="button"
            onClick={() => {
              setMenuOpen(false);
              onSignOut();
            }}
            className="flex items-center justify-center gap-2 w-full px-3 py-2.5 rounded-lg text-[14px] font-semibold leading-5 bg-sis-danger hover:bg-sis-danger-hover text-white whitespace-nowrap transition-colors cursor-pointer shadow-[0_8px_20px_-8px_rgba(220,38,38,0.8)]"
          >
            <LogOut className="w-4 h-4 flex-none" aria-hidden="true" />
            <span>Sign out</span>
          </button>
        </div>
      </aside>

      <main className="p-8 pb-12 max-md:p-4 flex flex-col gap-6 max-md:gap-4 min-w-0" id="main">
        {children}
      </main>
    </div>
  );
}
