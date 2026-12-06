const state = {
  token: localStorage.getItem('meetly_token') || '',
  user: null,
  users: [],
  meetings: [],
  meetingRequests: [],
  notifications: [],
  analytics: null,
  auditLogs: [],
  auditPage: 1,
  auditPageSize: 10,
  selectedEmployeeId: '',
  employeeProfileTab: 'attended',
  profileBackPage: 'employees',
  meetingsView: 'calendar',
  calendarMonth: '',
  calendarSelectedDate: '',
  pickerMonth: '',
  pickerDate: '',
  pickerMode: 'days',
  statusChart: null,
  page: 'dashboard',
  dbStatus: 'offline'
};

const pageTitles = {
  dashboard: ['Workspace overview', 'Good morning'],
  meetings: ['UTC aligned schedule', 'Meetings and attendance'],
  employees: ['People and outcomes', 'Employee directory'],
  'employee-profile': ['Employee intelligence', 'Employee profile'],
  audit: ['Traceability', 'Activity audit log']
};

const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

function initials(name) {
  return String(name || 'U').split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]).join('').toUpperCase() || 'U';
}

function currentTimezone() {
  return state.user?.timezone || Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
}

function formatDateTime(iso, timezone = currentTimezone(), options = {}) {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return new Intl.DateTimeFormat(undefined, {
    timeZone: timezone,
    dateStyle: options.dateStyle || 'medium',
    timeStyle: options.timeStyle || 'short'
  }).format(date);
}

function formatUtc(iso) {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return new Intl.DateTimeFormat(undefined, {
    timeZone: 'UTC', dateStyle: 'medium', timeStyle: 'short'
  }).format(date) + ' UTC';
}

function formatRelative(iso) {
  if (!iso) return '—';
  const diff = Date.now() - new Date(iso).getTime();
  const minutes = Math.round(Math.abs(diff) / 60000);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes}m ${diff >= 0 ? 'ago' : 'from now'}`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours}h ${diff >= 0 ? 'ago' : 'from now'}`;
  return formatDateTime(iso, currentTimezone(), { dateStyle: 'medium', timeStyle: 'short' });
}

function getApiUrl(path) {
  if (path.startsWith('http://') || path.startsWith('https://')) return path;
  if (window.location.protocol === 'file:' || ((window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1') && window.location.port !== '3000' && window.location.port !== '')) {
    return `http://localhost:3000${path}`;
  }
  return path;
}

async function api(path, options = {}) {
  const headers = { ...(options.body ? { 'Content-Type': 'application/json' } : {}), ...(options.headers || {}) };
  if (state.token) headers.Authorization = `Bearer ${state.token}`;
  const targetUrl = getApiUrl(path);
  let response;
  try {
    response = await fetch(targetUrl, { ...options, headers });
  } catch (err) {
    throw new Error('Cannot connect to backend server. Please ensure Node server is running (npm start / node server.js).');
  }
  const contentType = response.headers.get('content-type') || '';
  const data = contentType.includes('application/json') ? await response.json() : await response.text();
  if (!response.ok) {
    const error = new Error(data?.message || `Request failed with status ${response.status}.`);
    error.status = response.status;
    error.data = data;
    throw error;
  }
  return data;
}

function showToast(message, type = 'info') {
  const container = $('#toast-container');
  const toast = document.createElement('div');
  toast.className = `toast ${type === 'success' ? 'success' : type === 'error' ? 'error' : ''}`;
  toast.innerHTML = `<span class="mt-0.5 text-base">${type === 'success' ? '✓' : type === 'error' ? '!' : 'i'}</span><span class="flex-1">${escapeHtml(message)}</span>`;
  container.appendChild(toast);
  setTimeout(() => toast.remove(), 4200);
}

function setFormMessage(selector, message, success = false) {
  const element = $(selector);
  if (!element) return;
  element.textContent = message || '';
  element.classList.toggle('success', Boolean(success));
}

function availableTimezones() {
  const common = ['UTC', 'Asia/Kolkata', 'Asia/Singapore', 'Asia/Tokyo', 'Europe/London', 'Europe/Berlin', 'America/New_York', 'America/Los_Angeles', 'Australia/Sydney'];
  let all = [];
  try { all = Intl.supportedValuesOf('timeZone'); } catch (_) { all = []; }
  return [...new Set([...common, ...all])].sort((a, b) => a === 'UTC' ? -1 : b === 'UTC' ? 1 : a.localeCompare(b));
}

function populateTimezoneSelects(preferred = null) {
  const timezone = preferred || Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  const options = availableTimezones().map((zone) => `<option value="${escapeHtml(zone)}">${escapeHtml(zone)}</option>`).join('');
  $$('.timezone-select').forEach((select) => {
    const previous = select.value;
    select.innerHTML = options;
    select.value = [previous, timezone, 'UTC'].find((value) => value && [...select.options].some((option) => option.value === value)) || 'UTC';
  });
}

function setTheme(dark) {
  document.documentElement.classList.toggle('dark', dark);
  localStorage.setItem('meetly_theme', dark ? 'dark' : 'light');
  const symbol = dark ? '☀' : '◐';
  ['#theme-toggle', '#auth-theme-toggle'].forEach((id) => { const button = $(id); if (button) button.textContent = symbol; });
  if (state.analytics) renderStatusChart(state.analytics.statusCounts);
}

async function refreshDatabaseStatus() {
  const badge = $('#mongodb-status');
  if (!badge) return;

  try {
    const result = await api('/api/health');
    const connected = result?.database === 'mongodb-atlas';
    badge.classList.toggle('connected', connected);
    badge.classList.toggle('offline', !connected);
    badge.querySelector('.db-status-label').textContent = connected ? 'MongoDB connected' : 'MongoDB offline';
    state.dbStatus = connected ? 'connected' : 'offline';
  } catch (_) {
    badge.classList.remove('connected');
    badge.classList.add('offline');
    badge.querySelector('.db-status-label').textContent = 'MongoDB offline';
    state.dbStatus = 'offline';
  }
}

function initTheme() {
  const saved = localStorage.getItem('meetly_theme');
  setTheme(saved ? saved === 'dark' : window.matchMedia?.('(prefers-color-scheme: dark)').matches);
}

function showAuth() {
  $('#auth-screen').classList.remove('hidden');
  $('#app-screen').classList.add('hidden');
}

function showApp() {
  $('#auth-screen').classList.add('hidden');
  $('#app-screen').classList.remove('hidden');
}

function renderUserProfile() {
  const user = state.user || {};
  const name = user.name || 'User';
  const roleLabel = user.role === 'admin'
    ? 'Administrator'
    : user.role
      ? user.role.charAt(0).toUpperCase() + user.role.slice(1)
      : 'Employee';
  const department = user.department || 'General';
  const email = user.email || '—';

  if ($('#profile-avatar')) $('#profile-avatar').textContent = initials(name);
  if ($('#profile-name')) $('#profile-name').textContent = name;
  if ($('#profile-role')) $('#profile-role').textContent = roleLabel;
  if ($('#profile-department')) $('#profile-department').textContent = department;
  if ($('#profile-email')) $('#profile-email').textContent = email;
}

function applyRoleVisibility() {
  const isAdmin = state.user?.role === 'admin';
  $$('.admin-only').forEach((element) => { element.style.display = isAdmin ? '' : 'none'; });
  $$('.employee-only').forEach((element) => { element.style.display = isAdmin ? 'none' : ''; });
  $$('.admin-only-page').forEach((element) => { if (!isAdmin) element.classList.add('hidden'); });
  $('#current-user-name').textContent = state.user?.name || 'User';
  $('#current-user-role').textContent = state.user?.role || 'employee';
  $('#user-avatar').textContent = initials(state.user?.name);
  renderUserProfile();
  populateTimezoneSelects(state.user?.timezone);
  if (!isAdmin && ['employees', 'audit'].includes(state.page)) showPage('dashboard');
}

async function loginUser(email, password) {
  const result = await api('/api/auth/login', { method: 'POST', body: JSON.stringify({ email, password }) });
  state.token = result.token;
  state.user = result.user;
  localStorage.setItem('meetly_token', state.token);
  showApp();
  applyRoleVisibility();
  await loadWorkspace();
  if (state.user.role === 'admin') await refreshAudit();
  showPage('dashboard');
}

async function registerUser(form) {
  const data = Object.fromEntries(new FormData(form).entries());
  const result = await api('/api/auth/register', { method: 'POST', body: JSON.stringify(data) });
  state.token = result.token;
  state.user = result.user;
  localStorage.setItem('meetly_token', state.token);
  showApp();
  applyRoleVisibility();
  await loadWorkspace();
  showPage('dashboard');
  showToast('Account created. Welcome to Meetly.', 'success');
}

async function tryRestoreSession() {
  if (!state.token) return showAuth();
  try {
    const result = await api('/api/auth/me');
    state.user = result.user;
    showApp();
    applyRoleVisibility();
    await loadWorkspace();
    showPage('dashboard');
  } catch (_) {
    state.token = '';
    localStorage.removeItem('meetly_token');
    showAuth();
  }
}

function deduplicateNotifications(list) {
  const seen = new Set();
  return (list || []).filter((n) => {
    const key = n.refId ? `${n.type}:${n.refId}` : `${n.type}:${n.title}:${n.message}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

async function loadNotifications() {
  if (!state.token) return;
  try {
    const result = await api('/api/notifications');
    state.notifications = deduplicateNotifications(result.notifications);
    renderNotifications();
  } catch (error) {
    console.error('Failed to load notifications:', error);
  }
}

function renderNotifications() {
  const badge = $('#notification-badge');
  const unreadLabel = $('#notification-unread-count');
  const container = $('#notification-list');
  if (!badge || !container) return;

  const unread = state.notifications.filter((n) => !n.read);
  if (unread.length > 0) {
    badge.textContent = unread.length > 99 ? '99+' : unread.length;
    badge.classList.remove('hidden');
  } else {
    badge.classList.add('hidden');
  }
  if (unreadLabel) unreadLabel.textContent = `${unread.length} unread`;

  if (!state.notifications.length) {
    container.innerHTML = '<div class="empty-state py-6 text-xs text-slate-600 dark:text-slate-400">No notifications yet.</div>';
    return;
  }

  const icons = {
    new_meeting: '📅',
    meeting_request: '✉️',
    request_response: '📋',
    absence_reason: '❌'
  };

  container.innerHTML = state.notifications.map((n) => `
    <div class="notif-item ${!n.read ? 'unread' : ''}" data-notif-id="${escapeHtml(n.id)}" data-link-page="${escapeHtml(n.linkPage || 'meetings')}" data-type="${escapeHtml(n.type)}" data-ref-id="${escapeHtml(n.refId || '')}">
      <div class="notif-icon ${escapeHtml(n.type)}">${icons[n.type] || '🔔'}</div>
      <div class="min-w-0 flex-1">
        <div class="flex items-center justify-between gap-1">
          <p class="text-xs font-bold text-slate-800 dark:text-slate-100">${escapeHtml(n.title)}</p>
          <span class="text-[9px] font-semibold text-slate-600 dark:text-slate-400">${escapeHtml(formatRelative(n.createdAt))}</span>
        </div>
        <p class="mt-0.5 text-[11px] leading-relaxed text-slate-700 dark:text-slate-400">${escapeHtml(n.message)}</p>
      </div>
    </div>
  `).join('');
}

function handleNotificationClick(notif) {
  if (!notif) return;
  markNotificationRead(notif.id);
  showPage(notif.linkPage || 'meetings');
  $('#notification-popover')?.classList.add('hidden');

  const refId = notif.refId || '';
  const type = notif.type || '';

  setTimeout(() => {
    let targetCard = null;

    if (type === 'meeting_request') {
      if (refId) {
        targetCard = $(`[data-approve-request="${refId}"]`)?.closest('.meeting-card') || $(`[data-request-room="${refId}"]`)?.closest('.meeting-card');
      }
      if (!targetCard) {
        targetCard = $('#pending-requests-list');
      }
    } else if (type === 'request_response') {
      targetCard = $('#my-requests-list');
    } else if (type === 'absence_reason' || type === 'new_meeting') {
      const mId = refId.split(':')[0];
      const matchedMeeting = mId ? state.meetings.find((item) => item.id === mId) : null;
      if (matchedMeeting) {
        const key = dateKeyInTimezone(matchedMeeting.startAt);
        state.calendarMonth = key.slice(0, 7);
        state.calendarSelectedDate = key;
        renderMeetings();
      }
      if (mId) {
        targetCard = $(`[data-meeting-id="${mId}"]`)?.closest('.meeting-card');
      }
      if (!targetCard) {
        targetCard = $('#meetings-list');
      }
    }

    if (targetCard) {
      targetCard.scrollIntoView({ behavior: 'smooth', block: 'center' });
      targetCard.classList.add('ring-4', 'ring-indigo-500', 'dark:ring-indigo-400', 'transition-all', 'duration-500');
      setTimeout(() => {
        targetCard.classList.remove('ring-4', 'ring-indigo-500', 'dark:ring-indigo-400');
      }, 3000);
    }
  }, 120);
}

async function markNotificationRead(id) {
  try {
    await api(`/api/notifications/${id}/read`, { method: 'PATCH' });
    const item = state.notifications.find((n) => n.id === id);
    if (item) item.read = true;
    renderNotifications();
  } catch (error) {
    console.error(error);
  }
}

async function markAllNotificationsRead() {
  try {
    await api('/api/notifications/read-all', { method: 'PATCH' });
    state.notifications.forEach((n) => { n.read = true; });
    renderNotifications();
    showToast('All notifications marked as read.', 'info');
  } catch (error) {
    console.error(error);
  }
}

async function loadWorkspace() {
  try {
    const [meetingsResult, analyticsResult, usersResult, requestResult, notifResult] = await Promise.all([
      api('/api/meetings'),
      api('/api/analytics'),
      api('/api/users'),
      api('/api/meeting-requests'),
      api('/api/notifications').catch(() => ({ notifications: [] }))
    ]);
    state.meetings = meetingsResult.meetings || [];
    state.analytics = analyticsResult;
    state.users = usersResult.users || [];
    state.meetingRequests = requestResult.meetingRequests || [];
    state.notifications = deduplicateNotifications(notifResult.notifications);
    const scheduledCount = state.meetings.filter((meeting) => meeting.status === 'scheduled').length;
    const pendingCount = state.user?.role === 'admin' ? state.meetingRequests.filter((r) => r.status === 'pending').length : 0;
    $('#nav-meeting-count').textContent = pendingCount > 0 ? `${scheduledCount} (${pendingCount} req)` : (scheduledCount || '');
    renderAll();
  } catch (error) {
    showToast(error.message, 'error');
  }
}

function renderAll() {
  renderDashboard();
  renderMeetings();
  renderEmployees();
  if (state.page === 'employee-profile' && state.selectedEmployeeId) renderEmployeeProfile();
  renderAudit();
  renderMeetingRequests();
  renderNotifications();
  if (state.user?.role === 'admin') {
    participantOptions();
    populateHostSelect();
  }
  requestParticipantOptions();
  updateClock();
}

function showPage(page) {
  if (state.user?.role !== 'admin' && ['employees', 'audit'].includes(page)) page = 'dashboard';
  state.page = page;
  $$('.page-section').forEach((section) => section.classList.toggle('hidden', section.id !== `page-${page}`));
  const activeNav = page === 'employee-profile'
    ? (state.user?.role === 'admin' ? state.profileBackPage : 'dashboard')
    : page;
  $$('.nav-item').forEach((button) => button.classList.toggle('active', button.dataset.page === activeNav));
  const title = pageTitles[page] || pageTitles.dashboard;
  $('#page-kicker').textContent = title[0];
  $('#page-title').textContent = page === 'dashboard' ? `${greeting()}, ${state.user?.name?.split(' ')[0] || 'there'}` : title[1];
  $('#sidebar').classList.remove('open');
}

function greeting() {
  const hour = new Date().getHours();
  if (hour < 12) return 'Good morning';
  if (hour < 18) return 'Good afternoon';
  return 'Good evening';
}

function updateClock() {
  const target = $('#dashboard-clock span:last-child');
  if (!target) return;
  target.textContent = new Intl.DateTimeFormat(undefined, { timeZone: currentTimezone(), dateStyle: 'medium', timeStyle: 'medium' }).format(new Date());
}

function renderDashboard() {
  if (!state.analytics) return;
  const meetings = state.meetings;
  const isAdmin = state.user?.role === 'admin';
  const myId = state.user?.id;
  const visible = meetings;
  const ownParticipants = meetings.flatMap((meeting) => meeting.participants.filter((participant) => participant.user?.id === myId));
  const attending = isAdmin
    ? meetings.reduce((sum, meeting) => sum + meeting.participants.filter((participant) => participant.status === 'attending').length, 0)
    : ownParticipants.filter((participant) => participant.status === 'attending').length;
  const scheduled = meetings.filter((meeting) => meeting.status === 'scheduled').length;
  const ratings = isAdmin ? state.users.filter((user) => user.role === 'employee') : [state.user];
  const averageRating = ratings.length ? ratings.reduce((sum, user) => sum + Number(user.performanceRating || 0), 0) / ratings.length : 0;
  $('#metric-total').textContent = visible.length;
  $('#metric-total-sub').textContent = isAdmin ? 'Across the workspace' : 'Assigned to you';
  $('#metric-attending').textContent = attending;
  $('#metric-attending-sub').textContent = isAdmin ? 'Employee responses' : 'Your confirmed responses';
  $('#metric-scheduled').textContent = scheduled;
  $('#metric-scheduled-sub').textContent = `${meetings.filter((meeting) => meeting.status === 'cancelled').length} cancelled`;
  $('#metric-rating').textContent = averageRating.toFixed(1);
  $('#metric-rating-sub').textContent = isAdmin ? 'Average employee rating' : 'Your current rating';
  renderStatusChart(state.analytics.statusCounts);
  renderAttendanceBars();
  const upcoming = meetings.filter((meeting) => meeting.status === 'scheduled' && new Date(meeting.endAt) >= new Date()).sort((a, b) => new Date(a.startAt) - new Date(b.startAt)).slice(0, 5);
  $('#upcoming-list').innerHTML = upcoming.length ? `<div class="divide-y divide-slate-100 dark:divide-slate-800">${upcoming.map(upcomingRow).join('')}</div>` : '<div class="empty-state">No upcoming meetings. Your calendar is clear.</div>';
}

function requestParticipantOptions() {
  const container = $('#request-participant-list');
  if (!container || state.user?.role === 'admin') return;
  const currentId = String(state.user?.id || '');
  const colleagues = state.users.filter((user) => user.active !== false && String(user.id) !== currentId);
  if (!colleagues.length) {
    container.innerHTML = '<div class="empty-state col-span-full">No other active colleagues found. You will still be included.</div>';
    return;
  }
  container.innerHTML = colleagues.map((user) => `<label class="participant-option"><input type="checkbox" name="requestParticipantIds" value="${escapeHtml(user.id)}" /><span class="participant-avatar">${initials(user.name)}</span><span class="min-w-0"><p class="text-xs font-extrabold text-slate-700 dark:text-slate-200">${escapeHtml(user.name)}</p><p class="mt-0.5 truncate text-[10px] font-semibold text-slate-600 dark:text-slate-400">${escapeHtml(user.email)} · ${escapeHtml(user.department || user.role)}</p></span></label>`).join('');
  $$('input[name="requestParticipantIds"]', container).forEach((input) => input.addEventListener('change', () => input.closest('.participant-option').classList.toggle('selected', input.checked)));
}

function renderMeetingRequests() {
  const pendingContainer = $('#pending-requests-list');
  const myContainer = $('#my-requests-list');
  const pending = state.meetingRequests.filter((request) => request.status === 'pending');
  if (pendingContainer && state.user?.role === 'admin') {
    $('#pending-request-count').textContent = `${pending.length} pending`;
    pendingContainer.innerHTML = pending.length ? pending.map(adminRequestCard).join('') : '<div class="empty-state">No pending employee requests. The approval queue is clear.</div>';
  }
  if (myContainer && state.user?.role !== 'admin') {
    myContainer.innerHTML = state.meetingRequests.length ? state.meetingRequests.map(employeeRequestRow).join('') : '<div class="empty-state">You have not submitted a meeting request yet.</div>';
  }
}

function adminRequestCard(request) {
  const requestedLocal = formatDateTime(request.requestedStartAt, currentTimezone(), { dateStyle: 'medium', timeStyle: 'short' });
  const requestedUtc = formatUtc(request.requestedStartAt);
  const participants = (request.participants || []).map((user) => user.name).join(', ');
  return `<article class="meeting-card"><div class="flex flex-col justify-between gap-4 lg:flex-row lg:items-start"><div class="min-w-0 flex-1"><div class="flex flex-wrap items-center gap-2">${statusPill('pending')}<span class="text-[10px] font-bold text-slate-600 dark:text-slate-400">Request #${escapeHtml(request.id.slice(0, 8))}</span></div><h3 class="meeting-title mt-2">${escapeHtml(request.title)}</h3><p class="meeting-description mt-1">${escapeHtml(request.agenda || 'No agenda provided.')}</p><div class="mt-3 meeting-meta"><span>Host (Requester): ${escapeHtml(request.requester?.name || 'Employee')}</span><span>◷ ${escapeHtml(requestedLocal)}</span><span>UTC ${escapeHtml(requestedUtc.replace(' UTC', ''))}</span><span>◎ ${escapeHtml(request.timezone)}</span></div><p class="mt-3 text-xs font-semibold text-slate-700 dark:text-slate-400"><b>Participants:</b> ${escapeHtml(participants || 'Requester')}</p>${request.roomPreference ? `<p class="mt-1 text-xs font-semibold text-slate-700 dark:text-slate-400"><b>Room preference:</b> ${escapeHtml(request.roomPreference)}</p>` : ''}</div><div class="w-full lg:max-w-xs"><label class="field-label">Assign meeting room<input class="input" data-request-room="${escapeHtml(request.id)}" value="${escapeHtml(request.roomPreference || '')}" placeholder="Boardroom A / Zoom" /></label><label class="mt-2 flex items-center gap-2 text-[11px] font-bold text-slate-700 dark:text-slate-400"><input type="checkbox" data-request-allow-conflicts="${escapeHtml(request.id)}" class="accent-indigo-600" /> Allow conflict override</label><div class="mt-3 flex flex-wrap gap-2"><button class="primary-button" data-approve-request="${escapeHtml(request.id)}">Approve request</button><button class="attendance-button" data-reject-request="${escapeHtml(request.id)}">Reject</button></div></div></div></article>`;
}

function employeeRequestRow(request) {
  const requestedLocal = formatDateTime(request.requestedStartAt, currentTimezone(), { dateStyle: 'medium', timeStyle: 'short' });
  const room = request.assignedRoom ? `Room: ${request.assignedRoom}` : request.roomPreference ? `Preference: ${request.roomPreference}` : 'Room not assigned yet';
  const outcome = request.status === 'rejected' ? `Reason: ${request.rejectionReason || 'No reason provided.'}` : room;
  return `<div class="meeting-card"><div class="flex flex-col justify-between gap-3 sm:flex-row sm:items-start"><div><div class="flex flex-wrap items-center gap-2">${statusPill(request.status)}<span class="text-[10px] font-bold text-slate-600 dark:text-slate-400">Submitted ${escapeHtml(formatRelative(request.createdAt))}</span></div><h3 class="meeting-title mt-2">${escapeHtml(request.title)}</h3><p class="meeting-description mt-1">${escapeHtml(request.agenda || 'No agenda provided.')}</p><p class="mt-2 text-xs font-semibold text-slate-700 dark:text-slate-400">Host: You · Preferred: ${escapeHtml(requestedLocal)} · ${escapeHtml(request.timezone)}</p><p class="mt-1 text-xs font-semibold text-slate-700 dark:text-slate-400">${escapeHtml(outcome)}</p></div>${request.approvedMeetingId ? `<button class="tiny-button" data-page-jump="meetings">View approved meeting →</button>` : ''}</div></div>`;
}

function renderStatusChart(statusCounts) {
  const fallback = $('#status-chart-fallback');
  const canvas = $('#status-chart');
  const summaryEl = $('#status-chart-summary');
  if (!canvas) return;
  const labels = ['Scheduled', 'Completed', 'Cancelled'];
  const values = [statusCounts?.scheduled || 0, statusCounts?.completed || 0, statusCounts?.cancelled || 0];
  const totalCount = values.reduce((sum, value) => sum + value, 0);
  const isDark = document.documentElement.classList.contains('dark');

  if (summaryEl) {
    const items = [
      { label: 'Scheduled', val: values[0], dot: 'bg-indigo-500', text: 'text-indigo-700 dark:text-indigo-300' },
      { label: 'Completed', val: values[1], dot: 'bg-emerald-500', text: 'text-emerald-700 dark:text-emerald-300' },
      { label: 'Cancelled', val: values[2], dot: 'bg-rose-500', text: 'text-rose-700 dark:text-rose-300' }
    ];
    summaryEl.innerHTML = items.map((item) => {
      const pct = totalCount ? Math.round((item.val / totalCount) * 100) : 0;
      return `<div class="rounded-xl bg-slate-50 px-3 py-2 dark:bg-slate-800/60"><div class="flex items-center gap-1.5 text-[11px] font-bold text-slate-600 dark:text-slate-400"><span class="h-2 w-2 rounded-full ${item.dot}"></span><span>${item.label}</span></div><div class="mt-1 flex items-baseline justify-between gap-2"><strong class="font-['Space_Grotesk'] text-lg font-bold ${item.text}">${item.val}</strong><span class="text-[11px] font-bold text-slate-600 dark:text-slate-400">${pct}%</span></div></div>`;
    }).join('');
  }

  if (window.Chart) {
    fallback.classList.add('hidden');
    canvas.classList.remove('hidden');
    if (state.statusChart) state.statusChart.destroy();
    state.statusChart = new Chart(canvas, {
      type: 'doughnut',
      data: {
        labels,
        datasets: [{
          data: values,
          backgroundColor: ['#4f46e5', '#10b981', '#f43f5e'],
          borderColor: isDark ? '#0f172a' : '#ffffff',
          borderWidth: 3,
          hoverOffset: 7
        }]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        cutout: '72%',
        plugins: {
          legend: {
            position: window.innerWidth < 520 ? 'bottom' : 'right',
            labels: {
              color: isDark ? '#cbd5e1' : '#334155',
              usePointStyle: true,
              boxWidth: 8,
              padding: window.innerWidth < 520 ? 12 : 16,
              font: { family: 'DM Sans', size: 12, weight: '700' }
            }
          }
        }
      }
    });
  } else {
    canvas.classList.add('hidden');
    fallback.classList.remove('hidden');
    const total = Math.max(1, totalCount);
    fallback.innerHTML = labels.map((label, index) => `<div class="status-fallback-row"><span class="status-fallback-label">${label}</span><span class="status-fallback-track"><span class="status-fallback-fill" style="width:${Math.round(values[index] / total * 100)}%;background:${['#4f46e5', '#10b981', '#f43f5e'][index]}"></span></span><b class="text-xs text-slate-700 dark:text-slate-300">${values[index]}</b></div>`).join('');
  }
}

function renderAttendanceBars() {
  const container = $('#attendance-bars');
  if (!container || !state.analytics) return;
  const isAdmin = state.user?.role === 'admin';
  let data = state.analytics.attendance || [];
  if (!isAdmin) data = data.filter((item) => item.userId === state.user.id);
  if (!data.length) {
    container.innerHTML = '<div class="empty-state">Attendance metrics will appear after employees are assigned to meetings.</div>';
    return;
  }
  container.innerHTML = data.slice(0, 8).map((item) => {
    const rate = Number(item.attendanceRate || 0);
    const fillClass = rate >= 80 ? 'attendance-fill-high' : rate >= 50 ? 'attendance-fill-med' : 'attendance-fill-low';
    const ratio = `${item.attending || 0}/${item.assigned || 0}`;
    const clickable = isAdmin ? `data-open-employee-profile="${escapeHtml(item.userId)}" role="button" tabindex="0"` : '';
    return `<div ${clickable} class="rounded-xl border border-transparent px-2 py-1.5 transition ${isAdmin ? 'cursor-pointer hover:border-slate-200 hover:bg-slate-50 dark:hover:border-slate-800 dark:hover:bg-slate-800/50' : ''}"><div class="attendance-row"><span class="flex min-w-0 items-center gap-2"><span class="grid h-6 w-6 shrink-0 place-items-center rounded-lg bg-indigo-50 text-[10px] font-extrabold text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300">${initials(item.name)}</span><span class="attendance-name font-bold text-slate-800 dark:text-slate-100" title="${escapeHtml(item.name)}">${escapeHtml(item.name)}</span></span><span class="attendance-track"><span class="attendance-fill ${fillClass}" style="width:${rate}%"></span></span><span class="attendance-value font-bold">${rate}%</span></div><p class="pl-8 text-[10px] font-semibold text-slate-600 dark:text-slate-400">${ratio} meetings attended</p></div>`;
  }).join('');
}

function upcomingRow(meeting) {
  const dateObj = new Date(meeting.startAt);
  const monthShort = new Intl.DateTimeFormat(undefined, { timeZone: currentTimezone(), month: 'short' }).format(dateObj);
  const dayNum = new Intl.DateTimeFormat(undefined, { timeZone: currentTimezone(), day: '2-digit' }).format(dateObj);
  const timeStr = formatTimeOnly(meeting.startAt);
  return `<div data-upcoming-meeting="${escapeHtml(meeting.id)}" class="flex cursor-pointer flex-col justify-between gap-3 rounded-xl px-2 py-3 transition hover:bg-slate-50 dark:hover:bg-slate-800/50 sm:flex-row sm:items-center"><div class="flex min-w-0 items-center gap-3.5"><div class="flex h-11 w-11 shrink-0 flex-col items-center justify-center rounded-xl border border-indigo-100 bg-indigo-50/90 text-indigo-700 dark:border-indigo-900/60 dark:bg-indigo-950/60 dark:text-indigo-300"><span class="text-[9px] font-black uppercase leading-none">${escapeHtml(monthShort)}</span><span class="mt-0.5 font-['Space_Grotesk'] text-sm font-bold leading-none">${escapeHtml(dayNum)}</span></div><div class="min-w-0 flex-1"><p class="truncate text-sm font-extrabold text-slate-800 dark:text-slate-100">${escapeHtml(meeting.title)}</p><p class="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] font-semibold text-slate-600 dark:text-slate-400"><span>◷ ${escapeHtml(timeStr)}</span><span>· ${escapeHtml(meeting.timezone)}</span>${meeting.room ? `<span>· ▣ ${escapeHtml(meeting.room)}</span>` : ''}<span>· Host: ${escapeHtml(meeting.organizer?.name || 'Organizer')}</span></p></div></div><span class="status-pill status-scheduled self-start shrink-0 sm:self-center">${meeting.participants.length} participant${meeting.participants.length === 1 ? '' : 's'}</span></div>`;
}

function participantOptions() {
  const employees = state.users.filter((user) => user.role === 'employee' && user.active !== false);
  const container = $('#participant-list');
  if (!container) return;
  if (!employees.length) {
    container.innerHTML = '<div class="empty-state col-span-full">No active employees found.</div>';
    return;
  }
  container.innerHTML = employees.map((user) => `<label class="participant-option"><input type="checkbox" name="participantIds" value="${escapeHtml(user.id)}" /><span class="participant-avatar">${initials(user.name)}</span><span class="min-w-0"><p class="text-xs font-extrabold text-slate-700 dark:text-slate-200">${escapeHtml(user.name)}</p><p class="mt-0.5 truncate text-[10px] font-semibold text-slate-600 dark:text-slate-400">${escapeHtml(user.email)} · ${escapeHtml(user.timezone)}</p></span></label>`).join('');
  $$('input[name="participantIds"]', container).forEach((input) => input.addEventListener('change', () => input.closest('.participant-option').classList.toggle('selected', input.checked)));
  populateHostSelect();
}

function populateHostSelect() {
  const select = $('#meeting-host-select');
  if (!select) return;
  const activeUsers = state.users.filter((user) => user.active !== false);
  if (!activeUsers.length) {
    select.innerHTML = '<option value="">No active users available</option>';
    return;
  }
  const currentValue = select.value;
  activeUsers.sort((a, b) => {
    if (a.role === b.role) return a.name.localeCompare(b.name);
    return a.role === 'employee' ? -1 : 1;
  });
  select.innerHTML = activeUsers.map((user) => {
    const isCurrent = user.id === state.user?.id;
    const label = `${escapeHtml(user.name)} (${escapeHtml(user.role)}${isCurrent ? ' - You' : ''})`;
    return `<option value="${escapeHtml(user.id)}">${label}</option>`;
  }).join('');
  if (currentValue && activeUsers.some((u) => u.id === currentValue)) {
    select.value = currentValue;
  }
}

function meetingTimeMarkup(meeting) {
  const local = formatDateTime(meeting.startAt, currentTimezone(), { dateStyle: 'medium', timeStyle: 'short' });
  const utc = formatUtc(meeting.startAt);
  return `<div class="meeting-meta"><span>◷ ${escapeHtml(local)}</span><span class="text-slate-600 dark:text-slate-400">UTC ${escapeHtml(utc.replace(' UTC', ''))}</span><span>◎ ${escapeHtml(meeting.timezone)}</span>${meeting.room ? `<span>▣ ${escapeHtml(meeting.room)}</span>` : ''}</div>`;
}

function statusPill(status) {
  return `<span class="status-pill status-${escapeHtml(status)}">${escapeHtml(status)}</span>`;
}

function dateKeyInTimezone(isoOrDate, timezone = currentTimezone()) {
  const date = isoOrDate instanceof Date ? isoOrDate : new Date(isoOrDate);
  if (Number.isNaN(date.getTime())) return '';
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).format(date);
}

function formatTimeOnly(iso, timezone = currentTimezone()) {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return new Intl.DateTimeFormat(undefined, { timeZone: timezone, timeStyle: 'short' }).format(date);
}

function monthLabel(monthKey, compact = false) {
  const [year, month] = monthKey.split('-').map(Number);
  return new Intl.DateTimeFormat(undefined, {
    timeZone: 'UTC',
    month: compact ? 'short' : 'long',
    year: 'numeric'
  }).format(new Date(Date.UTC(year, month - 1, 15)));
}

function shiftMonthKey(monthKey, delta) {
  const [year, month] = monthKey.split('-').map(Number);
  const shifted = new Date(Date.UTC(year, month - 1 + delta, 15));
  return `${shifted.getUTCFullYear()}-${String(shifted.getUTCMonth() + 1).padStart(2, '0')}`;
}

function formatFullDateKey(dateKey) {
  const [year, month, day] = dateKey.split('-').map(Number);
  return new Intl.DateTimeFormat(undefined, {
    timeZone: 'UTC',
    weekday: 'long',
    month: 'short',
    day: 'numeric',
    year: 'numeric'
  }).format(new Date(Date.UTC(year, month - 1, day)));
}

function renderMeetingsCalendar(container, meetings) {
  const todayKey = dateKeyInTimezone(new Date());
  const byDate = new Map();
  const monthCounts = new Map();
  meetings.forEach((meeting) => {
    const key = dateKeyInTimezone(meeting.startAt);
    if (!key) return;
    if (!byDate.has(key)) byDate.set(key, []);
    byDate.get(key).push(meeting);
    const mKey = key.slice(0, 7);
    monthCounts.set(mKey, (monthCounts.get(mKey) || 0) + 1);
  });

  if (!state.calendarMonth) {
    const todayMonth = todayKey.slice(0, 7);
    if (monthCounts.has(todayMonth) || !meetings.length) {
      state.calendarMonth = todayMonth;
    } else {
      const nowMs = Date.now();
      const upcoming = meetings.find((item) => new Date(item.endAt).getTime() >= nowMs) || meetings[0];
      state.calendarMonth = dateKeyInTimezone(upcoming.startAt).slice(0, 7) || todayMonth;
    }
  }

  const activeMonth = state.calendarMonth;
  const [year, month] = activeMonth.split('-').map(Number);
  const monthDates = [...byDate.keys()].filter((key) => key.startsWith(`${activeMonth}-`)).sort();
  if (!state.calendarSelectedDate || !state.calendarSelectedDate.startsWith(`${activeMonth}-`)) {
    if (todayKey.startsWith(`${activeMonth}-`) && byDate.has(todayKey)) {
      state.calendarSelectedDate = todayKey;
    } else if (monthDates.length) {
      state.calendarSelectedDate = monthDates[0];
    } else if (todayKey.startsWith(`${activeMonth}-`)) {
      state.calendarSelectedDate = todayKey;
    } else {
      state.calendarSelectedDate = `${activeMonth}-01`;
    }
  }

  const firstWeekday = new Date(Date.UTC(year, month - 1, 1)).getUTCDay();
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const totalCells = Math.ceil((firstWeekday + daysInMonth) / 7) * 7;
  const startDate = new Date(Date.UTC(year, month - 1, 1 - firstWeekday));

  const cells = [];
  for (let i = 0; i < totalCells; i += 1) {
    const cellDate = new Date(startDate.getTime() + i * 86400000);
    const key = `${cellDate.getUTCFullYear()}-${String(cellDate.getUTCMonth() + 1).padStart(2, '0')}-${String(cellDate.getUTCDate()).padStart(2, '0')}`;
    const dayNum = cellDate.getUTCDate();
    const isOutside = cellDate.getUTCMonth() !== month - 1;
    const isToday = key === todayKey;
    const isSelected = key === state.calendarSelectedDate;
    const dayMeetings = byDate.get(key) || [];
    const pills = dayMeetings.slice(0, 3).map((meeting) => {
      const time = formatTimeOnly(meeting.startAt);
      const pillClass = `cal-pill-${escapeHtml(meeting.status || 'scheduled')}`;
      return `<span class="cal-pill ${pillClass}" data-cal-meeting-id="${escapeHtml(meeting.id)}" title="${escapeHtml(`${time} · ${meeting.title}`)}">${escapeHtml(time)} · ${escapeHtml(meeting.title)}</span>`;
    }).join('');
    const overflow = dayMeetings.length > 3 ? `<span class="px-1 text-[10px] font-bold text-slate-600 dark:text-slate-400">+${dayMeetings.length - 3} more</span>` : '';
    const dots = dayMeetings.slice(0, 4).map((meeting) => `<span class="cal-dot cal-dot-${escapeHtml(meeting.status || 'scheduled')}"></span>`).join('');

    cells.push(`
      <button type="button" data-cal-date="${key}" class="cal-cell ${isOutside ? 'outside' : ''} ${isToday ? 'today' : ''} ${isSelected ? 'selected' : ''}" aria-label="${escapeHtml(formatFullDateKey(key))}, ${dayMeetings.length} meeting${dayMeetings.length === 1 ? '' : 's'}">
        <div class="flex items-center justify-between gap-1">
          <span class="cal-day-num">${dayNum}</span>
          ${dayMeetings.length ? `<span class="cal-count-badge rounded-full bg-indigo-50 px-1.5 py-0.5 text-[9px] font-extrabold text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300">${dayMeetings.length}</span>` : ''}
        </div>
        <div class="mt-0.5 hidden flex-col gap-1 sm:flex">${pills}${overflow}</div>
        ${dayMeetings.length ? `<div class="mt-auto flex flex-wrap gap-1 sm:hidden">${dots}</div>` : ''}
      </button>
    `);
  }

  const monthChips = [...monthCounts.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([mKey, count]) => {
    const isCurrent = mKey === activeMonth;
    return `<button type="button" data-cal-month="${mKey}" class="rounded-full border px-2.5 py-1 text-[11px] font-bold transition ${isCurrent ? 'border-indigo-600 bg-indigo-600 text-white' : 'border-slate-200 bg-white text-slate-700 hover:border-indigo-300 hover:text-indigo-600 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300'}">${escapeHtml(monthLabel(mKey, true))} (${count})</button>`;
  }).join('');

  const selectedMeetings = byDate.get(state.calendarSelectedDate) || [];
  const monthTotal = monthCounts.get(activeMonth) || 0;

  container.innerHTML = `
    <div class="flex flex-col gap-3 rounded-2xl border border-slate-100 bg-slate-50/80 p-3.5 dark:border-slate-800 dark:bg-slate-900/50 sm:flex-row sm:items-center sm:justify-between">
      <div class="flex flex-wrap items-center gap-2">
        <button type="button" data-cal-nav="-1" class="icon-button h-8 w-8 rounded-lg" aria-label="Previous month" title="Previous month">‹</button>
        <button type="button" data-cal-picker-open="1" class="inline-flex min-w-0 flex-1 items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 font-['Space_Grotesk'] text-sm font-bold text-slate-800 transition hover:border-indigo-300 hover:text-indigo-600 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:hover:border-indigo-500 dark:hover:text-indigo-300 sm:min-w-[148px] sm:flex-initial sm:px-3" title="Open date picker">
          <span>${escapeHtml(monthLabel(activeMonth))}</span>
          <span class="text-[10px] text-slate-600 dark:text-slate-400" aria-hidden="true">▾</span>
        </button>
        <button type="button" data-cal-nav="1" class="icon-button h-8 w-8 rounded-lg" aria-label="Next month" title="Next month">›</button>
        <button type="button" data-cal-today="1" class="tiny-button ml-1">Today</button>
      </div>
      <div class="flex flex-wrap items-center gap-3 text-[11px] font-bold text-slate-600 dark:text-slate-400">
        <span class="inline-flex items-center gap-1.5"><span class="cal-dot cal-dot-scheduled"></span>Scheduled</span>
        <span class="inline-flex items-center gap-1.5"><span class="cal-dot cal-dot-completed"></span>Completed</span>
        <span class="inline-flex items-center gap-1.5"><span class="cal-dot cal-dot-cancelled"></span>Cancelled</span>
        <span class="soft-badge">${monthTotal} in month</span>
      </div>
    </div>
    ${monthCounts.size ? `<div class="flex flex-wrap items-center gap-1.5"><span class="text-[11px] font-bold text-slate-600 dark:text-slate-400 mr-1">Active months:</span>${monthChips}</div>` : ''}
    <div class="cal-grid">
      ${['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((day) => `<div class="cal-weekday">${day}</div>`).join('')}
      ${cells.join('')}
    </div>
    <div class="mt-2 border-t border-slate-100 pt-4 dark:border-slate-800">
      <div class="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div>
          <p class="eyebrow">Selected day schedule</p>
          <h4 class="mt-1 font-['Space_Grotesk'] text-base font-bold text-slate-800 dark:text-slate-100">${escapeHtml(formatFullDateKey(state.calendarSelectedDate))}</h4>
        </div>
        <span class="soft-badge">${selectedMeetings.length} meeting${selectedMeetings.length === 1 ? '' : 's'}</span>
      </div>
      <div class="space-y-4">
        ${selectedMeetings.length ? selectedMeetings.map(meetingCard).join('') : '<div class="empty-state min-h-[100px]">No meetings scheduled on this date. Select a highlighted day above.</div>'}
      </div>
    </div>
  `;
}

function formatPickerDateLabel(dateKey) {
  const [year, month, day] = dateKey.split('-').map(Number);
  return new Intl.DateTimeFormat(undefined, {
    timeZone: 'UTC',
    weekday: 'short',
    month: 'short',
    day: 'numeric'
  }).format(new Date(Date.UTC(year, month - 1, day)));
}

function renderCalPicker() {
  const modal = $('#cal-picker-modal');
  const body = $('#cal-picker-body');
  if (!modal || !body) return;
  const todayKey = dateKeyInTimezone(new Date());
  const picked = state.pickerDate || todayKey;
  const activeMonth = state.pickerMonth || picked.slice(0, 7);
  const [year, month] = activeMonth.split('-').map(Number);

  if ($('#cal-picker-year-btn')) $('#cal-picker-year-btn').textContent = picked.slice(0, 4);
  if ($('#cal-picker-date-label')) $('#cal-picker-date-label').textContent = formatPickerDateLabel(picked);
  if ($('#cal-picker-month-btn')) $('#cal-picker-month-btn').textContent = monthLabel(activeMonth);

  if (state.pickerMode === 'years') {
    const startYear = year - 7;
    const years = Array.from({ length: 15 }, (_, index) => startYear + index);
    body.innerHTML = `<div class="grid max-h-[238px] grid-cols-3 gap-1.5 overflow-y-auto py-1">${years.map((y) => `<button type="button" data-picker-year="${y}" class="cal-picker-year ${y === year ? 'selected' : ''}">${y}</button>`).join('')}</div>`;
    return;
  }

  const firstWeekday = new Date(Date.UTC(year, month - 1, 1)).getUTCDay();
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const blanks = Array.from({ length: firstWeekday }, () => '<span></span>').join('');
  const days = Array.from({ length: daysInMonth }, (_, index) => {
    const day = index + 1;
    const key = `${activeMonth}-${String(day).padStart(2, '0')}`;
    const isToday = key === todayKey;
    const isSelected = key === picked;
    return `<button type="button" data-picker-day="${key}" class="cal-picker-day ${isToday ? 'today' : ''} ${isSelected ? 'selected' : ''}">${day}</button>`;
  }).join('');

  body.innerHTML = `
    <div class="grid grid-cols-7 gap-1 text-center">
      ${['S', 'M', 'T', 'W', 'T', 'F', 'S'].map((d) => `<span class="py-1 text-[11px] font-extrabold text-slate-600 dark:text-slate-400">${d}</span>`).join('')}
      ${blanks}
      ${days}
    </div>
  `;
}

function openCalPickerModal() {
  const modal = $('#cal-picker-modal');
  if (!modal) return;
  const fallbackDate = state.calendarSelectedDate || dateKeyInTimezone(new Date());
  state.pickerDate = fallbackDate;
  state.pickerMonth = state.calendarMonth || fallbackDate.slice(0, 7);
  state.pickerMode = 'days';
  renderCalPicker();
  if (typeof modal.showModal === 'function') {
    if (!modal.open) modal.showModal();
  } else {
    modal.setAttribute('open', '');
  }
}

function closeCalPickerModal() {
  const modal = $('#cal-picker-modal');
  if (!modal) return;
  if (typeof modal.close === 'function') {
    if (modal.open) modal.close();
  } else {
    modal.removeAttribute('open');
  }
}

function renderMeetings() {
  const container = $('#meetings-list');
  if (!container) return;
  const query = String($('#meeting-search')?.value || '').trim().toLowerCase();
  const status = $('#meeting-status-filter')?.value || '';
  const meetings = state.meetings.filter((meeting) => {
    if (status && meeting.status !== status) return false;
    if (!query) return true;
    return `${meeting.title} ${meeting.description} ${meeting.timezone} ${meeting.room || ''} ${meeting.organizer?.name || ''} ${meeting.participants.map((participant) => participant.user?.name || '').join(' ')}`.toLowerCase().includes(query);
  }).sort((a, b) => new Date(a.startAt) - new Date(b.startAt));
  if (state.meetingsView === 'list') {
    if (!meetings.length) {
      container.innerHTML = '<div class="empty-state">No meetings match the current filter.</div>';
      return;
    }
    container.innerHTML = meetings.map(meetingCard).join('');
    return;
  }
  renderMeetingsCalendar(container, meetings);
}

function meetingDurationLabel(meeting) {
  const diffMin = Math.round((new Date(meeting.endAt).getTime() - new Date(meeting.startAt).getTime()) / 60000);
  return Number.isFinite(diffMin) && diffMin > 0 ? `${diffMin} min` : '';
}

function meetingCard(meeting) {
  const isAdmin = state.user?.role === 'admin';
  const currentParticipant = meeting.participants.find((participant) => participant.user?.id === state.user?.id);
  const duration = meetingDurationLabel(meeting);
  const responseButtons = !isAdmin && currentParticipant && meeting.status !== 'cancelled'
    ? `<div class="attendance-actions"><span class="mr-1 self-center text-[10px] font-extrabold uppercase tracking-wider text-slate-600 dark:text-slate-400">Your response</span><button class="attendance-button ${currentParticipant.status === 'attending' ? 'selected' : ''}" data-meeting-id="${meeting.id}" data-attendance-status="attending">✓ Attending</button><button class="attendance-button ${currentParticipant.status === 'absent' ? 'selected' : ''}" data-meeting-id="${meeting.id}" data-attendance-status="absent">× Absent</button></div>`
    : '';
  const adminStatusActions = isAdmin && meeting.status !== 'cancelled'
    ? `<div class="flex flex-wrap items-center gap-2"><button class="attendance-button" data-meeting-id="${meeting.id}" data-meeting-action="complete">Mark completed + summary</button><button class="attendance-button !text-rose-600 hover:!border-rose-300 dark:!text-rose-400" data-meeting-id="${meeting.id}" data-meeting-action="cancel">Cancel meeting</button></div>`
    : '';
  return `<article class="meeting-card ${meeting.status === 'cancelled' ? 'cancelled' : ''}">
    <div class="flex flex-col justify-between gap-4 lg:flex-row lg:items-start">
      <div class="min-w-0 flex-1">
        <div class="flex flex-wrap items-center gap-2">
          ${statusPill(meeting.status)}
          ${duration ? `<span class="rounded-full bg-slate-100 px-2.5 py-1 text-[10px] font-bold text-slate-700 dark:bg-slate-800 dark:text-slate-300">${escapeHtml(duration)}</span>` : ''}
          ${meeting.room ? `<span class="rounded-full bg-indigo-50 px-2.5 py-1 text-[10px] font-bold text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300">▣ ${escapeHtml(meeting.room)}</span>` : ''}
          <span class="text-[10px] font-bold text-slate-600 dark:text-slate-400">Meeting #${escapeHtml(meeting.id.slice(0, 8))}</span>
        </div>
        <h3 class="meeting-title mt-2.5 text-base">${escapeHtml(meeting.title)}</h3>
        <p class="meeting-description mt-1">${escapeHtml(meeting.description || 'No description added.')}</p>
        ${meeting.summary ? `<div class="mt-3 rounded-xl border border-emerald-200/70 bg-emerald-50 px-3.5 py-2.5 text-xs font-semibold leading-5 text-emerald-900 dark:border-emerald-900/50 dark:bg-emerald-950/30 dark:text-emerald-200"><span class="font-black uppercase tracking-wide">Summary · </span>${escapeHtml(meeting.summary)}</div>` : ''}
        <div class="mt-3">${meetingTimeMarkup(meeting)}</div>
      </div>
      <div class="flex flex-wrap gap-2 lg:justify-end">${responseButtons || adminStatusActions}</div>
    </div>
    ${meeting.status === 'cancelled' && meeting.cancellationReason ? `<p class="mt-4 rounded-xl border border-rose-200/70 bg-rose-50 px-3.5 py-2.5 text-xs font-semibold text-rose-800 dark:border-rose-900/50 dark:bg-rose-950/30 dark:text-rose-300">${escapeHtml(meeting.cancellationReason)}</p>` : ''}
    <div class="mt-5 border-t border-slate-100 pt-4 dark:border-slate-800"><div class="mb-2 flex items-center justify-between"><p class="text-[10px] font-black uppercase tracking-[.15em] text-slate-600 dark:text-slate-400">Participants · ${meeting.participants.length}</p><p class="text-[10px] font-semibold text-slate-600 dark:text-slate-400">Host: ${escapeHtml(meeting.organizer?.name || 'Organizer')}</p></div><div class="flex flex-wrap gap-2">${meeting.participants.map((participant) => participantChip(meeting, participant, isAdmin)).join('')}</div></div>
  </article>`;
}

function participantChip(meeting, participant, isAdmin) {
  const user = participant.user || {};
  const reasonText = participant.absenceReason ? `Reason: ${participant.absenceReason}` : '';
  const reasonBadge = participant.absenceReason ? `<span class="block text-[9px] font-semibold text-amber-600 dark:text-amber-400 italic" title="${escapeHtml(participant.absenceReason)}">"${escapeHtml(participant.absenceReason)}"</span>` : '';
  if (isAdmin) {
    return `<div class="participant-chip" title="${escapeHtml(reasonText)}"><div><span>${escapeHtml(user.name || 'Unknown')}</span>${reasonBadge}</div><select class="mini-status rounded border-0 bg-transparent p-0 font-extrabold outline-none" data-meeting-id="${meeting.id}" data-participant-id="${user.id}" aria-label="Update participant status"><option value="pending" ${participant.status === 'pending' ? 'selected' : ''}>Pending</option><option value="attending" ${participant.status === 'attending' ? 'selected' : ''}>Attending</option><option value="absent" ${participant.status === 'absent' ? 'selected' : ''}>Absent</option><option value="busy" ${participant.status === 'busy' ? 'selected' : ''}>Lobby busy</option></select></div>`;
  }
  return `<span class="participant-chip flex-col !items-start" title="${escapeHtml(reasonText)}"><div class="flex items-center gap-1.5"><span>${escapeHtml(user.name || 'Participant')}</span><span class="mini-status status-${escapeHtml(participant.status)}">${escapeHtml(participant.status === 'busy' ? 'lobby busy' : participant.status)}</span></div>${reasonBadge}</span>`;
}

function renderEmployees() {
  const body = $('#employees-table');
  const summaryBar = $('#employees-summary-bar');
  if (!body || state.user?.role !== 'admin') return;
  const query = String($('#employee-search')?.value || '').trim().toLowerCase();
  const employeeStats = new Map((state.analytics?.attendance || []).map((item) => [item.userId, item]));
  const allEmployees = state.users.filter((user) => user.role === 'employee');

  if (summaryBar) {
    const avgRate = allEmployees.length
      ? Math.round(allEmployees.reduce((sum, u) => sum + Number(employeeStats.get(u.id)?.attendanceRate || 0), 0) / allEmployees.length)
      : 0;
    const avgRating = allEmployees.length
      ? (allEmployees.reduce((sum, u) => sum + Number(u.performanceRating || 0), 0) / allEmployees.length).toFixed(1)
      : '0.0';
    summaryBar.innerHTML = `
      <div class="panel !p-4"><p class="eyebrow">Total employees</p><p class="mt-1.5 font-['Space_Grotesk'] text-2xl font-bold text-slate-800 dark:text-slate-100">${allEmployees.length}</p><p class="mt-0.5 text-xs font-semibold text-slate-600 dark:text-slate-400">Active workspace members</p></div>
      <div class="panel !p-4"><p class="eyebrow">Avg. attendance</p><p class="mt-1.5 font-['Space_Grotesk'] text-2xl font-bold text-emerald-700 dark:text-emerald-400">${avgRate}%</p><p class="mt-0.5 text-xs font-semibold text-slate-600 dark:text-slate-400">Across scheduled meetings</p></div>
      <div class="panel !p-4"><p class="eyebrow">Avg. rating</p><p class="mt-1.5 font-['Space_Grotesk'] text-2xl font-bold text-indigo-700 dark:text-indigo-400">${avgRating} ★</p><p class="mt-0.5 text-xs font-semibold text-slate-600 dark:text-slate-400">Out of 5.0 performance score</p></div>
    `;
  }

  const employees = allEmployees.filter((user) => `${user.name} ${user.email} ${user.department}`.toLowerCase().includes(query));
  if (!employees.length) {
    body.innerHTML = '<tr><td colspan="7"><div class="empty-state">No employees found matching your search.</div></td></tr>';
    return;
  }
  body.innerHTML = employees.map((user) => {
    const stats = employeeStats.get(user.id) || { assigned: 0, attendanceRate: 0 };
    const rate = Number(stats.attendanceRate || 0);
    const badgeClass = rate >= 80 ? 'attendance-badge-high' : rate >= 50 ? 'attendance-badge-med' : 'attendance-badge-low';
    const assignedMeetings = state.meetings.filter((meeting) => meeting.participants.some((participant) => participant.user?.id === user.id));
    const meetingTitles = assignedMeetings.map((meeting) => meeting.title).join(' • ') || 'No meetings assigned';
    return `<tr class="employee-row-clickable" data-open-employee-profile="${escapeHtml(user.id)}">
      <td>
        <div class="table-person">
          <span class="avatar">${initials(user.name)}</span>
          <span>
            <b class="block text-slate-800 hover:text-indigo-600 dark:text-slate-100 dark:hover:text-indigo-300">${escapeHtml(user.name)}</b>
            <small class="mt-0.5 block text-[10px] text-slate-600 dark:text-slate-400">${escapeHtml(user.email)}</small>
          </span>
        </div>
      </td>
      <td><span class="rounded-full bg-slate-100 px-2.5 py-1 text-[11px] font-bold text-slate-700 dark:bg-slate-800 dark:text-slate-300">${escapeHtml(user.department || 'General')}</span></td>
      <td><span class="text-[11px] font-semibold">${escapeHtml(user.timezone || 'UTC')}</span></td>
      <td><span title="${escapeHtml(meetingTitles)}" class="font-extrabold">${assignedMeetings.length}</span><small class="mt-1 block max-w-[170px] truncate text-[10px] text-slate-600 dark:text-slate-400" title="${escapeHtml(meetingTitles)}">${escapeHtml(meetingTitles)}</small></td>
      <td><span class="font-black ${badgeClass}">${rate}%</span></td>
      <td data-no-row-nav="1"><div class="flex items-center gap-2"><input class="rating-input" type="number" min="0" max="5" step="0.1" value="${Number(user.performanceRating || 0).toFixed(1)}" data-rating-id="${user.id}" aria-label="Performance rating for ${escapeHtml(user.name)}" /><button type="button" class="save-rating" data-save-rating="${user.id}">Save</button></div></td>
      <td><button type="button" class="tiny-button" data-open-employee-profile="${escapeHtml(user.id)}">View profile →</button></td>
    </tr>`;
  }).join('');
}

function openEmployeeProfile(userId, backPage = null) {
  if (!userId) return;
  const user = state.users.find((item) => item.id === userId) || (state.user?.id === userId ? state.user : null);
  if (!user) return;
  state.selectedEmployeeId = user.id;
  state.employeeProfileTab = state.employeeProfileTab || 'attended';
  if (backPage) {
    state.profileBackPage = backPage;
  } else if (state.page !== 'employee-profile') {
    state.profileBackPage = state.page;
  }
  showPage('employee-profile');
  renderEmployeeProfile();
}

function buildEmployeeProfileData(emp) {
  const empId = emp.id;
  const now = Date.now();
  const involved = state.meetings.filter((meeting) =>
    meeting.organizer?.id === empId || meeting.participants.some((p) => p.user?.id === empId)
  ).sort((a, b) => new Date(b.startAt) - new Date(a.startAt));

  const participantRecord = (meeting) => meeting.participants.find((p) => p.user?.id === empId) || null;
  const attended = involved.filter((m) => participantRecord(m)?.status === 'attending');
  const organized = involved.filter((m) => m.organizer?.id === empId);
  const history = involved.filter((m) => m.status === 'completed' || m.status === 'cancelled' || new Date(m.endAt).getTime() < now);
  const summaries = involved.filter((m) => Boolean(m.summary) || m.status === 'completed');
  const upcoming = involved
    .filter((m) => m.status === 'scheduled' && new Date(m.endAt).getTime() >= now)
    .sort((a, b) => new Date(a.startAt) - new Date(b.startAt));
  const empRequests = state.meetingRequests.filter((r) => r.requester?.id === empId);

  const tasksAssigned = [];
  involved.forEach((m) => {
    const p = participantRecord(m);
    if (m.status === 'scheduled' && p && (p.status === 'pending' || p.status === 'busy')) {
      tasksAssigned.push({
        id: `${m.id}-rsvp`,
        title: p.status === 'busy' ? `Resolve conflict: ${m.title}` : `Confirm attendance: ${m.title}`,
        detail: `${formatDateTime(m.startAt)} · ${m.room || m.timezone}`,
        status: 'pending',
        tag: p.status === 'busy' ? 'Conflict' : 'RSVP Needed',
        meetingId: m.id
      });
    }
    if (m.description) {
      tasksAssigned.push({
        id: `${m.id}-prep`,
        title: `Meeting preparation: ${m.title}`,
        detail: m.description,
        status: m.status === 'completed' ? 'completed' : 'pending',
        tag: m.status === 'completed' ? 'Completed' : 'Scheduled',
        meetingId: m.id
      });
    }
  });
  empRequests.forEach((r) => {
    tasksAssigned.push({
      id: `req-${r.id}`,
      title: `Meeting request: ${r.title}`,
      detail: r.status === 'approved'
        ? `Approved · Room: ${r.assignedRoom || 'Assigned'}`
        : r.status === 'rejected'
          ? `Rejected · ${r.rejectionReason || 'No reason'}`
          : `Pending admin room assignment · ${formatDateTime(r.requestedStartAt)}`,
      status: r.status === 'pending' ? 'pending' : 'completed',
      tag: r.status
    });
  });

  const actionItems = [];
  involved.forEach((m) => {
    if (m.summary) {
      actionItems.push({
        id: `${m.id}-sum`,
        title: m.title,
        detail: m.summary,
        date: formatDateTime(m.startAt),
        type: 'Decision / Summary',
        completed: true,
        meetingId: m.id
      });
    } else if (m.description) {
      actionItems.push({
        id: `${m.id}-desc`,
        title: m.title,
        detail: m.description,
        date: formatDateTime(m.startAt),
        type: m.status === 'completed' ? 'Agenda Follow-up' : 'Planned Agenda',
        completed: m.status === 'completed',
        meetingId: m.id
      });
    }
  });

  const pendingTasks = tasksAssigned.filter((t) => t.status === 'pending');
  const completedTasks = [
    ...tasksAssigned.filter((t) => t.status === 'completed'),
    ...attended.filter((m) => m.status === 'completed' && !m.description).map((m) => ({
      id: `${m.id}-done`,
      title: `Attended: ${m.title}`,
      detail: m.summary || `Completed on ${formatDateTime(m.endAt)}`,
      status: 'completed',
      tag: 'Attended',
      meetingId: m.id
    }))
  ];

  const assignedList = involved.filter((m) => Boolean(participantRecord(m)));
  const counts = { attending: 0, absent: 0, pending: 0, busy: 0 };
  assignedList.forEach((m) => {
    const st = participantRecord(m)?.status || 'pending';
    counts[st] = (counts[st] || 0) + 1;
  });

  return {
    involved,
    attended,
    organized,
    history,
    summaries,
    tasksAssigned,
    actionItems,
    pendingTasks,
    completedTasks,
    participation: { assignedList, counts },
    upcoming,
    empRequests
  };
}

function profileMeetingItemCard(meeting, empId, extraHtml = '') {
  const p = meeting.participants.find((item) => item.user?.id === empId);
  const pStatus = p?.status || (meeting.organizer?.id === empId ? 'organizer' : '—');
  return `<article class="meeting-card">
    <div class="flex flex-col justify-between gap-3 sm:flex-row sm:items-start">
      <div class="min-w-0 flex-1">
        <div class="flex flex-wrap items-center gap-2">
          ${statusPill(meeting.status)}
          ${p ? `<span class="status-pill status-${escapeHtml(pStatus)}">Response: ${escapeHtml(pStatus === 'busy' ? 'lobby busy' : pStatus)}</span>` : '<span class="soft-badge">Organizer</span>'}
          ${meeting.room ? `<span class="rounded-full bg-indigo-50 px-2.5 py-1 text-[10px] font-bold text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300">▣ ${escapeHtml(meeting.room)}</span>` : ''}
        </div>
        <h4 class="meeting-title mt-2">${escapeHtml(meeting.title)}</h4>
        <p class="meeting-description mt-1">${escapeHtml(meeting.description || 'No description added.')}</p>
        ${extraHtml}
        <div class="mt-2.5">${meetingTimeMarkup(meeting)}</div>
      </div>
      <div class="text-right text-[11px] font-semibold text-slate-600 dark:text-slate-400">
        <span class="block">Host: ${escapeHtml(meeting.organizer?.name || 'Organizer')}</span>
        <span class="mt-1 block">${meeting.participants.length} participant${meeting.participants.length === 1 ? '' : 's'}</span>
      </div>
    </div>
  </article>`;
}

function renderEmployeeProfile() {
  const emp = state.users.find((item) => item.id === state.selectedEmployeeId) || (state.user?.id === state.selectedEmployeeId ? state.user : null);
  if (!emp) return;
  const data = buildEmployeeProfileData(emp);
  const stats = (state.analytics?.attendance || []).find((a) => a.userId === emp.id);
  const assignedCount = data.participation.assignedList.length;
  const rate = stats ? Number(stats.attendanceRate || 0) : (assignedCount ? Math.round((data.attended.length / assignedCount) * 100) : 0);

  if ($('#employee-profile-back-label')) {
    $('#employee-profile-back-label').textContent = state.profileBackPage === 'dashboard' ? 'Back to Dashboard' : 'Back to Employees';
  }
  if ($('#emp-prof-avatar')) $('#emp-prof-avatar').textContent = initials(emp.name);
  if ($('#emp-prof-name')) $('#emp-prof-name').textContent = emp.name || 'Employee';
  if ($('#emp-prof-role-badge')) $('#emp-prof-role-badge').textContent = emp.role || 'employee';
  if ($('#emp-prof-dept-badge')) $('#emp-prof-dept-badge').textContent = emp.department || 'General';
  if ($('#emp-prof-email')) $('#emp-prof-email').textContent = `✉ ${emp.email || '—'}`;
  if ($('#emp-prof-timezone')) $('#emp-prof-timezone').textContent = `◎ ${emp.timezone || 'UTC'}`;
  if ($('#emp-prof-last-login')) $('#emp-prof-last-login').textContent = `Last login: ${emp.lastLoginAt ? formatRelative(emp.lastLoginAt) : 'Never'}`;

  const statusBadge = $('#emp-prof-status-badge');
  if (statusBadge) {
    statusBadge.textContent = emp.active === false ? 'Inactive' : 'Active';
    statusBadge.className = `status-pill ${emp.active === false ? 'status-absent' : 'status-attending'}`;
  }
  if ($('#emp-prof-rating-input')) $('#emp-prof-rating-input').value = Number(emp.performanceRating || 0).toFixed(1);
  if ($('#emp-prof-kpi-attendance')) $('#emp-prof-kpi-attendance').textContent = `${rate}%`;
  if ($('#emp-prof-kpi-attendance-sub')) $('#emp-prof-kpi-attendance-sub').textContent = `${data.attended.length} of ${assignedCount} attended`;
  if ($('#emp-prof-kpi-rating')) $('#emp-prof-kpi-rating').textContent = `${Number(emp.performanceRating || 0).toFixed(1)} ★`;
  if ($('#emp-prof-kpi-assigned')) $('#emp-prof-kpi-assigned').textContent = assignedCount;
  if ($('#emp-prof-kpi-upcoming-sub')) $('#emp-prof-kpi-upcoming-sub').textContent = `${data.upcoming.length} upcoming`;
  if ($('#emp-prof-kpi-organized')) $('#emp-prof-kpi-organized').textContent = data.organized.length;
  if ($('#emp-prof-kpi-requests-sub')) $('#emp-prof-kpi-requests-sub').textContent = `${data.empRequests.length} request${data.empRequests.length === 1 ? '' : 's'} submitted`;

  const tabs = [
    { id: 'attended', label: 'Meetings Attended', count: data.attended.length },
    { id: 'organized', label: 'Meetings Organized', count: data.organized.length },
    { id: 'history', label: 'Meeting History', count: data.history.length },
    { id: 'summaries', label: 'Meeting Summaries', count: data.summaries.length },
    { id: 'tasks_assigned', label: 'Tasks Assigned', count: data.tasksAssigned.length },
    { id: 'action_items', label: 'Action Items', count: data.actionItems.length },
    { id: 'pending_tasks', label: 'Pending Tasks', count: data.pendingTasks.length },
    { id: 'completed_tasks', label: 'Completed Tasks', count: data.completedTasks.length },
    { id: 'participation', label: 'Meeting Participation', count: assignedCount },
    { id: 'upcoming', label: 'Upcoming Meetings', count: data.upcoming.length }
  ];

  const tabsContainer = $('#employee-profile-tabs');
  const contentContainer = $('#employee-profile-tab-content');
  if (tabsContainer) {
    tabsContainer.innerHTML = tabs.map((tab) => `
      <button type="button" role="tab" aria-selected="${state.employeeProfileTab === tab.id}" data-emp-tab="${tab.id}" class="profile-tab ${state.employeeProfileTab === tab.id ? 'active' : ''}">
        <span>${tab.label}</span>
        <span class="profile-tab-count">${tab.count}</span>
      </button>
    `).join('');
  }
  if (!contentContainer) return;

  const renderTaskList = (items, emptyText) => {
    if (!items.length) return `<div class="empty-state">${emptyText}</div>`;
    return `<div class="space-y-3">${items.map((item) => `
      <div class="meeting-card">
        <div class="flex flex-wrap items-start justify-between gap-3">
          <div class="min-w-0 flex-1">
            <div class="flex flex-wrap items-center gap-2">
              <span class="status-pill ${item.status === 'completed' ? 'status-completed' : 'status-pending'}">${escapeHtml(item.tag || item.status)}</span>
            </div>
            <h4 class="meeting-title mt-2">${escapeHtml(item.title)}</h4>
            <p class="meeting-description mt-1">${escapeHtml(item.detail)}</p>
          </div>
          ${item.meetingId ? `<button type="button" class="tiny-button" data-upcoming-meeting="${escapeHtml(item.meetingId)}">Open in Calendar →</button>` : ''}
        </div>
      </div>
    `).join('')}</div>`;
  };

  switch (state.employeeProfileTab) {
    case 'attended':
      contentContainer.innerHTML = data.attended.length
        ? `<div class="space-y-3">${data.attended.map((m) => profileMeetingItemCard(m, emp.id)).join('')}</div>`
        : '<div class="empty-state">No attended meetings recorded for this employee yet.</div>';
      break;
    case 'organized':
      contentContainer.innerHTML = data.organized.length
        ? `<div class="space-y-3">${data.organized.map((m) => profileMeetingItemCard(m, emp.id)).join('')}</div>`
        : '<div class="empty-state">This employee has not organized any meetings yet.</div>';
      break;
    case 'history':
      contentContainer.innerHTML = data.history.length
        ? `<div class="space-y-3">${data.history.map((m) => {
            const p = m.participants.find((item) => item.user?.id === emp.id);
            const extra = p?.absenceReason ? `<p class="mt-2 text-xs font-semibold text-amber-700 dark:text-amber-400">Absence note: "${escapeHtml(p.absenceReason)}"</p>` : '';
            return profileMeetingItemCard(m, emp.id, extra);
          }).join('')}</div>`
        : '<div class="empty-state">No past or completed meetings in history yet.</div>';
      break;
    case 'summaries':
      contentContainer.innerHTML = data.summaries.length
        ? `<div class="space-y-3">${data.summaries.map((m) => `
            <article class="meeting-card">
              <div class="flex flex-wrap items-center justify-between gap-2">
                <div class="flex items-center gap-2">${statusPill(m.status)}<h4 class="meeting-title">${escapeHtml(m.title)}</h4></div>
                <span class="text-xs font-semibold text-slate-600 dark:text-slate-400">${escapeHtml(formatDateTime(m.startAt))}</span>
              </div>
              <p class="mt-3 rounded-xl border border-emerald-200/70 bg-emerald-50 px-3.5 py-2.5 text-xs font-semibold leading-5 text-emerald-900 dark:border-emerald-900/50 dark:bg-emerald-950/30 dark:text-emerald-200">
                ${escapeHtml(m.summary || 'Marked completed — no written summary added.')}
              </p>
            </article>
          `).join('')}</div>`
        : '<div class="empty-state">No meeting summaries available yet.</div>';
      break;
    case 'tasks_assigned':
      contentContainer.innerHTML = renderTaskList(data.tasksAssigned, 'No assigned tasks or preparation items found.');
      break;
    case 'action_items':
      contentContainer.innerHTML = data.actionItems.length
        ? `<div class="space-y-3">${data.actionItems.map((item) => `
            <div class="meeting-card">
              <div class="flex flex-wrap items-center justify-between gap-2">
                <span class="status-pill ${item.completed ? 'status-completed' : 'status-scheduled'}">${escapeHtml(item.type)}</span>
                <span class="text-xs font-semibold text-slate-600 dark:text-slate-400">${escapeHtml(item.date)}</span>
              </div>
              <h4 class="meeting-title mt-2">${escapeHtml(item.title)}</h4>
              <p class="meeting-description mt-1">${escapeHtml(item.detail)}</p>
            </div>
          `).join('')}</div>`
        : '<div class="empty-state">No action items or key decisions recorded yet.</div>';
      break;
    case 'pending_tasks':
      contentContainer.innerHTML = renderTaskList(data.pendingTasks, 'All caught up — no pending tasks!');
      break;
    case 'completed_tasks':
      contentContainer.innerHTML = renderTaskList(data.completedTasks, 'No completed tasks yet.');
      break;
    case 'participation': {
      const { assignedList, counts } = data.participation;
      const total = Math.max(1, assignedList.length);
      const breakdown = [
        { label: 'Attending', count: counts.attending, color: 'bg-emerald-500', text: 'text-emerald-700 dark:text-emerald-400' },
        { label: 'Pending', count: counts.pending, color: 'bg-amber-500', text: 'text-amber-700 dark:text-amber-400' },
        { label: 'Absent', count: counts.absent, color: 'bg-rose-500', text: 'text-rose-700 dark:text-rose-400' },
        { label: 'Lobby Busy', count: counts.busy, color: 'bg-indigo-500', text: 'text-indigo-700 dark:text-indigo-400' }
      ];
      contentContainer.innerHTML = `
        <div class="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          ${breakdown.map((b) => `
            <div class="rounded-2xl border border-slate-100 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-800/40">
              <p class="eyebrow">${b.label}</p>
              <p class="mt-2 font-['Space_Grotesk'] text-2xl font-bold ${b.text}">${b.count}</p>
              <div class="mt-2 h-1.5 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-700">
                <div class="h-full ${b.color}" style="width:${assignedList.length ? Math.round((b.count / total) * 100) : 0}%"></div>
              </div>
            </div>
          `).join('')}
        </div>
        <div class="mt-5 space-y-3">
          ${assignedList.length ? assignedList.map((m) => profileMeetingItemCard(m, emp.id)).join('') : '<div class="empty-state">No meeting participation records yet.</div>'}
        </div>
      `;
      break;
    }
    case 'upcoming':
      contentContainer.innerHTML = data.upcoming.length
        ? `<div class="space-y-3">${data.upcoming.map((m) => profileMeetingItemCard(m, emp.id)).join('')}</div>`
        : '<div class="empty-state">No upcoming meetings scheduled for this employee.</div>';
      break;
    default:
      contentContainer.innerHTML = '';
  }
}

function auditPageNumbers(current, total) {
  if (total <= 7) return Array.from({ length: total }, (_, index) => index + 1);
  const pages = [1];
  const start = Math.max(2, current - 1);
  const end = Math.min(total - 1, current + 1);
  if (start > 2) pages.push('...');
  for (let page = start; page <= end; page += 1) pages.push(page);
  if (end < total - 1) pages.push('...');
  pages.push(total);
  return pages;
}

function auditActionBadgeClass(action = '') {
  const lower = String(action).toLowerCase();
  if (lower.includes('delete') || lower.includes('reject') || lower.includes('cancel') || lower.includes('clear')) return 'audit-action-delete';
  if (lower.includes('create') || lower.includes('register') || lower.includes('approve')) return 'audit-action-create';
  if (lower.includes('login') || lower.includes('auth')) return 'audit-action-login';
  if (lower.includes('auto')) return 'audit-action-automation';
  return 'audit-action-update';
}

function formatAuditDetails(metadata) {
  const obj = metadata && typeof metadata === 'object' ? metadata : {};
  const entries = Object.entries(obj);
  if (!entries.length) return '<span class="text-[11px] font-semibold text-slate-600 dark:text-slate-400">—</span>';
  return `<div class="flex flex-wrap gap-1" title="${escapeHtml(JSON.stringify(obj))}">${entries.slice(0, 3).map(([k, v]) => `<span class="rounded-md bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-700 dark:bg-slate-800 dark:text-slate-300">${escapeHtml(k)}: ${escapeHtml(typeof v === 'object' ? JSON.stringify(v) : String(v))}</span>`).join('')}</div>`;
}

function populateAuditActionFilter() {
  const select = $('#audit-action-filter');
  if (!select) return;
  const current = select.value;
  const actions = [...new Set(state.auditLogs.map((log) => log.action).filter(Boolean))].sort();
  select.innerHTML = ['<option value="">All actions</option>', ...actions.map((action) => `<option value="${escapeHtml(action)}">${escapeHtml(action.replaceAll('_', ' '))}</option>`)].join('');
  if (current && actions.includes(current)) select.value = current;
}

function renderAudit() {
  const body = $('#audit-table');
  const pagination = $('#audit-pagination');
  const summary = $('#audit-page-summary');
  const controls = $('#audit-page-controls');
  const filterCountEl = $('#audit-filter-count');
  const totalBadge = $('#audit-total-badge');
  if (!body || state.user?.role !== 'admin') return;

  populateAuditActionFilter();
  if (totalBadge) totalBadge.textContent = `${state.auditLogs.length} total event${state.auditLogs.length === 1 ? '' : 's'}`;

  const query = String($('#audit-search')?.value || '').trim().toLowerCase();
  const actionFilter = $('#audit-action-filter')?.value || '';
  const entityFilter = $('#audit-entity-filter')?.value || '';

  const filteredLogs = state.auditLogs.filter((log) => {
    if (actionFilter && log.action !== actionFilter) return false;
    if (entityFilter && log.entityType !== entityFilter) return false;
    if (!query) return true;
    const text = `${log.actor?.name || 'System'} ${log.action} ${log.entityType} ${log.entityId || ''} ${JSON.stringify(log.metadata || {})}`.toLowerCase();
    return text.includes(query);
  });

  if (filterCountEl) {
    filterCountEl.textContent = filteredLogs.length === state.auditLogs.length
      ? `${state.auditLogs.length} events`
      : `${filteredLogs.length} of ${state.auditLogs.length} matched`;
  }

  if (!filteredLogs.length) {
    body.innerHTML = `<tr><td colspan="6"><div class="empty-state py-6 text-xs text-slate-600 dark:text-slate-400">${state.auditLogs.length ? 'No audit events match the active search or filters.' : 'No audit events yet. Actions will appear here.'}</div></td></tr>`;
    if (pagination) {
      pagination.classList.add('hidden');
      pagination.classList.remove('flex');
    }
    if (controls) controls.innerHTML = '';
    return;
  }

  const total = filteredLogs.length;
  const pageSize = Number(state.auditPageSize) || 10;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  state.auditPage = Math.min(Math.max(1, state.auditPage), totalPages);
  const startIndex = (state.auditPage - 1) * pageSize;
  const endIndex = Math.min(startIndex + pageSize, total);
  const pageLogs = filteredLogs.slice(startIndex, endIndex);

  body.innerHTML = pageLogs.map((log) => `
    <tr>
      <td>
        <span class="whitespace-nowrap text-[11px] font-bold text-slate-800 dark:text-slate-200">${escapeHtml(formatRelative(log.createdAt))}</span>
        <small class="mt-0.5 block text-[10px] text-slate-600 dark:text-slate-400">${escapeHtml(formatDateTime(log.createdAt, 'UTC', { dateStyle: 'medium', timeStyle: 'short' }))} UTC</small>
      </td>
      <td>
        <div class="flex items-center gap-2">
          <span class="grid h-7 w-7 shrink-0 place-items-center rounded-lg bg-slate-100 text-[10px] font-extrabold text-slate-700 dark:bg-slate-800 dark:text-slate-300">${initials(log.actor?.name || 'System')}</span>
          <span class="text-xs font-bold text-slate-800 dark:text-slate-100">${escapeHtml(log.actor?.name || 'System')}</span>
        </div>
      </td>
      <td><span class="audit-action-badge ${auditActionBadgeClass(log.action)}">${escapeHtml(log.action.replaceAll('_', ' '))}</span></td>
      <td>
        <span class="rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-bold text-slate-800 dark:bg-slate-800 dark:text-slate-200">${escapeHtml(log.entityType)}</span>
        <small class="ml-1 font-mono text-[10px] text-slate-600 dark:text-slate-400">${escapeHtml(log.entityId ? log.entityId.slice(0, 10) : '')}</small>
      </td>
      <td>${formatAuditDetails(log.metadata)}</td>
      <td>
        <button data-delete-audit="${escapeHtml(log.id)}" class="rounded-lg bg-rose-50 px-2.5 py-1 text-[11px] font-bold text-rose-600 transition hover:bg-rose-100 dark:bg-rose-950/40 dark:text-rose-400 dark:hover:bg-rose-900/60">Delete</button>
      </td>
    </tr>
  `).join('');

  if (pagination) {
    pagination.classList.remove('hidden');
    pagination.classList.add('flex');
  }
  if (summary) summary.textContent = `Showing ${startIndex + 1}–${endIndex} of ${total} event${total === 1 ? '' : 's'}`;
  if (controls) {
    const baseBtn = 'inline-flex h-8 min-w-[32px] items-center justify-center rounded-lg border px-2.5 text-xs font-bold transition';
    const inactiveBtn = 'border-slate-200 bg-white text-slate-700 hover:border-indigo-300 hover:text-indigo-600 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:border-indigo-500 dark:hover:text-indigo-300';
    const activeBtn = 'border-indigo-600 bg-indigo-600 text-white shadow-sm';
    const disabledBtn = 'disabled:cursor-not-allowed disabled:opacity-45';
    const pages = auditPageNumbers(state.auditPage, totalPages);

    controls.innerHTML = [
      `<button type="button" data-audit-page="${state.auditPage - 1}" ${state.auditPage <= 1 ? 'disabled' : ''} class="${baseBtn} ${inactiveBtn} ${disabledBtn}">Prev</button>`,
      ...pages.map((item) => item === '...'
        ? '<span class="px-1.5 text-xs font-bold text-slate-600 dark:text-slate-400">…</span>'
        : `<button type="button" data-audit-page="${item}" ${item === state.auditPage ? 'aria-current="page"' : ''} class="${baseBtn} ${item === state.auditPage ? activeBtn : inactiveBtn}">${item}</button>`),
      `<button type="button" data-audit-page="${state.auditPage + 1}" ${state.auditPage >= totalPages ? 'disabled' : ''} class="${baseBtn} ${inactiveBtn} ${disabledBtn}">Next</button>`
    ].join('');
  }
}

async function deleteAuditLog(id) {
  if (!id) return;
  try {
    await api(`/api/audit-logs/${id}`, { method: 'DELETE' });
    state.auditLogs = state.auditLogs.filter((log) => log.id !== id);
    renderAudit();
    showToast('Audit log deleted.', 'success');
  } catch (error) {
    showToast(error.message, 'error');
  }
}

let activeConfirmResolver = null;

function openActionDialog({
  eyebrow = 'Confirm action',
  title = 'Confirm',
  message = '',
  showInput = false,
  inputLabel = 'Details',
  placeholder = '',
  defaultValue = '',
  confirmText = 'Confirm',
  cancelText = 'Cancel',
  danger = false
} = {}) {
  const modal = $('#action-confirm-modal');
  const form = $('#confirm-modal-form');
  const inputWrap = $('#confirm-modal-input-wrap');
  const input = $('#confirm-modal-input');
  const submitBtn = $('#confirm-modal-submit');
  const cancelBtn = $('#confirm-modal-cancel');
  if (!modal || !form || !submitBtn) {
    if (showInput) return Promise.resolve(window.prompt(message, defaultValue));
    return Promise.resolve(window.confirm(message));
  }

  if (activeConfirmResolver) {
    activeConfirmResolver(showInput ? null : false);
    activeConfirmResolver = null;
  }

  if ($('#confirm-modal-eyebrow')) $('#confirm-modal-eyebrow').textContent = eyebrow;
  if ($('#confirm-modal-title')) $('#confirm-modal-title').textContent = title;
  if ($('#confirm-modal-message')) $('#confirm-modal-message').textContent = message;
  if ($('#confirm-modal-label')) $('#confirm-modal-label').textContent = inputLabel;
  if (cancelBtn) cancelBtn.textContent = cancelText;
  submitBtn.textContent = confirmText;
  submitBtn.classList.toggle('!bg-rose-600', Boolean(danger));
  submitBtn.classList.toggle('hover:!bg-rose-700', Boolean(danger));

  if (inputWrap && input) {
    inputWrap.classList.toggle('hidden', !showInput);
    input.placeholder = placeholder;
    input.value = defaultValue;
  }

  return new Promise((resolve) => {
    const finish = (confirmed) => {
      if (typeof modal.close === 'function') {
        if (modal.open) modal.close();
      } else {
        modal.removeAttribute('open');
      }
      activeConfirmResolver = null;
      if (showInput) {
        resolve(confirmed ? String(input?.value ?? '') : null);
      } else {
        resolve(Boolean(confirmed));
      }
    };

    activeConfirmResolver = (val) => {
      if (typeof modal.close === 'function') {
        if (modal.open) modal.close();
      } else {
        modal.removeAttribute('open');
      }
      resolve(val);
    };

    form.onsubmit = (event) => {
      event.preventDefault();
      finish(true);
    };
    if (cancelBtn) cancelBtn.onclick = () => finish(false);
    if ($('#confirm-modal-close')) $('#confirm-modal-close').onclick = () => finish(false);
    modal.oncancel = (event) => {
      event.preventDefault();
      finish(false);
    };
    modal.onclick = (event) => {
      if (event.target === modal) finish(false);
    };

    if (typeof modal.showModal === 'function') {
      if (!modal.open) modal.showModal();
    } else {
      modal.setAttribute('open', '');
    }

    requestAnimationFrame(() => {
      if (showInput && input) {
        input.focus();
        input.setSelectionRange(input.value.length, input.value.length);
      } else {
        submitBtn.focus();
      }
    });
  });
}

async function clearAllAuditLogs() {
  if (!state.auditLogs.length) return showToast('No audit logs to clear.', 'info');
  const confirmed = await openActionDialog({
    eyebrow: 'Audit log',
    title: 'Clear all audit logs?',
    message: 'This will permanently remove all recorded audit log events. This action cannot be undone.',
    showInput: false,
    confirmText: 'Clear all logs',
    danger: true
  });
  if (!confirmed) return;
  try {
    await api('/api/audit-logs', { method: 'DELETE' });
    state.auditLogs = [];
    state.auditPage = 1;
    renderAudit();
    showToast('All audit logs cleared.', 'success');
  } catch (error) {
    showToast(error.message, 'error');
  }
}

async function refreshAudit() {
  if (state.user?.role !== 'admin') return;
  const result = await api('/api/audit-logs');
  state.auditLogs = result.logs || [];
  renderAudit();
}

function displayConflictError(error) {
  let message = error.message;
  if (error.data?.conflicts?.length) {
    const names = error.data.conflicts.map((item) => `${item.user.name}: ${item.meetings.map((meeting) => meeting.title).join(', ')}`).join(' | ');
    message += ` ${names}`;
  }
  return message;
}

async function submitMeeting(form) {
  const data = Object.fromEntries(new FormData(form).entries());
  const selected = $$('input[name="participantIds"]:checked').map((input) => input.value);
  const allEmployees = state.users.filter((user) => user.role === 'employee' && user.active !== false).every((user) => selected.includes(user.id));
  data.participantIds = selected;
  data.allEmployees = allEmployees;
  data.allowConflicts = Boolean(form.querySelector('[name="allowConflicts"]')?.checked);
  data.durationMinutes = Number(data.durationMinutes || 60);
  try {
    const result = await api('/api/meetings', { method: 'POST', body: JSON.stringify(data) });
    form.reset();
    populateTimezoneSelects(state.user.timezone);
    setDefaultMeetingDate();
    participantOptions();
    setFormMessage('#meeting-form-message', '', true);
    closeScheduleModal();
    if (result?.meeting?.startAt) {
      const key = dateKeyInTimezone(result.meeting.startAt);
      if (key) {
        state.calendarMonth = key.slice(0, 7);
        state.calendarSelectedDate = key;
      }
    }
    showToast(`“${data.title}” is now on the calendar.`, 'success');
    await loadWorkspace();
  } catch (error) {
    setFormMessage('#meeting-form-message', displayConflictError(error));
    showToast(displayConflictError(error), 'error');
  }
}

async function submitMeetingRequest(form) {
  const data = Object.fromEntries(new FormData(form).entries());
  const selected = $$('input[name="requestParticipantIds"]:checked').map((input) => input.value);
  const otherEmployees = state.users.filter((user) => user.active !== false && String(user.id) !== String(state.user?.id));
  data.participantIds = selected;
  data.allEmployees = otherEmployees.length > 0 && otherEmployees.every((user) => selected.includes(user.id));
  data.durationMinutes = Number(data.durationMinutes || 60);
  try {
    await api('/api/meeting-requests', { method: 'POST', body: JSON.stringify(data) });
    form.reset();
    populateTimezoneSelects(state.user.timezone);
    setDefaultRequestDate();
    requestParticipantOptions();
    setFormMessage('#meeting-request-form-message', '', true);
    closeRequestModal();
    showToast('Meeting request sent to the admin approval queue.', 'success');
    await loadWorkspace();
  } catch (error) {
    setFormMessage('#meeting-request-form-message', displayConflictError(error));
    showToast(displayConflictError(error), 'error');
  }
}

function setDefaultMeetingDate() {
  const input = $('#meeting-form input[name="startLocal"]');
  if (!input || input.value) return;
  const date = new Date(Date.now() + 60 * 60 * 1000);
  const pad = (value) => String(value).padStart(2, '0');
  input.value = `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function setDefaultRequestDate() {
  const input = $('#meeting-request-form input[name="startLocal"]');
  if (!input || input.value) return;
  const date = new Date(Date.now() + 24 * 60 * 60 * 1000);
  const pad = (value) => String(value).padStart(2, '0');
  input.value = `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}`;
}

async function updateAttendance(meetingId, status, userId = state.user.id) {
  let reason = '';
  if (status === 'absent' || status === 'busy') {
    reason = await openActionDialog({
      eyebrow: 'Attendance response',
      title: 'Confirm absence',
      message: 'Please provide a reason why you cannot attend (e.g. attending another conflicting meeting).',
      showInput: true,
      inputLabel: 'Reason (optional)',
      placeholder: 'Enter your reason...',
      defaultValue: '',
      confirmText: 'Submit response',
      danger: true
    });
    if (reason === null) return;
  }
  try {
    const result = await api(`/api/meetings/${meetingId}/participants/${userId}/status`, { method: 'PATCH', body: JSON.stringify({ status, reason: reason || '' }) });
    const index = state.meetings.findIndex((meeting) => meeting.id === meetingId);
    if (index >= 0) state.meetings[index] = result.meeting;
    await reloadAnalyticsAndRender();
    showToast(`Attendance marked ${status}.`, 'success');
  } catch (error) {
    showToast(displayConflictError(error), 'error');
  }
}

async function updateMeetingStatus(meetingId, status) {
  let reason = '';
  let summary;
  if (status === 'cancelled') {
    reason = await openActionDialog({
      eyebrow: 'Cancel meeting',
      title: 'Cancel this meeting?',
      message: 'Participants will see this cancellation reason on the schedule.',
      showInput: true,
      inputLabel: 'Cancellation reason (optional)',
      placeholder: 'Cancelled by administrator',
      defaultValue: 'Cancelled by administrator',
      confirmText: 'Cancel meeting',
      danger: true
    });
    if (reason === null) return;
  }
  if (status === 'completed') {
    summary = await openActionDialog({
      eyebrow: 'Complete meeting',
      title: 'Mark meeting completed',
      message: 'Add the meeting summary or key decisions for participants (optional).',
      showInput: true,
      inputLabel: 'Meeting summary',
      placeholder: 'Key decisions, outcomes, or next steps...',
      defaultValue: '',
      confirmText: 'Complete & save'
    });
    if (summary === null) return;
  }
  try {
    const result = await api(`/api/meetings/${meetingId}/status`, { method: 'PATCH', body: JSON.stringify({ status, reason, ...(status === 'completed' ? { summary: summary || '' } : {}) }) });
    const index = state.meetings.findIndex((meeting) => meeting.id === meetingId);
    if (index >= 0) state.meetings[index] = result.meeting;
    await reloadAnalyticsAndRender();
    showToast(`Meeting marked ${status}.`, 'success');
  } catch (error) {
    showToast(error.message, 'error');
  }
}

async function runAutomation() {
  try {
    const result = await api('/api/automation/run', { method: 'POST' });
    showToast(result.message, 'success');
    await loadWorkspace();
    await refreshAudit();
  } catch (error) {
    showToast(error.message, 'error');
  }
}

async function updateParticipantAdmin(meetingId, userId, status) {
  try {
    await api(`/api/meetings/${meetingId}/participants/${userId}/status`, { method: 'PATCH', body: JSON.stringify({ status }) });
    showToast('Participant status updated.', 'success');
    await loadWorkspace();
    await refreshAudit();
  } catch (error) {
    showToast(displayConflictError(error), 'error');
  }
}

async function approveMeetingRequest(requestId) {
  const input = document.querySelector(`[data-request-room="${CSS.escape(requestId)}"]`);
  const allowConflictsInput = document.querySelector(`[data-request-allow-conflicts="${CSS.escape(requestId)}"]`);
  const room = String(input?.value || '').trim();
  const allowConflicts = Boolean(allowConflictsInput?.checked);
  if (!room) return showToast('Enter a meeting room before approving.', 'error');
  try {
    await api(`/api/meeting-requests/${requestId}/approve`, { method: 'PATCH', body: JSON.stringify({ room, allowConflicts }) });
    showToast('Request approved and meeting created.', 'success');
    await reloadAnalyticsAndRender();
    await refreshAudit();
  } catch (error) {
    showToast(displayConflictError(error), 'error');
  }
}

async function rejectMeetingRequest(requestId) {
  const reason = await openActionDialog({
    eyebrow: 'Approval queue',
    title: 'Reject meeting request?',
    message: 'Provide a reason why this meeting request is being rejected.',
    showInput: true,
    inputLabel: 'Rejection reason',
    placeholder: 'Not approved by administrator',
    defaultValue: 'Not approved by administrator',
    confirmText: 'Reject request',
    danger: true
  });
  if (reason === null) return;
  try {
    await api(`/api/meeting-requests/${requestId}/reject`, { method: 'PATCH', body: JSON.stringify({ reason }) });
    showToast('Meeting request rejected.', 'success');
    await reloadAnalyticsAndRender();
    await refreshAudit();
  } catch (error) {
    showToast(error.message, 'error');
  }
}

async function saveRating(userId, overrideRating = null) {
  const input = $(`[data-rating-id="${CSS.escape(userId)}"]`);
  const rating = overrideRating !== null ? Number(overrideRating) : Number(input?.value);
  if (!Number.isFinite(rating) || rating < 0 || rating > 5) return showToast('Rating must be between 0 and 5.', 'error');
  try {
    const result = await api(`/api/users/${userId}`, { method: 'PATCH', body: JSON.stringify({ performanceRating: rating }) });
    const index = state.users.findIndex((user) => user.id === userId);
    if (index >= 0) state.users[index] = result.user;
    if (state.user?.id === userId) state.user = result.user;
    await reloadAnalyticsAndRender();
    await refreshAudit();
    showToast('Performance rating saved.', 'success');
  } catch (error) {
    showToast(error.message, 'error');
  }
}

async function reloadAnalyticsAndRender() {
  const [meetingsResult, analyticsResult, usersResult, requestResult] = await Promise.all([
    api('/api/meetings'),
    api('/api/analytics'),
    api('/api/users'),
    api('/api/meeting-requests')
  ]);
  state.meetings = meetingsResult.meetings || [];
  state.analytics = analyticsResult;
  state.users = usersResult.users || [];
  state.meetingRequests = requestResult.meetingRequests || [];
  const scheduledCount = state.meetings.filter((meeting) => meeting.status === 'scheduled').length;
  const pendingCount = state.user?.role === 'admin' ? state.meetingRequests.filter((r) => r.status === 'pending').length : 0;
  $('#nav-meeting-count').textContent = pendingCount > 0 ? `${scheduledCount} (${pendingCount} req)` : (scheduledCount || '');
  renderAll();
}

async function downloadEndpoint(endpoint, filename) {
  try {
    const response = await fetch(endpoint, { headers: { Authorization: `Bearer ${state.token}` } });
    if (!response.ok) {
      const data = await response.json().catch(() => ({}));
      throw new Error(data.message || 'Download failed.');
    }
    const blob = await response.blob();
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = filename;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    URL.revokeObjectURL(url);
    showToast('Export downloaded.', 'success');
  } catch (error) {
    showToast(error.message, 'error');
  }
}

function openScheduleModal() {
  if (state.user?.role !== 'admin') return;
  const modal = $('#schedule-meeting-modal');
  if (!modal) return;
  setFormMessage('#meeting-form-message', '');
  setDefaultMeetingDate();
  if (typeof modal.showModal === 'function') {
    if (!modal.open) modal.showModal();
  } else {
    modal.setAttribute('open', '');
  }
}

function closeScheduleModal() {
  const modal = $('#schedule-meeting-modal');
  if (!modal) return;
  if (typeof modal.close === 'function') {
    if (modal.open) modal.close();
  } else {
    modal.removeAttribute('open');
  }
}

function openRequestModal() {
  if (state.user?.role === 'admin') return;
  const modal = $('#request-meeting-modal');
  if (!modal) return;
  setFormMessage('#meeting-request-form-message', '');
  setDefaultRequestDate();
  if (typeof modal.showModal === 'function') {
    if (!modal.open) modal.showModal();
  } else {
    modal.setAttribute('open', '');
  }
}

function closeRequestModal() {
  const modal = $('#request-meeting-modal');
  if (!modal) return;
  if (typeof modal.close === 'function') {
    if (modal.open) modal.close();
  } else {
    modal.removeAttribute('open');
  }
}

function bindEvents() {
  $$('.demo-credential-fill').forEach((button) => button.addEventListener('click', () => {
    const email = button.dataset.email;
    const password = button.dataset.password;
    const emailInput = $('#login-email');
    const passwordInput = $('#login-password');
    if (emailInput) emailInput.value = email;
    if (passwordInput) passwordInput.value = password;
    showToast(`Filled ${email} demo credentials.`, 'info');
  }));

  $$('.auth-tab').forEach((tab) => tab.addEventListener('click', () => {
    const isLogin = tab.dataset.authTab === 'login';
    $$('.auth-tab').forEach((item) => item.classList.toggle('active', item === tab));
    $('#login-panel').classList.toggle('hidden', !isLogin);
    $('#register-panel').classList.toggle('hidden', isLogin);
  }));

  $('#login-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    setFormMessage('#login-message', '');
    const data = Object.fromEntries(new FormData(event.currentTarget).entries());
    try { await loginUser(data.email, data.password); showToast('Signed in successfully.', 'success'); } catch (error) { setFormMessage('#login-message', error.message); }
  });

  $('#register-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    setFormMessage('#register-message', '');
    try { await registerUser(event.currentTarget); } catch (error) { setFormMessage('#register-message', error.message); }
  });

  $$('.password-eye').forEach((button) => button.addEventListener('click', () => {
    const input = $(`#${button.dataset.target}`);
    input.type = input.type === 'password' ? 'text' : 'password';
    button.textContent = input.type === 'password' ? '◉' : '○';
  }));

  const toggleSidebar = (open) => {
    const sidebar = $('#sidebar');
    const backdrop = $('#sidebar-backdrop');
    const shouldOpen = open !== undefined ? open : !sidebar?.classList.contains('open');
    if (sidebar) sidebar.classList.toggle('open', shouldOpen);
    if (backdrop) backdrop.classList.toggle('open', shouldOpen);
  };

  const signOut = () => {
    toggleSidebar(false);
    closeScheduleModal();
    closeRequestModal();
    try { $('#profile-popover')?.hidePopover?.(); } catch (_) { /* ignore if not open */ }
    state.token = '';
    state.user = null;
    localStorage.removeItem('meetly_token');
    showAuth();
    showToast('You have been signed out.');
  };

  ['#theme-toggle', '#auth-theme-toggle'].forEach((selector) => $(selector)?.addEventListener('click', () => setTheme(!document.documentElement.classList.contains('dark'))));
  $('#logout-button').addEventListener('click', signOut);
  $('#profile-logout-button')?.addEventListener('click', signOut);
  $('#profile-view-full-btn')?.addEventListener('click', () => {
    try { $('#profile-popover')?.hidePopover?.(); } catch (_) { /* ignore */ }
    if (state.user?.id) openEmployeeProfile(state.user.id, state.page === 'employee-profile' ? state.profileBackPage : state.page);
  });
  $('#dashboard-quick-schedule')?.addEventListener('click', () => {
    showPage('meetings');
    openScheduleModal();
  });
  $('#dashboard-quick-request')?.addEventListener('click', () => {
    showPage('meetings');
    openRequestModal();
  });
  $('#attendance-bars')?.addEventListener('click', (event) => {
    const target = event.target.closest('[data-open-employee-profile]');
    if (target && state.user?.role === 'admin') {
      openEmployeeProfile(target.dataset.openEmployeeProfile, 'dashboard');
    }
  });
  const jumpToMeetingById = (meetingId) => {
    const meeting = state.meetings.find((m) => m.id === meetingId);
    showPage('meetings');
    if (meeting) {
      const key = dateKeyInTimezone(meeting.startAt);
      if (key) {
        state.calendarMonth = key.slice(0, 7);
        state.calendarSelectedDate = key;
      }
      renderMeetings();
      setTimeout(() => {
        const card = $(`[data-meeting-id="${meetingId}"]`)?.closest('.meeting-card');
        card?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }, 60);
    }
  };
  $('#upcoming-list')?.addEventListener('click', (event) => {
    const row = event.target.closest('[data-upcoming-meeting]');
    if (row) jumpToMeetingById(row.dataset.upcomingMeeting);
  });

  $('#sidebar-toggle')?.addEventListener('click', (e) => {
    e.stopPropagation();
    toggleSidebar();
  });
  $('#sidebar-close')?.addEventListener('click', () => toggleSidebar(false));
  $('#sidebar-backdrop')?.addEventListener('click', () => toggleSidebar(false));
  $('#user-profile-btn')?.addEventListener('click', () => {
    $('#notification-popover')?.classList.add('hidden');
    renderUserProfile();
  });

  $('#notification-button')?.addEventListener('click', (event) => {
    event.stopPropagation();
    try { $('#profile-popover')?.hidePopover?.(); } catch (_) { /* ignore */ }
    $('#notification-popover')?.classList.toggle('hidden');
  });
  document.addEventListener('click', (event) => {
    if (!event.target.closest('#notification-button') && !event.target.closest('#notification-popover')) {
      $('#notification-popover')?.classList.add('hidden');
    }
  });
  $('#mark-all-read-btn')?.addEventListener('click', markAllNotificationsRead);
  $('#notification-list')?.addEventListener('click', (event) => {
    const item = event.target.closest('[data-notif-id]');
    if (!item) return;
    const id = item.dataset.notifId;
    const notif = state.notifications.find((n) => n.id === id);
    if (notif) {
      handleNotificationClick(notif);
    } else {
      markNotificationRead(id);
      showPage(item.dataset.linkPage || 'meetings');
      $('#notification-popover')?.classList.add('hidden');
    }
  });

  $$('.nav-item').forEach((button) => button.addEventListener('click', () => {
    showPage(button.dataset.page);
    toggleSidebar(false);
  }));
  $$('[data-page-jump]').forEach((button) => button.addEventListener('click', () => {
    showPage(button.dataset.pageJump);
    toggleSidebar(false);
  }));

  $('#meeting-search')?.addEventListener('input', renderMeetings);
  $('#meeting-status-filter').addEventListener('change', renderMeetings);
  $('#meetings-view-toggle')?.addEventListener('click', (event) => {
    const button = event.target.closest('[data-meetings-view]');
    if (!button) return;
    state.meetingsView = button.dataset.meetingsView === 'list' ? 'list' : 'calendar';
    $$('#meetings-view-toggle [data-meetings-view]').forEach((item) => item.classList.toggle('active', item === button));
    renderMeetings();
  });
  $('#employee-search').addEventListener('input', renderEmployees);
  $('#open-schedule-modal')?.addEventListener('click', openScheduleModal);
  $('#close-schedule-modal')?.addEventListener('click', closeScheduleModal);
  $('#schedule-meeting-modal')?.addEventListener('click', (event) => {
    if (event.target === event.currentTarget) closeScheduleModal();
  });
  $('#open-request-modal')?.addEventListener('click', openRequestModal);
  $('#close-request-modal')?.addEventListener('click', closeRequestModal);
  $('#request-meeting-modal')?.addEventListener('click', (event) => {
    if (event.target === event.currentTarget) closeRequestModal();
  });
  $('#meeting-form').addEventListener('submit', (event) => { event.preventDefault(); submitMeeting(event.currentTarget); });
  $('#meeting-request-form').addEventListener('submit', (event) => { event.preventDefault(); submitMeetingRequest(event.currentTarget); });
  $('#select-everyone').addEventListener('click', () => $$('input[name="participantIds"]').forEach((input) => { input.checked = true; input.closest('.participant-option').classList.add('selected'); }));
  $('#clear-participants').addEventListener('click', () => $$('input[name="participantIds"]').forEach((input) => { input.checked = false; input.closest('.participant-option').classList.remove('selected'); }));
  $('#request-select-everyone').addEventListener('click', () => $$('input[name="requestParticipantIds"]').forEach((input) => { input.checked = true; input.closest('.participant-option').classList.add('selected'); }));
  $('#request-clear-participants').addEventListener('click', () => $$('input[name="requestParticipantIds"]').forEach((input) => { input.checked = false; input.closest('.participant-option').classList.remove('selected'); }));
  $('#export-excel').addEventListener('click', () => downloadEndpoint('/api/export/meetings.xlsx', 'corporate-meetings.xlsx'));
  $('#run-automation').addEventListener('click', runAutomation);

  $('#meetings-list').addEventListener('click', (event) => {
    const nav = event.target.closest('[data-cal-nav]');
    if (nav) {
      state.calendarMonth = shiftMonthKey(state.calendarMonth || dateKeyInTimezone(new Date()).slice(0, 7), Number(nav.dataset.calNav));
      state.calendarSelectedDate = '';
      renderMeetings();
      return;
    }
    if (event.target.closest('[data-cal-today]')) {
      const todayKey = dateKeyInTimezone(new Date());
      state.calendarMonth = todayKey.slice(0, 7);
      state.calendarSelectedDate = todayKey;
      renderMeetings();
      return;
    }
    const monthBtn = event.target.closest('[data-cal-month]');
    if (monthBtn) {
      state.calendarMonth = monthBtn.dataset.calMonth;
      state.calendarSelectedDate = '';
      renderMeetings();
      return;
    }
    const dayCell = event.target.closest('[data-cal-date]');
    if (dayCell) {
      const clickedMeetingId = event.target.closest('[data-cal-meeting-id]')?.dataset.calMeetingId || '';
      const dateKey = dayCell.dataset.calDate;
      state.calendarMonth = dateKey.slice(0, 7);
      state.calendarSelectedDate = dateKey;
      renderMeetings();
      if (clickedMeetingId) {
        const card = $(`[data-meeting-id="${clickedMeetingId}"]`)?.closest('.meeting-card');
        card?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      }
      return;
    }
    if (event.target.closest('[data-cal-picker-open]')) {
      openCalPickerModal();
      return;
    }
    const response = event.target.closest('[data-attendance-status]');
    if (response) updateAttendance(response.dataset.meetingId, response.dataset.attendanceStatus);
    const action = event.target.closest('[data-meeting-action]');
    if (action) updateMeetingStatus(action.dataset.meetingId, action.dataset.meetingAction === 'complete' ? 'completed' : 'cancelled');
  });
  $('#meetings-list').addEventListener('change', (event) => {
    const select = event.target.closest('[data-participant-id]');
    if (select) updateParticipantAdmin(select.dataset.meetingId, select.dataset.participantId, select.value);
  });
  $('#cal-picker-prev')?.addEventListener('click', () => {
    state.pickerMode = 'days';
    state.pickerMonth = shiftMonthKey(state.pickerMonth || dateKeyInTimezone(new Date()).slice(0, 7), -1);
    renderCalPicker();
  });
  $('#cal-picker-next')?.addEventListener('click', () => {
    state.pickerMode = 'days';
    state.pickerMonth = shiftMonthKey(state.pickerMonth || dateKeyInTimezone(new Date()).slice(0, 7), 1);
    renderCalPicker();
  });
  $('#cal-picker-year-btn')?.addEventListener('click', () => {
    state.pickerMode = state.pickerMode === 'years' ? 'days' : 'years';
    renderCalPicker();
  });
  $('#cal-picker-month-btn')?.addEventListener('click', () => {
    state.pickerMode = state.pickerMode === 'years' ? 'days' : 'years';
    renderCalPicker();
  });
  $('#cal-picker-body')?.addEventListener('click', (event) => {
    const dayBtn = event.target.closest('[data-picker-day]');
    if (dayBtn) {
      state.pickerDate = dayBtn.dataset.pickerDay;
      state.pickerMonth = state.pickerDate.slice(0, 7);
      renderCalPicker();
      return;
    }
    const yearBtn = event.target.closest('[data-picker-year]');
    if (yearBtn) {
      const nextYear = yearBtn.dataset.pickerYear;
      const monthPart = (state.pickerMonth || dateKeyInTimezone(new Date()).slice(0, 7)).slice(5, 7);
      const dayPart = (state.pickerDate || dateKeyInTimezone(new Date())).slice(8, 10);
      const maxDay = new Date(Date.UTC(Number(nextYear), Number(monthPart), 0)).getUTCDate();
      state.pickerMonth = `${nextYear}-${monthPart}`;
      state.pickerDate = `${nextYear}-${monthPart}-${String(Math.min(Number(dayPart), maxDay)).padStart(2, '0')}`;
      state.pickerMode = 'days';
      renderCalPicker();
    }
  });
  $('#cal-picker-clear')?.addEventListener('click', () => {
    const todayKey = dateKeyInTimezone(new Date());
    state.pickerDate = todayKey;
    state.pickerMonth = todayKey.slice(0, 7);
    state.pickerMode = 'days';
    renderCalPicker();
  });
  $('#cal-picker-cancel')?.addEventListener('click', closeCalPickerModal);
  $('#cal-picker-ok')?.addEventListener('click', () => {
    const picked = state.pickerDate || dateKeyInTimezone(new Date());
    state.calendarMonth = picked.slice(0, 7);
    state.calendarSelectedDate = picked;
    closeCalPickerModal();
    renderMeetings();
  });
  $('#cal-picker-modal')?.addEventListener('click', (event) => {
    if (event.target === event.currentTarget) closeCalPickerModal();
  });
  $('#pending-requests-list').addEventListener('click', (event) => {
    const approve = event.target.closest('[data-approve-request]');
    if (approve) approveMeetingRequest(approve.dataset.approveRequest);
    const reject = event.target.closest('[data-reject-request]');
    if (reject) rejectMeetingRequest(reject.dataset.rejectRequest);
  });
  $('#my-requests-list').addEventListener('click', (event) => {
    const jump = event.target.closest('[data-page-jump]');
    if (jump) showPage(jump.dataset.pageJump);
  });
  $('#employees-table').addEventListener('click', (event) => {
    const button = event.target.closest('[data-save-rating]');
    if (button) {
      event.stopPropagation();
      saveRating(button.dataset.saveRating);
      return;
    }
    if (event.target.closest('[data-no-row-nav]')) return;
    const rowOrBtn = event.target.closest('[data-open-employee-profile]');
    if (rowOrBtn) openEmployeeProfile(rowOrBtn.dataset.openEmployeeProfile, 'employees');
  });
  $('#employee-profile-back')?.addEventListener('click', () => {
    const target = state.user?.role === 'admin' ? (state.profileBackPage || 'employees') : 'dashboard';
    showPage(target);
  });
  $('#employee-profile-tabs')?.addEventListener('click', (event) => {
    const tabBtn = event.target.closest('[data-emp-tab]');
    if (!tabBtn) return;
    state.employeeProfileTab = tabBtn.dataset.empTab;
    renderEmployeeProfile();
  });
  $('#employee-profile-tab-content')?.addEventListener('click', (event) => {
    const meetingBtn = event.target.closest('[data-upcoming-meeting]');
    if (meetingBtn) jumpToMeetingById(meetingBtn.dataset.upcomingMeeting);
  });
  $('#emp-prof-save-rating')?.addEventListener('click', () => {
    if (state.selectedEmployeeId) saveRating(state.selectedEmployeeId, $('#emp-prof-rating-input')?.value);
  });
  $('#audit-table')?.addEventListener('click', (event) => {
    const deleteBtn = event.target.closest('[data-delete-audit]');
    if (deleteBtn) deleteAuditLog(deleteBtn.dataset.deleteAudit);
  });
  $('#audit-search')?.addEventListener('input', () => { state.auditPage = 1; renderAudit(); });
  $('#audit-action-filter')?.addEventListener('change', () => { state.auditPage = 1; renderAudit(); });
  $('#audit-entity-filter')?.addEventListener('change', () => { state.auditPage = 1; renderAudit(); });
  $('#audit-reset-filters')?.addEventListener('click', () => {
    if ($('#audit-search')) $('#audit-search').value = '';
    if ($('#audit-action-filter')) $('#audit-action-filter').value = '';
    if ($('#audit-entity-filter')) $('#audit-entity-filter').value = '';
    state.auditPage = 1;
    renderAudit();
  });
  $('#clear-audit-btn')?.addEventListener('click', clearAllAuditLogs);
  $('#audit-page-controls')?.addEventListener('click', (event) => {
    const button = event.target.closest('[data-audit-page]');
    if (!button || button.disabled) return;
    const nextPage = Number(button.dataset.auditPage);
    if (!Number.isFinite(nextPage)) return;
    state.auditPage = nextPage;
    renderAudit();
    $('#page-audit .panel')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  });
  $('#audit-page-size')?.addEventListener('change', (event) => {
    state.auditPageSize = Number(event.target.value) || 10;
    state.auditPage = 1;
    renderAudit();
  });

  let chartResizeTimer = null;
  window.addEventListener('resize', () => {
    clearTimeout(chartResizeTimer);
    chartResizeTimer = setTimeout(() => {
      if (state.statusChart && state.analytics?.statusCounts) {
        const nextPos = window.innerWidth < 520 ? 'bottom' : 'right';
        if (state.statusChart.options.plugins.legend.position !== nextPos) {
          renderStatusChart(state.analytics.statusCounts);
        }
      }
    }, 150);
  });
}

setInterval(updateClock, 1000);
setInterval(refreshDatabaseStatus, 15000);

(async function init() {
  initTheme();
  populateTimezoneSelects();
  bindEvents();
  setDefaultMeetingDate();
  setDefaultRequestDate();
  await refreshDatabaseStatus();
  await tryRestoreSession();
  if (state.user?.role === 'admin') {
    participantOptions();
    try { await refreshAudit(); } catch (_) { /* no-op during first render */ }
  }
})();
