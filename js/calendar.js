// לוח שנה בלשונית "היסטוריה": חודש אחד בכל פעם, עם חצים (או החלקה) בין חודשים.
// יום שבו התאמנת מסומן בעיגול צבוע: ירוק = אימון רגיל, תכלת = אימון קל.
// לחיצה על יום פותחת את האימון שעשית בו.
import { getSessionsByDate, dateKey } from './storage.js';
import { esc, icon, iconChip, longDate, fmtDuration, countLabel, choiceDialog } from './ui.js';

const WEEKDAYS = ['א׳', 'ב׳', 'ג׳', 'ד׳', 'ה׳', 'ו׳', 'ש׳'];

// החודש שמוצג. נשמר כל עוד האפליקציה פתוחה (חוזרים מאימון - אותו חודש)
let shown = null;

// מאיפה נכנסו לאימון: מהלוח או מרשימת האימונים - כדי ש"חזרה" תחזיר לאותו מקום
export function cameFromCalendar() {
  try { return sessionStorage.getItem('history-from') === 'calendar'; } catch { return false; }
}
export function setCameFrom(where) {
  try { sessionStorage.setItem('history-from', where); } catch { /* אין אחסון - לא נורא */ }
}

const sessionHref = (s) => `#/history/${encodeURIComponent(s.planId)}/${s.id}`;

export function renderCalendar(container) {
  const el = document.createElement('div');
  container.replaceChildren(el);
  if (!shown) {
    const now = new Date();
    shown = { y: now.getFullYear(), m: now.getMonth() };
  }

  // כל האימונים, מקובצים לפי תאריך: { "2026-12-03": [אימון, ...] }
  const byDay = {};
  for (const s of getSessionsByDate()) (byDay[dateKey(s.date)] ||= []).push(s);

  const move = (delta) => {
    const d = new Date(shown.y, shown.m + delta, 1);
    shown = { y: d.getFullYear(), m: d.getMonth() };
    draw();
  };

  function draw() {
    const first = new Date(shown.y, shown.m, 1);
    const daysInMonth = new Date(shown.y, shown.m + 1, 0).getDate();
    const todayKey = dateKey(new Date());
    const now = new Date();
    const isCurrentMonth = shown.y === now.getFullYear() && shown.m === now.getMonth();
    const title = first.toLocaleDateString('he-IL', { month: 'long', year: 'numeric' });

    // תאי הלוח: ריקים עד היום הראשון בחודש, ואז הימים
    const cells = [];
    for (let i = 0; i < first.getDay(); i++) cells.push('<span class="cal-cell"></span>');
    for (let d = 1; d <= daysInMonth; d++) {
      const key = dateKey(new Date(shown.y, shown.m, d));
      const sessions = byDay[key] || [];
      const cls = [
        'cal-cell', 'cal-day',
        sessions.length ? (sessions.every((s) => s.light) ? 'has-light' : 'has-workout') : '',
        key === todayKey ? 'is-today' : '',
        key > todayKey ? 'is-future' : '',
      ].join(' ');
      cells.push(sessions.length
        ? `<button class="${cls}" data-day="${key}" aria-label="${d} - ${countLabel(sessions.length, 'אימון אחד', 'אימונים')}">${d}</button>`
        : `<span class="${cls}">${d}</span>`);
    }

    // האימונים של החודש, מהחדש לישן
    const monthPrefix = `${shown.y}-${String(shown.m + 1).padStart(2, '0')}`;
    const monthSessions = Object.keys(byDay).filter((k) => k.startsWith(monthPrefix)).sort().reverse()
      .flatMap((k) => byDay[k].slice().reverse());

    el.innerHTML = `
      <div class="card cal-card">
        <div class="cal-head">
          <button class="cal-nav" data-month="-1" aria-label="החודש הקודם">${icon('chevron-right')}</button>
          <div class="cal-title">${title}</div>
          <button class="cal-nav" data-month="1" aria-label="החודש הבא">${icon('chevron-left')}</button>
        </div>
        <div class="cal-grid cal-weekdays">${WEEKDAYS.map((w) => `<span>${w}</span>`).join('')}</div>
        <div class="cal-grid">${cells.join('')}</div>
        <div class="cal-legend">
          <span><i class="dot dot-green"></i> אימון</span>
          <span><i class="dot dot-cyan"></i> אימון קל</span>
        </div>
      </div>

      ${isCurrentMonth ? '' : `<button class="btn btn-ghost btn-block" data-today>חזרה לחודש הנוכחי</button>`}

      <div class="section-head">${icon('calendar')}<h2>${monthSessions.length
        ? countLabel(monthSessions.length, 'אימון אחד', 'אימונים') + ' בחודש'
        : 'אין אימונים בחודש הזה'}</h2></div>
      ${monthSessions.map((s) => `
        <a class="card row-card" href="${sessionHref(s)}" data-from-calendar>
          ${s.light ? iconChip('feather', 'cyan') : iconChip('dumbbell', 'green')}
          <div class="grow">
            <div class="card-title">${esc(s.planName)}</div>
            <div class="label cal-session-info">${longDate(s.date)}${s.light ? ' · אימון קל' : ''}${s.duration != null ? ` · ${fmtDuration(s.duration)}` : ''}</div>
          </div>
          <span class="chevron">${icon('chevron-left')}</span>
        </a>`).join('')}
    `;
  }

  el.addEventListener('click', async (e) => {
    const nav = e.target.closest('[data-month]');
    if (nav) return move(Number(nav.dataset.month));

    if (e.target.closest('[data-today]')) {
      const now = new Date();
      shown = { y: now.getFullYear(), m: now.getMonth() };
      return draw();
    }

    if (e.target.closest('[data-from-calendar]')) setCameFrom('calendar');

    const day = e.target.closest('[data-day]');
    if (!day) return;
    const sessions = byDay[day.dataset.day];
    let chosen = sessions[0];
    // כמה אימונים באותו יום - בוחרים איזה לפתוח
    if (sessions.length > 1) {
      const id = await choiceDialog({
        title: longDate(sessions[0].date),
        message: 'באיזה אימון לצפות?',
        iconName: 'calendar',
        choices: sessions.map((s) => ({ id: s.id, text: `${s.planName}${s.light ? ' (קל)' : ''}`, style: 'secondary' })),
      });
      chosen = sessions.find((s) => s.id === id);
      if (!chosen) return;
    }
    setCameFrom('calendar');
    location.hash = sessionHref(chosen);
  });

  // החלקה ימינה / שמאלה מחליפה חודש (בעברית: החודש הבא "נכנס" משמאל)
  let startX = null;
  el.addEventListener('touchstart', (e) => { startX = e.touches[0].clientX; }, { passive: true });
  el.addEventListener('touchend', (e) => {
    if (startX === null) return;
    const dx = e.changedTouches[0].clientX - startX;
    startX = null;
    if (Math.abs(dx) > 60 && e.target.closest('.cal-card')) move(dx > 0 ? 1 : -1);
  }, { passive: true });

  draw();
}
