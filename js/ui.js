// כלי עזר קטנים שמשותפים לכל המסכים

// מונע מטקסט שהמשתמש הקליד "לשבור" את ה-HTML (למשל אם יש בו < או ")
export function esc(text) {
  return String(text ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

// ===== זמנים =====
// שעון רץ, משניות: 605 → "10:05", 4325 → "1:12:05"
export function fmtStopwatch(seconds) {
  const s = Math.max(0, Math.floor(seconds));
  const pad = (n) => String(n).padStart(2, '0');
  const h = Math.floor(s / 3600);
  return h ? `${h}:${pad(Math.floor(s / 60) % 60)}:${pad(s % 60)}` : `${pad(Math.floor(s / 60))}:${pad(s % 60)}`;
}

// משך אימון, משניות: 3120 → "52 דק׳", 4320 → "1:12 שעות"
export function fmtDuration(seconds) {
  const min = Math.floor(seconds / 60);
  if (min < 1) return 'פחות מדקה';
  return min < 60 ? `${min} דק׳` : `${Math.floor(min / 60)}:${String(min % 60).padStart(2, '0')} שעות`;
}

// 75 → "1:15"
export function fmtClock(totalSeconds) {
  const s = Math.max(0, Math.round(totalSeconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

// מציג מספר בלי אפסים מיותרים: 40.0 → 40, 42.50 → 42.5
export function fmtNum(n) {
  return String(Math.round((Number(n) || 0) * 100) / 100);
}

// ===== אייקונים (Lucide) =====
import { ICONS } from './icons.js';

export function icon(name) {
  return `<svg class="icon icon-${name}" viewBox="0 0 24 24" aria-hidden="true">${ICONS[name] || ''}</svg>`;
}

// אייקון בתוך עיגול רך. color: green / cyan / orange / red / muted
export function iconChip(name, color = 'green') {
  return `<span class="icon-chip chip-${color}">${icon(name)}</span>`;
}

// ===== אימון קל =====
// אימון (או תרגיל) קל: נספר בספירה השבועית ומופיע בהיסטוריה,
// אבל לא נכנס להשוואות ולא נחשב ירידה

// כרטיס עם מתג "אימון קל" לכל האימון
export function lightToggleCard(on) {
  return `
    <label class="card row-card light-card ${on ? 'is-on' : ''}">
      ${iconChip('feather', on ? 'cyan' : 'muted')}
      <div class="grow">
        <div class="card-title">אימון קל</div>
        <div class="label">נספר בספירה השבועית, אבל לא נכנס להשוואות ולא נחשב ירידה</div>
      </div>
      <input type="checkbox" class="switch" data-light="workout" ${on ? 'checked' : ''} aria-label="אימון קל">
    </label>`;
}

// כפתור "קל" לתרגיל בודד. כשכל האימון קל - הכפתור דלוק ולא ניתן לשינוי
export function lightExerciseButton(on, locked) {
  return `
    <button type="button" class="light-pill ${on ? 'is-on' : ''}" data-action="light-ex"
            ${locked ? 'disabled' : ''} aria-pressed="${on}" aria-label="תרגיל קל">${icon('feather')} קל</button>`;
}

// קישור "חזרה" בראש מסך פנימי (חץ ימינה = אחורה בעברית)
export function backLink(href, text) {
  return `<a class="back-link" href="${href}">${icon('chevron-right')} ${text}</a>`;
}

// כותרת מסך: כותרת גדולה + שורת משנה
// big = שורת משנה גדולה ובהירה יותר (למשל סוג האימון ומשך האימון)
export function screenHead(title, subtitle = '', big = false) {
  return `
    <header class="screen-head">
      <h1>${title}</h1>
      ${subtitle ? `<div class="subtitle ${big ? 'subtitle-big' : ''}">${subtitle}</div>` : ''}
    </header>`;
}

// כרטיס למצב ריק: אייקון, כותרת, הסבר, ואולי כפתור
export function emptyCard(iconName, title, text, actionHtml = '') {
  return `
    <div class="card empty-card">
      ${iconChip(iconName, 'muted')}
      <div class="card-title">${title}</div>
      <div class="label">${text}</div>
      ${actionHtml}
    </div>`;
}

export const DAY_NAMES = ['ראשון', 'שני', 'שלישי', 'רביעי', 'חמישי', 'שישי', 'שבת'];

// "17.10"
export function shortDate(iso) {
  const d = new Date(iso);
  return `${d.getDate()}.${d.getMonth() + 1}`;
}

// "שבת 17.10.2026"
export function longDate(iso) {
  const d = new Date(iso);
  return `${DAY_NAMES[d.getDay()]} ${shortDate(iso)}.${d.getFullYear()}`;
}

// "3 תרגילים" / "תרגיל אחד"
export function countLabel(n, one, many) {
  return n === 1 ? one : `${n} ${many}`;
}

// ===== בורר מספרים: + [ערך] − =====
// field = איזה ערך הוא משנה, step = בכמה כל לחיצה, min = הערך המינימלי
export function stepper({ field, value, step = 1, min = 0, decimal = false, label = '' }) {
  return `
    <div class="stepper" data-field="${field}" data-step="${step}" data-min="${min}">
      ${label ? `<span class="stepper-label">${label}</span>` : ''}
      <div class="stepper-row">
        <button type="button" class="stepper-btn" data-dir="1" aria-label="הוסף">${icon('plus')}</button>
        <input class="stepper-input" type="text" inputmode="${decimal ? 'decimal' : 'numeric'}"
               value="${fmtNum(value)}" aria-label="${label || field}">
        <button type="button" class="stepper-btn" data-dir="-1" aria-label="הפחת">${icon('minus')}</button>
      </div>
    </div>`;
}

// מחבר את כל הבוררים שבתוך root.
// בכל שינוי נקראת onChange(stepperElement, newValue)
export function bindSteppers(root, onChange) {
  const read = (stepperEl) => {
    const input = stepperEl.querySelector('.stepper-input');
    const min = Number(stepperEl.dataset.min);
    const value = parseFloat(input.value.replace(',', '.'));
    return Number.isFinite(value) ? Math.max(min, value) : min;
  };

  root.addEventListener('click', (e) => {
    const btn = e.target.closest('.stepper-btn');
    if (!btn) return;
    const stepperEl = btn.closest('.stepper');
    const step = Number(stepperEl.dataset.step);
    const min = Number(stepperEl.dataset.min);
    const value = Math.max(min, read(stepperEl) + step * Number(btn.dataset.dir));
    stepperEl.querySelector('.stepper-input').value = fmtNum(value);
    onChange(stepperEl, Number(fmtNum(value)));
  });

  root.addEventListener('input', (e) => {
    if (!e.target.classList.contains('stepper-input')) return;
    const stepperEl = e.target.closest('.stepper');
    onChange(stepperEl, read(stepperEl));
  });

  // כשנכנסים לשדה - כל הטקסט מסומן, כדי שהקלדה תחליף אותו מיד
  root.addEventListener('focusin', (e) => {
    if (!e.target.classList.contains('stepper-input')) return;
    setTimeout(() => e.target.setSelectionRange(0, e.target.value.length));
  });

  // כשיוצאים מהשדה - מסדרים את התצוגה (למשל שדה ריק → 0)
  root.addEventListener('focusout', (e) => {
    if (!e.target.classList.contains('stepper-input')) return;
    e.target.value = fmtNum(read(e.target.closest('.stepper')));
  });
}

// הודעה קצרה בתחתית המסך שנעלמת לבד
// action (לא חובה): { text, onClick } - כפתור בתוך ההודעה, ואז היא נשארת 8 שניות
export function toast(message, iconName = 'circle-check', action = null) {
  document.querySelector('.toast')?.remove();
  const el = document.createElement('div');
  el.className = 'toast';
  el.innerHTML = `${icon(iconName)}<span>${esc(message)}</span>${action ? `<button class="toast-action">${esc(action.text)}</button>` : ''}`;
  el.querySelector('.toast-action')?.addEventListener('click', () => {
    el.remove();
    action.onClick();
  });
  document.body.appendChild(el);
  setTimeout(() => el.remove(), action ? 8000 : 2200);
}

// ===== חלון דיאלוג בעיצוב האפליקציה =====
// מחליף את confirm() / alert() של הדפדפן, שנראים כמו אתר ולא כמו אפליקציה.

// חלון עם כמה כפתורים לבחירה. מחזיר Promise עם ה-id של הכפתור שנלחץ,
// או null אם סגרו בלחיצה על הרקע (רק כש-dismissible).
// choices: [{ id, text, style: 'primary' | 'danger' | 'secondary' | 'ghost' }]
export function choiceDialog({ title, message = '', iconName = 'info', color = 'green', choices, dismissible = true }) {
  const styles = { primary: 'btn-primary', danger: 'btn-danger-solid', secondary: '', ghost: 'btn-ghost' };
  return new Promise((resolve) => {
    const overlay = document.createElement('div');
    overlay.className = 'dialog-overlay';
    overlay.innerHTML = `
      <div class="dialog" role="dialog" aria-modal="true">
        ${iconChip(iconName, color)}
        <div class="dialog-title">${esc(title)}</div>
        ${message ? `<div class="dialog-text">${esc(message)}</div>` : ''}
        <div class="dialog-actions">
          ${choices.map((c) => `
            <button class="btn btn-block ${styles[c.style || 'secondary']}" data-choice="${c.id}">${esc(c.text)}</button>`).join('')}
        </div>
      </div>`;

    const close = (result) => {
      overlay.classList.add('closing');
      setTimeout(() => overlay.remove(), 160);
      resolve(result);
    };
    overlay.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-choice]');
      if (btn) close(btn.dataset.choice);
      else if (e.target === overlay && dismissible) close(null); // לחיצה על הרקע = ביטול
    });

    document.activeElement?.blur(); // סוגר את המקלדת אם הייתה פתוחה
    document.body.appendChild(overlay);
  });
}

// חלון שאלה: true אם לחצו על כפתור האישור, false אם על ביטול.
// דוגמה: if (await confirmDialog({ title: 'למחוק?', danger: true })) { ... }
export async function confirmDialog({
  title, message = '', confirmText = 'אישור', cancelText = 'ביטול', danger = false,
  iconName = danger ? 'triangle-alert' : 'info',
}) {
  const choices = [{ id: 'yes', text: confirmText, style: danger ? 'danger' : 'primary' }];
  if (cancelText) choices.push({ id: 'no', text: cancelText, style: 'ghost' });
  const result = await choiceDialog({
    title, message, iconName, color: danger ? 'red' : 'green', choices, dismissible: !!cancelText,
  });
  return result === 'yes';
}

// הודעה עם כפתור אחד
export function alertDialog(title, message = '') {
  return confirmDialog({ title, message, confirmText: 'הבנתי', cancelText: '' });
}
