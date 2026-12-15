// עריכת אימון שכבר נשמר (#/history/<אימון>/<תאריך>/edit):
// שינוי משקל וחזרות, הוספה והסרה של סטים, מחיקת תרגיל או את כל האימון.
// כל שינוי נשמר מיד, וההיסטוריה (מגמות, השוואה לתכנון) מתעדכנת לבד.
import { getSession, deleteSession, save } from './storage.js';
import {
  esc, icon, iconChip, backLink, screenHead, emptyCard, longDate, fmtDuration, stepper, bindSteppers, confirmDialog,
  lightToggleCard, lightExerciseButton,
} from './ui.js';

// שעה מתוך תאריך: "18:30"
function clockTime(date) {
  const d = new Date(date);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

// משך האימון (בשניות) לפי שעת סיום "19:40", או null אם השעה לא הגיונית.
// שעה שלפני ההתחלה נחשבת ליום שאחרי (אימון שעבר את חצות) - אבל רק אם יוצא אימון של עד 6 שעות
function durationUntil(startDate, endTime) {
  const start = new Date(startDate);
  start.setSeconds(0, 0);
  const [h, m] = endTime.split(':').map(Number);
  const end = new Date(start);
  end.setHours(h, m);
  if (end < start) {
    end.setDate(end.getDate() + 1);
    if (end - start > 6 * 3600 * 1000) return null;
  }
  return Math.round((end - start) / 1000);
}

export function renderSessionEditor(root, planId, sessionId) {
  const listHref = `#/history/${encodeURIComponent(planId)}`;
  const session = getSession(sessionId);
  if (!session) {
    root.innerHTML = `${backLink(listHref, 'חזרה')}
      ${emptyCard('history', 'האימון לא נמצא', 'ייתכן שהוא נמחק.')}`;
    return;
  }

  const viewHref = `${listHref}/${sessionId}`;
  root.innerHTML = `
    ${backLink(viewHref, 'חזרה לאימון')}
    ${screenHead('עריכת אימון', `${longDate(session.date)} · ${esc(session.planName)}`, true)}
    <div class="card" id="duration-card">
      <div class="row-card">
        ${iconChip('timer', 'muted')}
        <div class="grow">
          <div class="label">משך האימון</div>
          <div class="card-title" id="duration-text"></div>
        </div>
        <button class="btn btn-danger btn-sm" data-action="delete-duration">${icon('trash-2')} מחק זמן</button>
      </div>
      <div class="time-row">
        <div>
          <div class="field-label">התחלה</div>
          <div class="time-start">${clockTime(session.date)}</div>
        </div>
        <label>
          <span class="field-label">שעת סיום</span>
          <input type="time" class="input time-input" id="end-time">
        </label>
      </div>
      <div class="time-error small" id="time-error" hidden></div>
    </div>
    ${lightToggleCard(!!session.light)}
    <div id="ex-list"></div>
    <div class="footer-actions">
      <a class="btn btn-primary btn-lg btn-block" href="${viewHref}">${icon('check')} סיום</a>
      <button class="btn btn-danger btn-block" data-action="delete-session">${icon('trash-2')} מחק את כל האימון</button>
    </div>
  `;

  const list = root.querySelector('#ex-list');

  function draw() {
    list.innerHTML = session.exercises.length
      ? session.exercises.map((ex, i) => `
        <section class="card ex ${session.light || ex.light ? 'is-light' : ''}" data-ex="${i}">
          <div class="row-card ex-head">
            ${iconChip('dumbbell', 'muted')}
            <div class="grow card-title">${esc(ex.name)}</div>
            ${lightExerciseButton(!!(session.light || ex.light), !!session.light)}
            <button class="btn btn-danger icon-btn" data-action="del-ex" aria-label="מחק תרגיל">${icon('trash-2')}</button>
          </div>
          <div class="set-grid set-head"><span>סט</span><span>משקל (ק״ג)</span><span>חזרות</span></div>
          ${ex.sets.map((s, j) => `
            <div class="set-grid set-row" data-set="${j}">
              <span class="set-num">${j + 1}</span>
              ${stepper({ field: 'weight', value: s.weight, step: 2.5, decimal: true })}
              ${stepper({ field: 'reps', value: s.reps })}
            </div>`).join('')}
          <div class="ex-actions">
            <button class="btn btn-ghost" data-action="remove-set" ${ex.sets.length <= 1 ? 'disabled' : ''}>${icon('minus')} הסר סט</button>
            <button class="btn btn-ghost" data-action="add-set">${icon('plus')} הוסף סט</button>
          </div>
        </section>`).join('')
      : emptyCard('dumbbell', 'אין תרגילים באימון הזה', 'אפשר למחוק את האימון עם הכפתור למטה.');
  }
  draw();

  // מאיזה תרגיל (ואיזה סט) הגיע האירוע
  const where = (el) => ({
    ex: session.exercises[Number(el.closest('.ex').dataset.ex)],
    i: Number(el.closest('.ex').dataset.ex),
    j: el.closest('.set-row') ? Number(el.closest('.set-row').dataset.set) : -1,
  });

  // משקל / חזרות
  bindSteppers(list, (stepperEl, value) => {
    const { ex, j } = where(stepperEl);
    ex.sets[j][stepperEl.dataset.field] = value;
    save();
  });

  list.addEventListener('click', async (e) => {
    const btn = e.target.closest('[data-action]');
    if (!btn) return;
    const { ex, i } = where(btn);

    if (btn.dataset.action === 'light-ex') {
      ex.light = !ex.light;
    }
    if (btn.dataset.action === 'add-set') {
      const last = ex.sets[ex.sets.length - 1];
      ex.sets.push({ weight: last.weight, reps: last.reps });
    }
    if (btn.dataset.action === 'remove-set' && ex.sets.length > 1) {
      ex.sets.pop();
    }
    if (btn.dataset.action === 'del-ex') {
      const ok = await confirmDialog({
        title: `למחוק את "${ex.name}" מהאימון הזה?`,
        message: 'התרגיל יימחק רק מהאימון הזה, לא מהתוכנית.',
        confirmText: 'מחק',
        danger: true,
      });
      if (!ok) return;
      session.exercises.splice(i, 1);
    }
    save();
    draw();
  });

  // מחיקת זמן האימון בלבד (למשל כששכחת לסגור את האימון)
  root.querySelector('[data-action="delete-duration"]')?.addEventListener('click', async () => {
    const ok = await confirmDialog({
      title: 'למחוק את זמן האימון?',
      message: 'רק הזמן יימחק. התרגילים, הסטים והמשקלים יישארו.',
      confirmText: 'מחק זמן',
      danger: true,
    });
    if (!ok) return;
    session.duration = null;
    save();
    showDuration();
  });

  // משך האימון ושעת הסיום
  const endInput = root.querySelector('#end-time');
  const timeError = root.querySelector('#time-error');
  function showDuration() {
    const measured = session.duration != null;
    root.querySelector('#duration-text').textContent = measured ? fmtDuration(session.duration) : 'לא נמדד';
    root.querySelector('[data-action="delete-duration"]').hidden = !measured;
    endInput.value = measured ? clockTime(new Date(session.date).getTime() + session.duration * 1000) : '';
    timeError.hidden = true;
  }
  showDuration();

  // שינוי שעת הסיום מחשב מחדש את המשך. בזמן שבוחרים שעה לא נוגעים בשדה עצמו
  // (באייפון האירוע מגיע על כל סיבוב של הגלגל), ושעה לא הגיונית לא נשמרת
  endInput.addEventListener('input', () => {
    if (!endInput.value) return;
    const duration = durationUntil(session.date, endInput.value);
    timeError.hidden = duration !== null;
    if (duration === null) {
      timeError.textContent = `שעת הסיום צריכה להיות אחרי ההתחלה (${clockTime(session.date)})`;
      return;
    }
    session.duration = duration;
    save();
    root.querySelector('#duration-text').textContent = fmtDuration(duration);
    root.querySelector('[data-action="delete-duration"]').hidden = false;
  });
  // יצאת מהשדה עם שעה לא תקינה או ריקה - חוזרים למה ששמור
  endInput.addEventListener('blur', showDuration);

  // מתג "אימון קל" לכל האימון
  root.addEventListener('change', (e) => {
    if (e.target.dataset.light !== 'workout') return;
    session.light = e.target.checked;
    save();
    const card = e.target.closest('.light-card');
    card.classList.toggle('is-on', session.light);
    card.querySelector('.icon-chip').className = `icon-chip chip-${session.light ? 'cyan' : 'muted'}`;
    draw();
  });

  root.querySelector('[data-action="delete-session"]').addEventListener('click', async () => {
    const ok = await confirmDialog({
      title: 'למחוק את כל האימון?',
      message: `האימון מ${longDate(session.date)} יימחק מההיסטוריה. אי אפשר לבטל את זה.`,
      confirmText: 'מחק אימון',
      danger: true,
    });
    if (!ok) return;
    deleteSession(session.id);
    location.hash = listHref;
  });
}
