import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Activity, ArrowDown, ArrowUpRight, BarChart3, BookmarkCheck, CalendarDays, Check, ChevronDown, ChevronRight, CircleAlert, Clock3, Command, Compass, ExternalLink, Filter, Fingerprint, LayoutDashboard, LoaderCircle, MapPin, RefreshCw, Search, Ticket, Users, X } from 'lucide-react';
import { supabase, supabaseConfigured } from './supabaseClient.js';
import './styles.css';

const API = import.meta.env.VITE_API_URL || 'https://campus-connect-i2ad.onrender.com';

async function request(path, options = {}) {
  const response = await fetch(`${API}${path}`, {
    ...options,
    headers: {
      Accept: 'application/json',
      ...(options.body ? { 'Content-Type': 'application/json' } : {}),
      ...options.headers,
    },
  });
  const raw = await response.text();
  let body;
  try { body = raw ? JSON.parse(raw) : null; } catch { body = raw; }
  if (!response.ok) {
    const error = new Error(body?.message || body?.detail || body?.error || `Request failed (${response.status})`);
    error.status = response.status;
    throw error;
  }
  return body;
}

const rows = (value) => Array.isArray(value) ? value : value?.events || value?.registrations || value?.data || value?.results || [];
const eventId = (event) => event?.id ?? event?.event_id ?? event?.uuid;
const title = (event) => event?.title ?? event?.name ?? event?.event_name ?? 'Campus event';
const dateValue = (event) => event?.event_date ?? event?.date ?? event?.starts_at ?? event?.start_time ?? event?.timestamp;
const capacity = (event) => Number(event?.capacity ?? event?.max_attendees ?? event?.limit ?? 0);
const attendeeCount = (event) => Number(event?.registration_count ?? event?.attendee_count ?? event?.registrations_count ?? event?.registered_count ?? 0);
const category = (event) => event?.category ?? event?.type ?? 'Campus';
const description = (event) => event?.description ?? event?.details ?? 'Join the campus community for this upcoming event.';
const formatDate = (value) => {
  if (!value) return 'DATE TBD';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  return new Intl.DateTimeFormat('en', { weekday: 'short', month: 'short', day: '2-digit', hour: '2-digit', minute: '2-digit' }).format(date).toUpperCase();
};

function App() {
  const [events, setEvents] = useState([]);
  const [registrations, setRegistrations] = useState([]);
  const [selectedUserId, setSelectedUserId] = useState(() => {
    try { return window.localStorage.getItem('quadpulse-selected-user-id') || ''; } catch { return ''; }
  });
  const [userIds, setUserIds] = useState([]);
  const [userIdOpen, setUserIdOpen] = useState(false);
  const [userIdsLoading, setUserIdsLoading] = useState(false);
  const [userIdsError, setUserIdsError] = useState('');
  const [tab, setTab] = useState('discover');
  const [filter, setFilter] = useState('All events');
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState(null);
  const [attendees, setAttendees] = useState([]);
  const [attendeeEvent, setAttendeeEvent] = useState(null);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState(null);
  const [problem, setProblem] = useState('');
  const [commandOpen, setCommandOpen] = useState(false);
  const [legacyOpen, setLegacyOpen] = useState(false);
  const legacyMenuRef = useRef(null);
  const userMenuRef = useRef(null);
  const manageableEvents = useMemo(() => selectedUserId
    ? events.filter((event) => String(event.organizer_id ?? '') === selectedUserId)
    : events, [events, selectedUserId]);

  async function loadUserIds() {
    if (!supabaseConfigured || !supabase) {
      setUserIdsError('Supabase is not configured. Add VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY to frontend/.env.local.');
      setUserIds([]);
      return;
    }
    setUserIdsLoading(true);
    setUserIdsError('');
    try {
      const result = [];
      const pageSize = 1000;
      for (let offset = 0; ; offset += pageSize) {
        const { data, error } = await supabase
          .from('users')
          .select('id')
          .order('id', { ascending: true })
          .range(offset, offset + pageSize - 1);
        if (error) throw error;
        result.push(...(data || []).map((row) => String(row.id)).filter(Boolean));
        if (!data || data.length < pageSize) break;
      }
      setUserIds(result);
      if (!result.length) setUserIdsError('No user IDs are visible to the public Supabase client. Check the public.users table and its anonymous read policy.');
    } catch (error) {
      setUserIds([]);
      setUserIdsError(error.message || 'Could not load IDs from Supabase.');
    } finally {
      setUserIdsLoading(false);
    }
  }

  async function load() {
    setLoading(true); setProblem('');
    try {
      const [eventResult, registrationResult] = await Promise.allSettled([
        request('/api/events'),
        selectedUserId
          ? request(`/api/me/registrations?user_id=${encodeURIComponent(selectedUserId)}`)
          : Promise.resolve([]),
      ]);
      if (eventResult.status === 'fulfilled') setEvents(rows(eventResult.value));
      else { setEvents([]); setProblem(eventResult.reason.message); }
      if (registrationResult.status === 'fulfilled') setRegistrations(rows(registrationResult.value));
      else setRegistrations([]);
    } finally { setLoading(false); }
  }

  useEffect(() => { load(); }, [selectedUserId]);

  useEffect(() => {
    try {
      if (selectedUserId) window.localStorage.setItem('quadpulse-selected-user-id', selectedUserId);
      else window.localStorage.removeItem('quadpulse-selected-user-id');
    } catch { /* Storage can be disabled by browser privacy settings. */ }
  }, [selectedUserId]);

  useEffect(() => {
    const onKeyDown = (event) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault(); setCommandOpen((open) => !open);
      }
      if (event.key === 'Escape') { setCommandOpen(false); setLegacyOpen(false); setUserIdOpen(false); setSelected(null); setAttendeeEvent(null); }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  useEffect(() => {
    const onPointerDown = (event) => {
      if (!legacyMenuRef.current?.contains(event.target)) setLegacyOpen(false);
      if (!userMenuRef.current?.contains(event.target)) setUserIdOpen(false);
    };
    window.addEventListener('pointerdown', onPointerDown);
    return () => window.removeEventListener('pointerdown', onPointerDown);
  }, []);

  const navigate = (destination) => { setTab(destination); setCommandOpen(false); setNotice(null); window.scrollTo({ top: 0, behavior: 'smooth' }); };

  function toggleUserIdPicker() {
    const opening = !userIdOpen;
    setUserIdOpen(opening);
    if (opening) loadUserIds();
  }

  function chooseUserId(id) {
    setSelectedUserId(id);
    setUserIdOpen(false);
    setNotice({ type: 'success', text: `Using database user ${id} for this session.` });
  }

  const categories = useMemo(() => ['All events', ...new Set(events.map(category).filter(Boolean))], [events]);
  const registeredIds = useMemo(() => new Set(registrations.map((item) => String(item?.event_id ?? eventId(item?.event) ?? item?.event?.id ?? ''))), [registrations]);
  const filtered = useMemo(() => events.filter((event) => {
    const matchesCategory = filter === 'All events' || category(event) === filter;
    const matchesSearch = `${title(event)} ${description(event)} ${category(event)} ${event?.venue ?? ''}`.toLowerCase().includes(search.toLowerCase());
    const isRegistered = registeredIds.has(String(eventId(event)));
    return matchesCategory && matchesSearch && (tab !== 'registered' || isRegistered);
  }), [events, filter, search, tab, registeredIds]);

  async function openEvent(event) {
    setSelected(event); setBusy(true);
    try {
      const result = await request(`/api/events/${encodeURIComponent(eventId(event))}`);
      setSelected(result?.event ?? result?.data ?? result);
    } catch { /* Keep the list record visible when a detail endpoint is unavailable. */ }
    finally { setBusy(false); }
  }

  async function register(event) {
    const id = eventId(event);
    if (!id) return;
    if (!selectedUserId) {
      setNotice({ type: 'info', text: 'Choose your user ID from the database picker first.' });
      return;
    }
    setBusy(true); setNotice(null);
    try {
      const result = await request('/api/registrations', { method: 'POST', body: JSON.stringify({ event_id: id, user_id: selectedUserId }) });
      setNotice({ type: 'success', text: result?.message || 'Registration confirmed. See you there.' });
      const latest = await request(`/api/me/registrations?user_id=${encodeURIComponent(selectedUserId)}`).catch(() => null);
      if (latest) setRegistrations(rows(latest));
      setSelected(null);
    } catch (error) {
      setNotice({ type: error.status === 409 ? 'info' : 'error', text: error.status === 409 ? 'You are already registered for this event.' : error.message });
    } finally { setBusy(false); }
  }

  async function showAttendees(event) {
    setBusy(true); setAttendeeEvent(event); setAttendees([]); setNotice(null);
    try { setAttendees(rows(await request(`/api/events/${encodeURIComponent(eventId(event))}/registrations${selectedUserId ? `?user_id=${encodeURIComponent(selectedUserId)}` : ''}`))); }
    catch (error) { setNotice({ type: 'error', text: error.message }); }
    finally { setBusy(false); }
  }

  const featured = events[0];
  const totalRegistered = events.reduce((sum, event) => sum + attendeeCount(event), 0);
  return <div className="app-shell">
    <header className="topbar">
      <a className="brand" href="#top" onClick={() => navigate('discover')} aria-label="QuadPulse home"><span className="brand-mark"><Activity size={18}/></span><span>QUAD<span className="brand-accent">PULSE</span><small>CAMPUS EVENT NETWORK</small></span></a>
      <nav className="main-nav" aria-label="Main navigation">
        <span className="nav-group-label">CAMPUS</span>
        <button aria-current={tab === 'discover' ? 'page' : undefined} className={tab === 'discover' ? 'active' : ''} onClick={() => navigate('discover')}><Compass size={15}/><span>Discover</span></button>
        <button aria-current={tab === 'registered' ? 'page' : undefined} className={tab === 'registered' ? 'active' : ''} onClick={() => navigate('registered')}><BookmarkCheck size={15}/><span>My registrations</span><span className="nav-count">{registrations.length}</span></button>
        <span className="nav-divider" />
        <span className="nav-group-label">MANAGE</span>
        <button aria-current={tab === 'organizer' ? 'page' : undefined} className={tab === 'organizer' ? 'active' : ''} onClick={() => navigate('organizer')}><LayoutDashboard size={15}/><span>Organizer</span></button>
        <button aria-current={tab === 'reports' ? 'page' : undefined} className={tab === 'reports' ? 'active' : ''} onClick={() => navigate('reports')}><BarChart3 size={15}/><span>Insights</span></button>
        <span className="nav-divider legacy-divider" />
        <div className="legacy-nav-wrap" ref={legacyMenuRef}>
          <button aria-expanded={legacyOpen} aria-haspopup="menu" className={`legacy-trigger ${legacyOpen ? 'open' : ''}`} onClick={() => setLegacyOpen((open) => !open)}><span className="legacy-mark">L</span><span>Legacy system</span><ArrowDown size={12}/></button>
          {legacyOpen && <div className="legacy-menu" role="menu"><div className="legacy-menu-head"><span className="mono">LEGACY ACCESS</span><span className="legacy-readonly">READ ONLY</span><small>Shortcuts into the current campus workspace.</small></div>{[
            { id: 'discover', label: 'Legacy event board', hint: 'Event directory', Icon: Compass },
            { id: 'registered', label: 'Legacy registrations', hint: 'Registration ledger', Icon: BookmarkCheck },
            { id: 'organizer', label: 'Legacy organizer desk', hint: 'Attendee rosters', Icon: LayoutDashboard },
            { id: 'reports', label: 'Legacy reports', hint: 'Network insights', Icon: BarChart3 },
          ].map(({id,label,hint,Icon}) => <button key={id} role="menuitem" className="legacy-menu-item" onClick={() => navigate(id)}><span className="legacy-menu-icon"><Icon size={15}/></span><span><strong>{label}</strong><small>{hint}</small></span><ChevronRight size={14}/></button>)}<div className="legacy-menu-foot">Mapped to the active QuadPulse sections</div></div>}
        </div>
      </nav>
      <div className="top-actions"><div className="user-id-control" ref={userMenuRef}><button className={`user-id-trigger ${userIdOpen ? 'open' : ''}`} aria-expanded={userIdOpen} aria-haspopup="listbox" onClick={toggleUserIdPicker}><Fingerprint size={16}/><span className="user-id-caption">USER ID</span><strong>{selectedUserId || 'Select yours'}</strong><ChevronDown size={13}/></button>{userIdOpen && <div className="user-id-menu"><div className="user-id-menu-head"><div><span className="mono">DATABASE IDENTITIES</span><small>Choose your ID. This list refreshes whenever it opens.</small></div><button className="icon-button" title="Refresh IDs" onClick={loadUserIds}><RefreshCw size={14}/></button></div>{!supabaseConfigured ? <div className="user-id-state"><CircleAlert size={17}/><span>Set VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY in <code>frontend/.env.local</code> to connect.</span></div> : userIdsLoading ? <div className="user-id-state"><LoaderCircle size={16} className="spin"/> Loading IDs from Supabase…</div> : userIdsError ? <div className="user-id-state error-text"><CircleAlert size={16}/><span>{userIdsError}</span><button onClick={loadUserIds}>Retry</button></div> : <div className="user-id-list" role="listbox" aria-label="Available database user IDs">{userIds.map((id) => <button key={id} role="option" aria-selected={selectedUserId === id} className={`user-id-option ${selectedUserId === id ? 'selected' : ''}`} onClick={() => chooseUserId(id)}><span className="user-id-dot"/><code>{id}</code>{selectedUserId === id && <Check size={15}/>}</button>)}</div>}<div className="user-id-menu-foot"><span>{userIds.length} IDs loaded</span><span>Source: public.users</span></div></div>}</div><span className="network-label"><i/> CAMPUS NETWORK</span><button className={`icon-button ${loading ? 'refreshing' : ''}`} title="Refresh data" onClick={load}><RefreshCw size={15}/></button></div>
    </header>

    <main id="top" className="page-wrap">
      <div className="eyebrow"><span className="eyebrow-line"/> CAMPUS EVENTS / {tab.toUpperCase()} <span className="mono muted">· LIVE DATA</span></div>
      {notice && <div role="status" className={`notice ${notice.type}`}><span>{notice.text}</span><button onClick={() => setNotice(null)} aria-label="Dismiss"><X size={16}/></button></div>}
      {problem && <div className="notice error"><CircleAlert size={16}/><span>Could not load events: {problem}</span><button onClick={load}>Retry</button></div>}
      {!selectedUserId && <div className="notice info"><Fingerprint size={16}/><span>Select your user ID from the Supabase list in the top navigation to load your registrations and register for events.</span></div>}

      {(tab === 'discover' || tab === 'registered') && <>
        <section className="page-heading"><div><p className="kicker">YOUR CAMPUS, IN MOTION</p><h1>{tab === 'registered' ? 'Your event queue.' : <>Find your <em>next thing.</em></>}</h1><p className="lede">Discover what’s happening around campus and save your spot.</p></div><div className="heading-stat"><span className="mono muted">EVENTS IN NETWORK</span><strong>{String(events.length).padStart(2, '0')}</strong><span className="stat-live"><i/> synced from campus registry</span></div></section>
        {featured && tab === 'discover' && <section className="featured panel"><div className="feature-art"><div className="art-grid"/><div className="art-orbit orbit-one"/><div className="art-orbit orbit-two"/><span className="art-label mono">FEATURED / 001</span><span className="art-glyph">Q<span>.</span></span><div className="art-coordinates mono">CAMPUS<br/>40° 43′ N</div></div><div className="feature-content"><div className="feature-meta"><span className="tag cyan">FEATURED EVENT</span><span className="mono muted">{String(eventId(featured) ?? '').slice(0, 12)}</span></div><div><h2>{title(featured)}</h2><p>{description(featured)}</p></div><div className="feature-info"><span><CalendarDays size={15}/>{formatDate(dateValue(featured))}</span><span><MapPin size={15}/>{featured?.venue ?? featured?.location ?? 'Campus venue'}</span></div><div className="feature-bottom"><span className="capacity"><span className="mono muted">CAPACITY</span><strong>{capacity(featured) ? `${attendeeCount(featured)} / ${capacity(featured)}` : `${attendeeCount(featured)} attending`}</strong></span><button className="primary-button" onClick={() => openEvent(featured)}>View event <ArrowUpRight size={16}/></button></div></div></section>}
        <div className="section-head"><div><p className="kicker">THE CAMPUS BOARD</p><h2>{tab === 'registered' ? 'Your registrations' : 'Upcoming events'} <span className="result-count">{filtered.length}</span></h2></div><button className="subtle-button" onClick={load}><RefreshCw size={14}/> Refresh data</button></div>
        <section className="controls"><div className="filter-list"><Filter size={15}/>{categories.map((item) => <button key={item} className={`filter-chip ${filter === item ? 'selected' : ''}`} onClick={() => setFilter(item)}>{item}</button>)}</div><label className="search-box"><Search size={16}/><input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search the event feed…"/><kbd>⌘ K</kbd></label></section>
        {loading ? <div className="loading"><LoaderCircle className="spin"/> Fetching event feed…</div> : filtered.length ? <section className="event-grid">{filtered.map((event, index) => <article className="event-card panel" key={eventId(event) ?? index}><button className={`card-art art-${index % 4}`} onClick={() => openEvent(event)} aria-label={`View ${title(event)}`}><span className="art-index mono">EVENT / {String(index + 1).padStart(2, '0')}</span><span className="card-symbol">{['✳', '◒', '⌘', '◈'][index % 4]}</span><span className="tag on-art">{category(event)}</span></button><div className="card-body"><div className="card-date mono"><Clock3 size={13}/>{formatDate(dateValue(event))}</div><button className="card-title" onClick={() => openEvent(event)}>{title(event)}</button><p>{description(event)}</p><div className="card-foot"><span><Users size={14}/>{capacity(event) ? `${attendeeCount(event)} / ${capacity(event)}` : `${attendeeCount(event)} registered`}</span><button className="text-link" onClick={() => openEvent(event)}>Details <ChevronRight size={15}/></button></div></div></article>)}</section> : <div className="empty panel"><Ticket size={26}/><h3>{tab === 'registered' ? 'No registrations yet' : 'No matching events'}</h3><p>{tab === 'registered' ? 'Browse the campus board and register for something you like.' : 'Try a different search or category.'}</p></div>}
      </>}

      {tab === 'organizer' && <><section className="page-heading"><div><p className="kicker">ORGANIZER CONSOLE</p><h1>Know your <em>room.</em></h1><p className="lede">Open an event roster from the campus registry.</p></div><div className="heading-stat"><span className="mono muted">SELECTED USER ID</span><strong>{selectedUserId ? 'ACTIVE' : 'NONE'}</strong><span className="stat-live"><Users size={13}/> roster access</span></div></section><div className="organizer-note panel"><Command size={18}/><span>Events are filtered by the selected user ID. The API may limit roster access to event organizers.</span></div><div className="section-head"><div><p className="kicker">ROSTER ACCESS</p><h2>Campus events <span className="result-count">{manageableEvents.length}</span></h2></div></div>{loading ? <div className="loading"><LoaderCircle className="spin"/> Loading events…</div> : manageableEvents.length ? <section className="table panel"><div className="table-row table-header"><span>EVENT</span><span>DATE</span><span>ATTENDEES</span><span>ROSTER</span></div>{manageableEvents.map((event, index) => <div className="table-row" key={eventId(event) ?? index}><div><strong>{title(event)}</strong><small>{category(event)} · {String(eventId(event) ?? '').slice(0, 12)}</small></div><span className="mono">{formatDate(dateValue(event))}</span><span className="mono">{attendeeCount(event)}{capacity(event) ? ` / ${capacity(event)}` : ''}</span><button className="outline-button" onClick={() => showAttendees(event)}>View roster <ArrowUpRight size={14}/></button></div>)}</section> : <div className="empty panel"><Users size={26}/><h3>No events for this ID</h3><p>Choose another database user ID to see its events.</p></div>}</>}

      {tab === 'reports' && <><section className="page-heading"><div><p className="kicker">NETWORK TELEMETRY</p><h1>Campus, <em>at a glance.</em></h1><p className="lede">A live summary calculated from the events feed.</p></div><div className="heading-stat"><span className="mono muted">REGISTRY STATUS</span><strong className="connected">LIVE</strong><span className="stat-live"><i/> public event feed</span></div></section><section className="metrics"><div className="metric panel"><span className="mono muted">TOTAL_EVENTS</span><strong>{events.length}</strong><small>in current event feed</small></div><div className="metric panel"><span className="mono muted">TOTAL_REGISTRATIONS</span><strong>{totalRegistered}</strong><small>reported on event records</small></div><div className="metric panel"><span className="mono muted">ACTIVE_CATEGORIES</span><strong>{new Set(events.map(category)).size}</strong><small>represented in the feed</small></div><div className="metric panel"><span className="mono muted">YOUR_REGISTRATIONS</span><strong>{registrations.length}</strong><small>current user endpoint</small></div></section><div className="report-note"><CircleAlert size={16}/><span>These are feed-level counts. The documented API has no dedicated admin analytics endpoint.</span></div><div className="section-head"><div><p className="kicker">PERFORMANCE LOG</p><h2>Events by attendance</h2></div></div><section className="table panel"><div className="table-row table-header"><span>EVENT</span><span>CATEGORY</span><span>REGISTERED</span><span>UTILIZATION</span></div>{events.slice().sort((a,b) => attendeeCount(b)-attendeeCount(a)).map((event,index) => <div className="table-row" key={eventId(event) ?? index}><div><strong>{title(event)}</strong><small>{String(eventId(event) ?? '').slice(0, 12)}</small></div><span>{category(event)}</span><span className="mono">{attendeeCount(event)}</span><span>{capacity(event) ? `${Math.min(100, Math.round(attendeeCount(event) / capacity(event) * 100))}%` : '—'}</span></div>)}</section></>}
    </main>

    <footer className="footer"><span>QUADPULSE <span className="muted">/ CAMPUS EVENT NETWORK</span></span><span className="mono muted">DATA SOURCE <a href={API} target="_blank" rel="noreferrer">RENDER API <ExternalLink size={11}/></a></span><span className="mono muted">USER ID SELECTOR · NO SIGN-IN</span></footer>

    {selected && <div className="modal-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) setSelected(null); }}><section className="modal panel" role="dialog" aria-modal="true" aria-labelledby="modal-title"><button className="modal-close icon-button" onClick={() => setSelected(null)} aria-label="Close"><X size={18}/></button><span className="kicker">EVENT / {String(eventId(selected) ?? '').slice(0, 16)}</span><span className="tag cyan modal-tag">{category(selected)}</span><h2 id="modal-title">{title(selected)}</h2><p className="modal-description">{description(selected)}</p><div className="modal-facts"><span><CalendarDays size={16}/>{formatDate(dateValue(selected))}</span><span><MapPin size={16}/>{selected?.venue ?? selected?.location ?? 'Campus venue'}</span><span><Users size={16}/>{capacity(selected) ? `${attendeeCount(selected)} of ${capacity(selected)} spots taken` : `${attendeeCount(selected)} registered`}</span></div>{notice && <div role="status" className={`notice ${notice.type}`}>{notice.text}</div>}<button disabled={busy || !selectedUserId || registeredIds.has(String(eventId(selected)))} className="primary-button register-button" onClick={() => register(selected)}>{busy ? <LoaderCircle className="spin" size={16}/> : registeredIds.has(String(eventId(selected))) ? <Check size={16}/> : <Ticket size={16}/>} {!selectedUserId ? 'Select user ID first' : registeredIds.has(String(eventId(selected))) ? 'Already registered' : 'Register for event'} <ArrowUpRight size={15}/></button><button className="roster-link" onClick={() => { setSelected(null); navigate('organizer'); showAttendees(selected); }}>View attendee list <ChevronRight size={14}/></button></section></div>}
    {attendeeEvent && <div className="modal-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) setAttendeeEvent(null); }}><section className="modal panel roster-modal" role="dialog" aria-modal="true"><button className="modal-close icon-button" onClick={() => setAttendeeEvent(null)} aria-label="Close"><X size={18}/></button><span className="kicker">GET /API/EVENTS/{String(eventId(attendeeEvent) ?? '').slice(0, 10)}/REGISTRATIONS</span><h2>Attendee roster</h2><p className="modal-description">{title(attendeeEvent)}</p>{busy ? <div className="loading"><LoaderCircle className="spin"/> Loading roster…</div> : attendees.length ? <div className="attendee-list">{attendees.map((person, i) => <div key={person?.id ?? i}><span className="avatar small">{String(person?.name ?? person?.email ?? `A${i+1}`).slice(0,2).toUpperCase()}</span><div><strong>{person?.name ?? person?.student_name ?? person?.email ?? `Attendee ${i+1}`}</strong><small>{person?.email ?? person?.student_email ?? person?.created_at ?? ''}</small></div></div>)}</div> : <div className="empty compact"><Users size={24}/><h3>No roster records</h3><p>The endpoint returned no attendees or access was unavailable.</p></div>}</section></div>}
    {commandOpen && <div className="command-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) setCommandOpen(false); }}><section className="command-panel panel" role="dialog" aria-modal="true" aria-label="Quick navigation"><div className="command-search"><Search size={17}/><span>Jump to a destination or action…</span><kbd>ESC</kbd><button onClick={() => setCommandOpen(false)} aria-label="Close navigation"><X size={17}/></button></div><div className="command-caption">NAVIGATION</div>{[
      { id: 'discover', label: 'Discover events', detail: 'Browse the campus feed', Icon: Compass },
      { id: 'registered', label: 'My registrations', detail: `${registrations.length} saved event${registrations.length === 1 ? '' : 's'}`, Icon: BookmarkCheck },
      { id: 'organizer', label: 'Organizer console', detail: 'Open attendee rosters', Icon: LayoutDashboard },
      { id: 'reports', label: 'Network insights', detail: 'View campus activity', Icon: BarChart3 },
    ].map(({id,label,detail,Icon}, index) => <button key={id} className={`command-item ${tab === id ? 'current' : ''}`} onClick={() => navigate(id)}><span className="command-icon"><Icon size={16}/></span><span className="command-copy"><strong>{label}</strong><small>{detail}</small></span>{tab === id ? <span className="current-label">CURRENT</span> : <kbd>{index + 1}</kbd>}</button>)}<button className="command-item command-refresh" onClick={() => { setCommandOpen(false); load(); }}><span className="command-icon"><RefreshCw size={16}/></span><span className="command-copy"><strong>Refresh campus data</strong><small>Sync latest events and registrations</small></span><span className="command-hint">↵</span></button><div className="command-footer"><span><Command size={11}/> K to open</span><span>Navigate with one click</span></div></section></div>}
  </div>;
}

createRoot(document.getElementById('root')).render(<React.StrictMode><App /></React.StrictMode>);
