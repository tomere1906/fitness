// הכללים של הטיימר: מה קורה אחרי סט, ומה התרגיל הבא.
// הקובץ משותף לאפליקציה ולשרת (push-server/worker.js), כדי ששניהם יחליטו תמיד אותו דבר.
// אין כאן שום גישה למסך או לאחסון - רק חישובים.
//
// w = { exercises: [{ name, group, sets: [{ done }] }], lastExIndex, timer }
// timer = { exIndex, set, phase: 'set', startedAt }            סט בביצוע
//       | { exIndex, set, phase: 'rest', from, endsAt, between } מנוחה (between = לפני תרגיל חדש)
//
// סופר-סט: תרגילים צמודים עם אותו group. הטיימר עובד עליהם כעל תרגיל אחד:
// exIndex = התרגיל הראשון בקבוצה, set = מספר הסבב, ו"סט הושלם" מסמן סט בכל אחד מהם

export const openSet = (ex) => ex.sets.findIndex((s) => !s.done);

// כל התרגילים בסופר-סט של תרגיל i (או רק i עצמו)
export function groupOf(w, i) {
  const g = w.exercises[i]?.group;
  if (!g) return [i];
  let a = i;
  let b = i;
  while (a > 0 && w.exercises[a - 1].group === g) a--;
  while (b < w.exercises.length - 1 && w.exercises[b + 1].group === g) b++;
  return Array.from({ length: b - a + 1 }, (_, k) => a + k);
}
export const groupStart = (w, i) => groupOf(w, i)[0];
export const groupLast = (w, i) => groupOf(w, i).at(-1);
export const groupName = (w, i) => groupOf(w, i).map((k) => w.exercises[k].name).join(' + ');

// הסבב הבא שעוד לא הושלם בקבוצה, או -1 אם כל הסטים בכל התרגילים בוצעו
export function groupOpenSet(w, i) {
  const open = groupOf(w, i).map((k) => openSet(w.exercises[k])).filter((j) => j !== -1);
  return open.length ? Math.min(...open) : -1;
}

// "סט הושלם": מסמן את הסט הפתוח הראשון בכל תרגיל בקבוצה. מחזיר מה סומן: [{ ex, set }]
export function markRound(w, i) {
  const marked = [];
  for (const k of groupOf(w, i)) {
    const j = openSet(w.exercises[k]);
    if (j === -1) continue;
    w.exercises[k].sets[j].done = true;
    marked.push({ ex: k, set: j });
  }
  if (marked.length) w.lastExIndex = groupLast(w, i);
  return marked;
}

// התרגיל (או הסופר-סט) הבא: הראשון אחרי האחרון שעשית שיש בו סט פתוח (ובסוף הרשימה חוזרים להתחלה).
// מחזיר את התרגיל הראשון בקבוצה, או -1 אם עוד לא עשית כלום, או שהכול כבר בוצע
export function nextExercise(w) {
  const n = w.exercises.length;
  if (!w.exercises.some((ex) => ex.sets.some((s) => s.done))) return -1;
  const last = w.lastExIndex ?? w.exercises.findLastIndex((ex) => ex.sets.some((s) => s.done));
  const end = groupLast(w, last);
  for (let k = 1; k <= n; k++) {
    const i = groupStart(w, (end + k) % n);
    if (groupOpenSet(w, i) !== -1) return i;
  }
  return -1;
}

// מנוחה לפני התרגיל הבא, או null אם אין תרגיל נוסף (או שהמנוחה היא 0 שניות)
export function betweenTimer(w, now, seconds) {
  const i = nextExercise(w);
  if (i === -1 || !seconds) return null;
  return { exIndex: i, set: groupOpenSet(w, i), phase: 'rest', between: true, from: now, endsAt: now + seconds * 1000 };
}

// הטיימר אחרי שסומן סט (או סבב) בתרגיל i: מנוחה לסט הבא, או מנוחה לפני התרגיל הבא.
// rest = המנוחה של התרגיל האחרון בקבוצה
export function timerAfterSet(w, i, now, rest, betweenRest) {
  i = groupStart(w, i);
  const j = groupOpenSet(w, i);
  if (j === -1) return betweenTimer(w, now, betweenRest);
  if (!rest) return { exIndex: i, set: j, phase: 'set', startedAt: now };
  return { exIndex: i, set: j, phase: 'rest', from: now, endsAt: now + rest * 1000 };
}

// המנוחה נגמרה: מתחיל השעון של הסט הבא
export function restEnded(t) {
  return { exIndex: t.exIndex, set: t.set, phase: 'set', startedAt: t.endsAt, guessed: !!t.between };
}

// הטקסט של ההתראה בסוף המנוחה. לפיו האפליקציה גם מזהה על איזה סט לחצת
export function alertBody(w, t) {
  const name = groupName(w, t.exIndex);
  const what = t.between || t.guessed ? `תרגיל חדש: ${name}` : name;
  return `${what} · סט ${t.set + 1} · לחץ כאן כשסיימת`;
}
