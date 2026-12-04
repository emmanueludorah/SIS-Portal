import React, { useMemo, useState } from 'react';
import { CalendarDays, ChevronLeft, ChevronRight, Clock, MapPin, Trash2 } from 'lucide-react';
import { Button, Card, Chip, EmptyBox } from './ui';
import { fmtDay } from '../lib/format';

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

const pad2 = n => String(n).padStart(2, '0');
const toYmd = d => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;

export function SchoolCalendar({ events = [], canDelete = false, onDeleteEvent }) {
  const todayStr = toYmd(new Date());
  // open on this month, with the next upcoming event selected (or the latest past one if nothing is coming up)
  const upcoming = events.find(e => e.eventDate >= todayStr) || events[events.length - 1] || null;
  const [cursor, setCursor] = useState(() => {
    const d = new Date();
    return new Date(d.getFullYear(), d.getMonth(), 1);
  });
  const [selectedId, setSelectedId] = useState(() => upcoming?.id || null);

  const selectedEvent = events.find(e => e.id === selectedId) || upcoming;

  const { monthLabel, cells, byDate } = useMemo(() => {
    const y = cursor.getFullYear();
    const m = cursor.getMonth();
    const firstDow = new Date(y, m, 1).getDay();
    const daysInMonth = new Date(y, m + 1, 0).getDate();
    const list = [];
    for (let i = 0; i < firstDow; i++) list.push(null);
    for (let day = 1; day <= daysInMonth; day++) {
      list.push(`${y}-${pad2(m + 1)}-${pad2(day)}`);
    }
    const map = {};
    events.forEach(ev => {
      (map[ev.eventDate] = map[ev.eventDate] || []).push(ev);
    });
    return {
      monthLabel: cursor.toLocaleDateString('en-GB', { month: 'long', year: 'numeric' }),
      cells: list,
      byDate: map
    };
  }, [cursor, events]);

  const shiftMonth = delta => setCursor(d => new Date(d.getFullYear(), d.getMonth() + delta, 1));

  return (
    <div className="flex flex-col gap-6">
      <div className="grid grid-cols-[1.45fr_1fr] max-lg:grid-cols-1 gap-6 items-start">
        <Card
          title={monthLabel}
          action={
            <div className="flex items-center gap-1.5">
              <Button variant="secondary" size="sm" onClick={() => shiftMonth(-1)} aria-label="Previous month">
                <ChevronLeft className="w-4 h-4" />
              </Button>
              <Button
                variant="secondary"
                size="sm"
                onClick={() => {
                  const now = new Date();
                  setCursor(new Date(now.getFullYear(), now.getMonth(), 1));
                }}
              >
                Today
              </Button>
              <Button variant="secondary" size="sm" onClick={() => shiftMonth(1)} aria-label="Next month">
                <ChevronRight className="w-4 h-4" />
              </Button>
            </div>
          }
        >
          <div className="grid grid-cols-7 gap-1 text-center text-[11px] font-semibold text-[#4A5C73]">
            {WEEKDAYS.map(w => (
              <div key={w} className="py-1">{w}</div>
            ))}
          </div>
          <div className="grid grid-cols-7 gap-1.5">
            {cells.map((ymdStr, i) => {
              if (!ymdStr) return <div key={`empty-${i}`} className="min-h-18 max-sm:min-h-13 rounded-lg bg-sis-bg/40" />;
              const dayNum = Number(ymdStr.slice(8));
              const dayEvents = byDate[ymdStr] || [];
              const isToday = ymdStr === todayStr;
              const hasSel = selectedEvent && selectedEvent.eventDate === ymdStr;
              return (
                <button
                  key={ymdStr}
                  type="button"
                  onClick={() => {
                    if (dayEvents.length) setSelectedId(dayEvents[0].id);
                  }}
                  className={`min-h-18 max-sm:min-h-13 p-1.5 rounded-lg border text-left flex flex-col gap-1 transition-colors ${
                    hasSel
                      ? 'border-sis-blue bg-sis-tint/70'
                      : isToday
                        ? 'border-sis-blue/60 bg-white'
                        : 'border-sis-border bg-white hover:bg-sis-zebra'
                  }`}
                >
                  <span
                    className={`text-[12px] leading-5 font-semibold inline-flex w-6 h-6 items-center justify-center rounded-full ${
                      isToday ? 'bg-sis-blue text-white' : 'text-[#0B2545]'
                    }`}
                  >
                    {dayNum}
                  </span>
                  {dayEvents.slice(0, 2).map(ev => (
                    <span
                      key={ev.id}
                      onClick={e => {
                        e.stopPropagation();
                        setSelectedId(ev.id);
                      }}
                      className="block w-full truncate text-[10px] font-semibold px-1.5 py-0.5 rounded bg-sis-tint text-[#0B2545]"
                    >
                      {ev.title}
                    </span>
                  ))}
                  {dayEvents.length > 2 ? (
                    <span className="text-[10px] text-[#4A5C73] font-medium">+{dayEvents.length - 2} more</span>
                  ) : null}
                </button>
              );
            })}
          </div>
        </Card>

        <Card title="Event details">
          {selectedEvent ? (
            <div className="flex flex-col gap-3">
              <div className="flex items-start justify-between gap-2">
                <h3 className="text-[18px] font-bold text-sis-navy m-0">{selectedEvent.title}</h3>
                <Chip label={selectedEvent.category || 'General'} kindOverride="Info" />
              </div>
              <div className="flex flex-col gap-1.5 text-[13px] text-[#4A5C73]">
                <div className="flex items-center gap-2">
                  <CalendarDays className="w-4 h-4 text-sis-blue flex-none" />
                  <span><strong className="text-[#0B2545]">{fmtDay(selectedEvent.eventDate)}</strong></span>
                </div>
                {selectedEvent.startTime ? (
                  <div className="flex items-center gap-2">
                    <Clock className="w-4 h-4 text-sis-blue flex-none" />
                    <span>
                      {selectedEvent.startTime}
                      {selectedEvent.endTime ? ` – ${selectedEvent.endTime}` : ''}
                    </span>
                  </div>
                ) : null}
                {selectedEvent.location ? (
                  <div className="flex items-center gap-2">
                    <MapPin className="w-4 h-4 text-sis-blue flex-none" />
                    <span>{selectedEvent.location}</span>
                  </div>
                ) : null}
              </div>
              <div className="bg-sis-zebra border border-sis-border rounded-xl p-3.5 text-[13px] text-[#0B2545] whitespace-pre-wrap">
                {selectedEvent.description}
              </div>
              <div className="flex items-center justify-between text-[12px] text-[#4A5C73] pt-1 border-t border-sis-border">
                <span>Audience: {selectedEvent.audience || 'All'} · By {selectedEvent.createdBy || 'School Admin'}</span>
                {canDelete && onDeleteEvent ? (
                  <button
                    type="button"
                    title="Delete event"
                    aria-label={`Delete ${selectedEvent.title}`}
                    onClick={() => onDeleteEvent(selectedEvent)}
                    className="inline-flex items-center justify-center w-8 h-8 rounded-lg bg-sis-danger-tint text-sis-danger border border-[#FECACA] hover:bg-sis-danger hover:text-white hover:border-transparent transition-colors cursor-pointer flex-none"
                  >
                    <Trash2 className="w-4 h-4" aria-hidden="true" />
                  </button>
                ) : null}
              </div>
            </div>
          ) : (
            <EmptyBox title="No school events yet" msg="Events posted by the School Admin will appear here with full details." />
          )}
        </Card>
      </div>

      <Card title={`Scheduled events (${events.length})`}>
        {events.length ? (
          <div className="flex flex-col divide-y divide-sis-border">
            {events.map(ev => (
              <div
                key={ev.id}
                onClick={() => setSelectedId(ev.id)}
                className={`py-3 first:pt-0 last:pb-0 flex items-start justify-between gap-4 flex-wrap cursor-pointer rounded-lg px-2 -mx-2 transition-colors ${
                  selectedEvent?.id === ev.id ? 'bg-sis-zebra' : 'hover:bg-sis-bg/60'
                }`}
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <strong className="text-[#0B2545]">{ev.title}</strong>
                    <Chip label={ev.category || 'General'} kindOverride="Info" />
                    {ev.audience && ev.audience !== 'All' ? <Chip label={ev.audience} kindOverride="Scheduled" /> : null}
                  </div>
                  <div className="text-[12px] text-[#4A5C73] mt-0.5">
                    {fmtDay(ev.eventDate)}
                    {ev.startTime ? ` · ${ev.startTime}${ev.endTime ? `–${ev.endTime}` : ''}` : ''}
                    {ev.location ? ` · ${ev.location}` : ''}
                  </div>
                  <p className="text-[13px] text-[#0B2545] mt-1 mb-0 line-clamp-2">{ev.description}</p>
                </div>
                {canDelete && onDeleteEvent ? (
                  <button
                    type="button"
                    title="Delete event"
                    aria-label={`Delete ${ev.title}`}
                    onClick={e => {
                      e.stopPropagation();
                      onDeleteEvent(ev);
                    }}
                    className="inline-flex items-center justify-center w-8 h-8 rounded-lg bg-sis-danger-tint text-sis-danger border border-[#FECACA] hover:bg-sis-danger hover:text-white hover:border-transparent transition-colors cursor-pointer flex-none flex-none"
                  >
                    <Trash2 className="w-4 h-4" aria-hidden="true" />
                  </button>
                ) : null}
              </div>
            ))}
          </div>
        ) : (
          <EmptyBox title="No events posted yet" msg="Check back later for upcoming school events." />
        )}
      </Card>
    </div>
  );
}
