// הכללים של הטיימר: מה קורה אחרי סט, ומה התרגיל הבא.
// הקובץ משותף לאפליקציה ולשרת (push-server/worker.js), כדי ששניהם יחליטו תמיד אותו דבר.
// אין כאן שום גישה למסך או לאחסון - רק חישובים.
//
// w = { exercises: [{ name, sets: [{ done }] }], lastExIndex, timer }
// timer = { exIndex, set, phase: 'set', startedAt }            סט בביצוע
//       | { exIndex, set, phase: 'rest', from, endsAt, between } מנוחה (between = לפני תרגיל חדש)

export const openSet = (ex) => ex.sets.findIndex((s) => !s.done);

// התרגיל הבא: הראשון אחרי התרגיל האחרון שעשית שיש בו סט פתוח (ובסוף הרשימה חוזרים להתחלה).
// מחזיר -1 אם עוד לא עשית כלום, או שהכול כבר בוצע
export function nextExercise(w) {
  const n = w.exercises.length;
  if (!w.exercises.some((ex) => ex.sets.some((s) => s.done))) return -1;
  const last = w.lastExIndex ?? w.exercises.findLastIndex((ex) => ex.sets.some((s) => s.done));
  for (let k = 1; k <= n; k++) {
    const i = (last + k) % n;
    if (openSet(w.exercises[i]) !== -1) return i;
  }
  return -1;
}

// מנוחה לפני התרגיל הבא, או null אם אין תרגיל נוסף (או שהמנוחה היא 0 שניות)
export function betweenTimer(w, now, seconds) {
  const i = nextExercise(w);
  if (i === -1 || !seconds) return null;
  return { exIndex: i, set: openSet(w.exercises[i]), phase: 'rest', between: true, from: now, endsAt: now + seconds * 1000 };
}

// הטיימר אחרי שסומן סט בתרגיל i: מנוחה לסט הבא, או מנוחה לפני התרגיל הבא
export function timerAfterSet(w, i, now, rest, betweenRest) {
  const j = openSet(w.exercises[i]);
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
  const { name } = w.exercises[t.exIndex];
  const what = t.between || t.guessed ? `תרגיל חדש: ${name}` : name;
  return `${what} · סט ${t.set + 1} · לחץ כאן כשסיימת`;
}
