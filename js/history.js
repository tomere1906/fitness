// מסך היסטוריה: סוגי אימונים → תאריכים → התרגילים והמשקלים באותו אימון.
// המטרה: לראות שאתה עקבי, ולזהות תרגיל שיורד כמה פעמים ברצף.
import { getSessionsByDate, getPlan, exerciseKey } from './storage.js';
import {
  esc, fmtNum, countLabel, shortDate, longDate, fmtDuration, icon, iconChip, backLink, screenHead, emptyCard,
} from './ui.js';
import { renderSessionEditor } from './session-edit.js';
import { renderCalendar, cameFromCalendar, setCameFrom } from './calendar.js';

// אחרי כמה ירידות ברצף מתריעים
export const DECLINE_ALERT = 2;

// ===== חישוב מגמות =====

// סיכום של תרגיל באימון אחד: המשקל הכבד ביותר, מספר הסטים, וממוצע החזרות לסט
function summarize(sets) {
  return {
    weight: Math.max(...sets.map((s) => s.weight)),
    sets: sets.length,
    reps: sets.reduce((sum, s) => sum + s.reps, 0) / sets.length,
  };
}

// 1 = עלייה, 0 = יציב, -1 = ירידה. now ו-before הם { weight, sets, reps }.
// הכללים:
// - עלית במשקל: עלייה, אלא אם ירדת בכמות הסטים (אז ירידה). ירידה בחזרות לא משנה.
// - ירדת במשקל: ירידה.
// - אותו משקל: ירדת בסטים או בחזרות = ירידה; עשית יותר (ולא פחות באף אחד) = עלייה; הכול זהה = יציב.
//   (מול הפעם הקודמת יש יוצא מן הכלל: ראה compare)
function compareSummary(now, before) {
  const sign = (a, b) => (Math.abs(a - b) < 0.01 ? 0 : Math.sign(a - b));
  const weight = sign(now.weight, before.weight);
  const sets = sign(now.sets, before.sets);
  const reps = sign(now.reps, before.reps);

  if (weight > 0) return sets < 0 ? -1 : 1;
  if (weight < 0) return -1;
  if (sets < 0 || reps < 0) return -1;
  if (sets > 0 || reps > 0) return 1;
  return 0;
}

// מגמה מול הפעם הקודמת.
// אותו משקל ועמדת בכל מה שתוכנן = לא ירידה, גם אם בפעם הקודמת עשית חזרה או סט יותר מהתכנון
function compare(sets, prevSets, planned) {
  const now = summarize(sets);
  const before = summarize(prevSets);
  const trend = compareSummary(now, before);
  const metPlan = planned && now.weight >= planned.weight && now.sets >= planned.sets
    && now.reps >= planned.reps - 0.01;
  return trend === -1 && now.weight === before.weight && metPlan ? 0 : trend;
}

// השוואה לתכנון: 1 = מעל התכנון, 0 = עמד בתכנון, -1 = מתחת לתכנון, null = אין תכנון (התרגיל לא בתוכנית).
// אותם כללים בדיוק, כשה"פעם הקודמת" היא מה שתוכנן
function compareToPlan(sets, planned) {
  if (!planned) return null;
  return compareSummary(summarize(sets), planned);
}

// מה מתוכנן לתרגיל בתוכנית כפי שהיא עכשיו: { sets, reps, weight } או null
// (null אם התוכנית נמחקה או שהתרגיל כבר לא בה)
function currentPlanned(planId, key) {
  const ex = getPlan(planId)?.exercises.find((e) => exerciseKey(e.name) === key);
  return ex ? { sets: ex.sets, reps: ex.reps, weight: ex.weight } : null;
}

// כל האימונים שבוצעו, מקובצים לפי סוג אימון.
// לכל תרגיל בכל אימון מחושבים: trend (מגמה מול הפעם הקודמת באותו סוג אימון),
// streak (כמה ירידות ברצף), prev (מה היה בפעם הקודמת), vsPlan (מול התכנון)
export function getPlanHistory() {
  const plans = new Map();

  for (const session of getSessionsByDate()) {
    if (!plans.has(session.planId)) {
      plans.set(session.planId, { planId: session.planId, name: session.planName, sessions: [], last: new Map() });
    }
    const plan = plans.get(session.planId);
    plan.name = session.planName;

    plan.sessions.push({
      id: session.id,
      date: session.date,
      light: !!session.light,
      duration: session.duration ?? null,
      exercises: session.exercises.map((ex) => {
        const key = exerciseKey(ex.name);
        const prev = plan.last.get(key);

        // תרגיל קל (או אימון קל): מוצג כמו שהוא, אבל "שקוף" למעקב -
        // לא מושווה, לא משנה את רצף הירידות, והפעם הבאה תושווה לפעם הרגילה שלפניו
        if (session.light || ex.light) {
          return {
            name: ex.name, sets: ex.sets, light: true, trend: null, vsPlan: null,
            streak: prev ? prev.streak : 0, prev,
            planned: ex.planned || currentPlanned(session.planId, key),
          };
        }

        // התכנון: מה שנשמר עם האימון. באימונים ישנים (לפני ששמרנו אותו) -
        // לפי התוכנית כפי שהיא מוגדרת עכשיו בלשונית "תוכניות"
        const planned = ex.planned || currentPlanned(session.planId, key);
        const trend = prev ? compare(ex.sets, prev.sets, planned) : null;
        const streak = trend === -1 ? prev.streak + 1 : 0;
        plan.last.set(key, { sets: ex.sets, date: session.date, streak });
        return {
          name: ex.name, sets: ex.sets, trend, streak, prev,
          planned,
          vsPlan: compareToPlan(ex.sets, planned),
        };
      }),
    });
  }

  return [...plans.values()].map((plan) => ({
    planId: plan.planId,
    // אם התוכנית עוד קיימת - השם העדכני שלה
    name: getPlan(plan.planId)?.name.trim() || plan.name,
    sessions: plan.sessions,
    // תרגילים שכרגע (בפעם האחרונה שעשית אותם) בירידה רציפה
    warnings: [...plan.last.entries()]
      .filter(([, v]) => v.streak >= DECLINE_ALERT)
      .map(([key]) => key),
  }));
}

// כמה ירידות ברצף יש כרגע לתרגיל מסוים באימון מסוים (משמש את מסך האימון הפעיל)
export function currentDeclineStreak(planId, name) {
  const plan = getPlanHistory().find((p) => p.planId === planId);
  if (!plan) return 0;
  const key = exerciseKey(name);
  for (let i = plan.sessions.length - 1; i >= 0; i--) {
    const ex = plan.sessions[i].exercises.find((e) => exerciseKey(e.name) === key);
    if (ex) return ex.streak;
  }
  return 0;
}

// ===== המסכים =====

export function renderHistory(root, planId, sessionId, mode) {
  if (mode === 'edit') {
    renderSessionEditor(root, decodeURIComponent(planId), sessionId);
    return;
  }
  const history = getPlanHistory();
  if (sessionId) renderSession(root, history, decodeURIComponent(planId), sessionId);
  else if (planId) renderPlanSessions(root, history, decodeURIComponent(planId));
  else renderPlanList(root, history);
}

// --- רמה 1: סוגי האימונים ---
// מה מוצג בלשונית: לוח שנה או רשימה לפי סוג אימון. נשמר כל עוד האפליקציה פתוחה
let historyView = 'calendar';

function renderPlanList(root, history) {
  root.innerHTML = `
    ${screenHead('היסטוריה', 'עקביות היא המטרה: האם אתה שומר על הביצועים?')}
    <div class="segmented" role="tablist">
      <button data-hview="calendar" role="tab">${icon('calendar-days')} לוח שנה</button>
      <button data-hview="plans" role="tab">${icon('list')} לפי אימון</button>
    </div>
    <div class="screen-body"></div>
  `;
  const body = root.querySelector('.screen-body');

  const draw = () => {
    root.querySelectorAll('[data-hview]').forEach((b) => b.classList.toggle('active', b.dataset.hview === historyView));
    if (historyView === 'calendar') renderCalendar(body);
    else body.innerHTML = plansListHtml(history);
  };

  root.addEventListener('click', (e) => {
    const tab = e.target.closest('[data-hview]');
    if (tab) {
      historyView = tab.dataset.hview;
      draw();
    }
  });
  draw();
}

// הרשימה לפי סוג אימון
function plansListHtml(history) {
  const plans = history.sort((a, b) => lastDate(b).localeCompare(lastDate(a)));
  return `
    ${plans.length
      ? plans.map((p) => `
        <a class="card row-card" href="#/history/${encodeURIComponent(p.planId)}">
          ${iconChip(p.warnings.length ? 'triangle-alert' : 'chart-line', p.warnings.length ? 'orange' : 'green')}
          <div class="grow">
            <div class="card-title">${esc(p.name)}</div>
            <div class="label">${countLabel(p.sessions.length, 'אימון אחד', 'אימונים')} · אחרון ${shortDate(lastDate(p))}</div>
            ${p.warnings.length
              ? `<div class="trend-down small">${countLabel(p.warnings.length, 'תרגיל אחד', 'תרגילים')} בירידה רציפה</div>`
              : `<div class="trend-up trend-inline small">${icon('circle-check')} עקבי</div>`}
          </div>
          <span class="chevron">${icon('chevron-left')}</span>
        </a>`).join('')
      : emptyCard('chart-line', 'עוד אין היסטוריה', 'אחרי שתסיים ותשמור את האימון הראשון, הוא יופיע כאן.')}
  `;
}

// --- רמה 2: התאריכים של אימון אחד ---
function renderPlanSessions(root, history, planId) {
  const plan = history.find((p) => p.planId === planId);
  if (!plan) return notFound(root);
  setCameFrom('plans'); // מכאן, "חזרה" מאימון תחזיר לרשימה הזו

  root.innerHTML = `
    ${backLink('#/history', 'היסטוריה')}
    ${screenHead(esc(plan.name), countLabel(plan.sessions.length, 'אימון אחד', 'אימונים'))}
    ${[...plan.sessions].reverse().map((s) => `
      <a class="card row-card" href="#/history/${encodeURIComponent(planId)}/${s.id}">
        ${s.light ? iconChip('feather', 'cyan') : iconChip('calendar', 'muted')}
        <div class="grow">
          <div class="card-title">${longDate(s.date)}</div>
          ${s.duration !== null ? `<div class="label duration">${icon('timer')} ${fmtDuration(s.duration)}</div>` : ''}
          ${s.light
            ? `<div class="small summary-line"><span class="tag tag-cyan">אימון קל</span> <span class="muted">לא נכנס להשוואות</span></div>`
            : `<div class="small summary-line"><span class="muted">מול התכנון:</span> ${planSummary(s)}</div>
               <div class="small summary-line"><span class="muted">מול פעם קודמת:</span> ${sessionSummary(s)}</div>`}
        </div>
        <span class="chevron">${icon('chevron-left')}</span>
      </a>`).join('')}
  `;
}

// --- רמה 3: אימון אחד - התרגילים, הסטים, והשוואה לתכנון ולפעם הקודמת ---
function renderSession(root, history, planId, sessionId) {
  const plan = history.find((p) => p.planId === planId);
  const session = plan?.sessions.find((s) => s.id === sessionId);
  if (!session) return notFound(root);

  root.innerHTML = `
    ${cameFromCalendar()
      ? backLink('#/history', 'לוח שנה')
      : backLink(`#/history/${encodeURIComponent(planId)}`, esc(plan.name))}
    ${screenHead(longDate(session.date), `${esc(plan.name)}${session.light ? ' · אימון קל' : ''}${session.duration !== null ? ` · ${fmtDuration(session.duration)}` : ''}`, true)}
    <a class="btn btn-dashed btn-block edit-session-btn" href="#/history/${encodeURIComponent(planId)}/${session.id}/edit">
      ${icon('pencil')} ערוך את האימון
    </a>
    ${session.exercises.map((ex) => `
      <div class="card ${ex.light ? 'is-light' : ''}">
        <div class="row-card session-ex-head">
          ${ex.light ? iconChip('feather', 'cyan') : iconChip('dumbbell', exerciseColor(ex))}
          <div class="grow card-title">${esc(ex.name)}</div>
          ${ex.light ? '<span class="tag tag-cyan">קל</span>' : ''}
        </div>

        ${ex.light
          ? `<div class="light-note small">${icon('feather')} ${session.light ? 'אימון קל' : 'תרגיל קל'}: לא נכנס להשוואות ולא נחשב ירידה</div>`
          : `<!-- שתי השוואות: מול התכנון ומול הפעם הקודמת -->
        <div class="compare-grid">
          <div class="compare">
            <div class="compare-label">מול התכנון</div>
            ${planBadge(ex)}
          </div>
          <div class="compare">
            <div class="compare-label">מול פעם קודמת</div>
            ${trendBadge(ex)}
          </div>
        </div>

        ${ex.streak >= DECLINE_ALERT
          ? `<div class="trend-alert small">${icon('triangle-alert')} ירידה ${ex.streak} פעמים ברצף</div>` : ''}`}

        <div class="prev-line small muted">ביצעת:</div>
        <div class="set-chips">${setChips(ex.sets)}</div>
        ${ex.planned ? `
          <div class="prev-line small muted">תוכנן:</div>
          <div class="set-chips set-chips-dim">${plannedChip(ex.planned)}</div>` : ''}
        ${ex.prev ? `
          <div class="prev-line small muted">פעם קודמת (${shortDate(ex.prev.date)}):</div>
          <div class="set-chips set-chips-dim">${setChips(ex.prev.sets)}</div>` : ''}
      </div>`).join('')}
  `;
}

// ===== עזרים לתצוגה =====

function lastDate(plan) {
  return plan.sessions[plan.sessions.length - 1].date;
}

function notFound(root) {
  root.innerHTML = `${backLink('#/history', 'היסטוריה')}
    ${emptyCard('chart-line', 'לא נמצא', 'ייתכן שהאימון הזה כבר לא קיים.')}`;
}

const TRENDS = {
  1: { cls: 'trend-up', icon: 'trending-up', one: 'עלה', many: 'עלו', label: 'עלייה' },
  0: { cls: 'trend-same', icon: 'equal', one: 'יציב', many: 'יציבים', label: 'יציב' },
  '-1': { cls: 'trend-down', icon: 'trending-down', one: 'ירד', many: 'ירדו', label: 'ירידה' },
};

// "1 עלה · 2 יציבים · 1 ירד", כל חלק עם אייקון המגמה שלו
function sessionSummary(session) {
  const parts = [1, 0, -1].map((t) => {
    const n = session.exercises.filter((ex) => ex.trend === t).length;
    if (!n) return '';
    const tr = TRENDS[t];
    return `<span class="trend-inline ${tr.cls}">${icon(tr.icon)} ${n} ${n === 1 ? tr.one : tr.many}</span>`;
  }).filter(Boolean);
  if (parts.length) return parts.join(' <span class="muted">·</span> ');
  return session.exercises.every((ex) => ex.light)
    ? '<span class="muted">תרגילים קלים בלבד</span>'
    : '<span class="muted">פעם ראשונה</span>';
}

function trendBadge(ex) {
  if (ex.trend === null) return '<span class="trend-badge trend-same">פעם ראשונה</span>';
  const tr = TRENDS[ex.trend];
  return `<span class="trend-badge ${tr.cls}">${icon(tr.icon)} ${tr.label}</span>`;
}

// ===== השוואה לתכנון =====
const VS_PLAN = {
  1: { cls: 'trend-up', icon: 'trending-up', label: 'מעל התכנון' },
  0: { cls: 'trend-up', icon: 'circle-check', label: 'עמד בתכנון' },
  '-1': { cls: 'trend-down', icon: 'trending-down', label: 'מתחת לתכנון' },
};

function planBadge(ex) {
  // אימונים שנשמרו לפני שהתחלנו לשמור את התכנון
  if (ex.vsPlan === null) return '<span class="trend-badge trend-same">לא בתוכנית</span>';
  const v = VS_PLAN[ex.vsPlan];
  return `<span class="trend-badge ${v.cls}">${icon(v.icon)} ${v.label}</span>`;
}

// "עמד ב-2 מתוך 3 תרגילים"
function planSummary(session) {
  const withPlan = session.exercises.filter((ex) => !ex.light && ex.vsPlan !== null);
  if (!withPlan.length) return '<span class="muted">אין תרגילים להשוואה</span>';
  const met = withPlan.filter((ex) => ex.vsPlan >= 0).length;
  const cls = met === withPlan.length ? 'trend-up' : 'trend-down';
  const ic = met === withPlan.length ? 'circle-check' : 'trending-down';
  return `<span class="trend-inline ${cls}">${icon(ic)} עמד ב-${met} מתוך ${withPlan.length}</span>`;
}

// צבע האייקון של תרגיל: כתום אם יש ירידה (מול התכנון או מול הפעם הקודמת), ירוק אם הכול טוב
function exerciseColor(ex) {
  if (ex.vsPlan === -1 || ex.trend === -1) return 'orange';
  if (ex.vsPlan !== null || ex.trend === 1) return 'green';
  return 'muted';
}

// "3 × 10 חזרות · 40 ק״ג"
function plannedChip(p) {
  return `<span class="set-chip"><b>${p.sets}</b> סטים × <b>${p.reps}</b> חזרות${p.weight ? ` · <b>${fmtNum(p.weight)}</b> ק״ג` : ''}</span>`;
}

function setChips(sets) {
  return sets.map((s) => `
    <span class="set-chip">${s.weight ? `<b>${fmtNum(s.weight)}</b> ק״ג × ` : ''}<b>${s.reps}</b>${s.weight ? '' : ' חזרות'}</span>`).join('');
}
