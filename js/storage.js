// שמירה וטעינה של כל הנתונים בדפדפן (localStorage).
// זה המקום היחיד באפליקציה שנוגע ישירות באחסון.

import { alertDialog } from './ui.js';

const KEY = 'fitness-app:data';

// הגדרות כלליות: מנוחה בין סטים ובין תרגילים (שניות)
const DEFAULT_SETTINGS = { rest: 90, betweenRest: 120 };

function emptyData() {
  return {
    version: 1,
    plans: [],          // תוכניות אימון
    // לוח שבועי: לכל יום (0 = ראשון ... 6 = שבת) מזהה האימון, או null = מנוחה
    schedule: [null, null, null, null, null, null, null],
    // שינויים לתאריך מסוים (גוברים על הלוח הקבוע): { "2026-10-27": מזהה אימון, או "" = מנוחה }
    scheduleOverrides: {},
    sessions: [],       // אימונים שבוצעו ונשמרו (מהישן לחדש)
    activeWorkout: null, // אימון שנמצא כרגע בתהליך
    settings: { ...DEFAULT_SETTINGS },
  };
}

// נתונים מלפני שהיו הגדרות כלליות: ערכים שהם פשוט ברירת המחדל הישנה נמחקים מהתוכניות,
// כדי שהתוכניות יעקבו אחרי ההגדרה הכללית. זמן ששינית בעצמך נשאר
function upgrade(saved) {
  if (saved.settings) return saved;
  for (const plan of saved.plans || []) {
    if (plan.betweenRest === DEFAULT_SETTINGS.betweenRest) delete plan.betweenRest;
    for (const ex of plan.exercises) if (ex.rest === DEFAULT_SETTINGS.rest) delete ex.rest;
  }
  return saved;
}

function load() {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) return { ...emptyData(), ...upgrade(JSON.parse(raw)) };
  } catch (err) {
    console.error('טעינת הנתונים נכשלה', err);
  }
  return emptyData();
}

const data = load();

export function save() {
  try {
    localStorage.setItem(KEY, JSON.stringify(data));
  } catch (err) {
    console.error(err);
    alertDialog('השמירה נכשלה', 'ייתכן שהאחסון בדפדפן מלא.');
  }
}

// מזהה ייחודי קצר, למשל "lq3k2m8x4f"
export function newId() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
}

// ===== תוכניות אימון =====
// תוכנית: { id, name, exercises: [{ id, name, sets, reps, weight }] }

export function getPlans() {
  return data.plans;
}

export function getPlan(id) {
  return data.plans.find((p) => p.id === id);
}

export function createPlan() {
  const plan = { id: newId(), name: '', exercises: [] };
  data.plans.push(plan);
  save();
  return plan;
}

export function deletePlan(id) {
  data.plans = data.plans.filter((p) => p.id !== id);
  // אימון שנמחק יוצא גם מהלוח השבועי ומהשינויים לתאריכים
  data.schedule = data.schedule.map((planId) => (planId === id ? null : planId));
  for (const date of Object.keys(data.scheduleOverrides)) {
    if (data.scheduleOverrides[date] === id) data.scheduleOverrides[date] = '';
  }
  save();
}

export function planName(plan) {
  return plan?.name.trim() || 'אימון ללא שם';
}

// ===== הגדרות כלליות =====

export function getSettings() {
  return { ...DEFAULT_SETTINGS, ...data.settings };
}

export function setSetting(key, value) {
  data.settings = { ...getSettings(), [key]: value };
  save();
}

// זמן המנוחה בפועל: מה שנקבע לתרגיל / לתוכנית, ואם לא נקבע - ההגדרה הכללית
export const restOf = (ex) => ex?.rest ?? getSettings().rest;
export const betweenRestOf = (plan) => plan?.betweenRest ?? getSettings().betweenRest;

// קובע זמן מנוחה לתרגיל (key = 'rest') או לתוכנית ('betweenRest').
// אם בחרת בדיוק את ההגדרה הכללית - הוא פשוט יעקוב אחריה
export function setRest(target, key, value) {
  if (value === getSettings()[key]) delete target[key];
  else target[key] = value;
}

// ===== לוח שבועי =====

export function getSchedule() {
  return data.schedule;
}

export function setScheduleDay(day, planId) {
  data.schedule[day] = planId || null;
  save();
}

// "2026-10-27" לפי השעון המקומי
export function dateKey(date) {
  const d = new Date(date);
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

// איזה אימון מתוכנן לתאריך מסוים: שינוי לתאריך הזה אם יש, אחרת הלוח הקבוע.
// מחזיר { planId, override } - override = true אם התאריך שונה מהלוח הקבוע
export function getPlanForDate(date) {
  const key = dateKey(date);
  if (key in data.scheduleOverrides) {
    return { planId: data.scheduleOverrides[key] || null, override: true };
  }
  return { planId: data.schedule[new Date(date).getDay()], override: false };
}

// שינוי לתאריך מסוים. אם בחרו בדיוק מה שיש בלוח הקבוע - השינוי נמחק
export function setPlanForDate(date, planId) {
  const key = dateKey(date);
  if ((planId || null) === data.schedule[new Date(date).getDay()]) {
    delete data.scheduleOverrides[key];
  } else {
    data.scheduleOverrides[key] = planId || '';
  }
  // מנקים שינויים של תאריכים שעברו לפני יותר מחודש
  const monthAgo = dateKey(Date.now() - 31 * 86400000);
  for (const k of Object.keys(data.scheduleOverrides)) {
    if (k < monthAgo) delete data.scheduleOverrides[k];
  }
  save();
}

// ===== אימון פעיל =====
// { planId, planName, startedAt,
//   exercises: [{ exerciseId, name, planned: { sets, reps, weight }, previous, sets: [{ weight, reps, done }] }] }

export function getActiveWorkout() {
  return data.activeWorkout;
}

let workoutSaved = null; // js/remote.js שולח את האימון לשרת בכל שמירה
export function onWorkoutSaved(fn) { workoutSaved = fn; }

export function setActiveWorkout(workout) {
  data.activeWorkout = workout;
  save();
  workoutSaved?.();
}

// ===== אימונים שבוצעו =====
// { id, planId, planName, date, duration, exercises:
// (duration = משך האימון בשניות. null אם נמחק, חסר באימונים ישנים)
//   exercises: [{ name, planned: { sets, reps, weight }, sets: [{ weight, reps }] }] }
// (planned קיים רק באימונים שנשמרו מאז שהתחלנו לשמור את התכנון)

export function getSessions() {
  return data.sessions;
}

export function addSession(session) {
  data.sessions.push(session);
  save();
}

// אימון שמור אחד (לעריכה). שינויים בו נשמרים עם save()
export function getSession(id) {
  return data.sessions.find((s) => s.id === id);
}

export function deleteSession(id) {
  data.sessions = data.sessions.filter((s) => s.id !== id);
  save();
}

// התרגיל מזוהה לפי השם, בלי הבדל בין רווחים או אותיות גדולות/קטנות
export function exerciseKey(name) {
  return name.trim().replace(/\s+/g, ' ').toLowerCase();
}

// כל האימונים שבוצעו, מסודרים לפי תאריך (מהישן לחדש)
export function getSessionsByDate() {
  return [...data.sessions].sort((a, b) => a.date.localeCompare(b.date));
}

// הפעם האחרונה שעשית תרגיל מסוים באותו סוג אימון: { date, sets } או null.
// רק באותו אימון - גם אם יש תרגיל באותו שם באימון אחר (שם המשקלים יכולים להיות שונים).
// מדלגים על אימון קל ועל תרגיל קל - ממשיכים מהפעם הרגילה האחרונה
export function getLastPerformance(name, planId) {
  const key = exerciseKey(name);
  if (!key) return null;
  const sessions = getSessionsByDate().reverse().filter((s) => s.planId === planId && !s.light);
  for (const s of sessions) {
    const ex = s.exercises.find((e) => exerciseKey(e.name) === key && !e.light);
    if (ex && ex.sets.length) return { date: s.date, sets: ex.sets };
  }
  return null;
}

// ===== גיבוי =====

// עותק של כל הנתונים, לשמירה בקובץ
export function exportData() {
  return JSON.parse(JSON.stringify(data));
}

// בודק שהנתונים מקובץ הגיבוי במבנה הנכון. זורק שגיאה אם לא
export function validateBackup(imported) {
  const valid = imported
    && Array.isArray(imported.plans)
    && Array.isArray(imported.sessions)
    && Array.isArray(imported.schedule) && imported.schedule.length === 7;
  if (!valid) throw new Error('הקובץ לא נראה כמו גיבוי של האפליקציה');
}

// מחליף את כל הנתונים בנתונים מקובץ גיבוי
export function importData(imported) {
  validateBackup(imported);
  for (const key of Object.keys(data)) delete data[key];
  Object.assign(data, emptyData(), upgrade(imported));
  save();
}

// מתי עשית גיבוי בפעם האחרונה (נשמר בנפרד, כי זה לא חלק מהנתונים עצמם)
const BACKUP_KEY = 'fitness-app:lastBackup';

export function getLastBackup() {
  return localStorage.getItem(BACKUP_KEY);
}

export function setLastBackup(iso) {
  localStorage.setItem(BACKUP_KEY, iso);
}
