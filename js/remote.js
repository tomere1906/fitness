// סנכרון האימון הפעיל עם השרת, כדי שאפשר יהיה לסמן סט בכפתור בטלפון בלי לפתוח את האפליקציה.
//
// - בכל שינוי באימון (סט, טיימר, זמן מנוחה) המצב נשלח לשרת, והוא זה ששולח את ההתראות.
// - לחיצה על הכפתור מגיעה לשרת, והוא מסמן את הסט ומתחיל מנוחה.
// - כשחוזרים לאפליקציה היא שואלת את השרת אילו לחיצות היו, ומסמנת את הסטים.
// לשרת נשלחים רק שמות התרגילים, מספר הסטים וזמני המנוחה. לא משקלים ולא היסטוריה.
import { getActiveWorkout, setActiveWorkout, onWorkoutSaved, restOf, betweenRestOf } from './storage.js';
import { PUSH_SERVER, currentSubscription, post, inOrder } from './push.js';

const KEY = 'fitness-app:remoteKey';       // המפתח הסודי של הטלפון הזה
const ACTIVE = 'fitness-app:remoteActive'; // האם יש בשרת אימון פעיל שלנו

function remoteKey() {
  let key = localStorage.getItem(KEY);
  if (!key) {
    key = [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, '0')).join('');
    localStorage.setItem(KEY, key);
  }
  return key;
}

// הכתובת שהכפתור בטלפון פונה אליה
export const buttonUrl = () => `${PUSH_SERVER}/done?k=${remoteKey()}`;

// מה שהשרת צריך לדעת כדי להמשיך את האימון לבד
function snapshot(w) {
  return {
    id: w.startedAt,
    ack: w.ack || 0, // עד איזו לחיצה על הכפתור כבר סימנו כאן
    lastExIndex: w.lastExIndex,
    betweenRest: betweenRestOf(w),
    timer: w.timer || null,
    exercises: w.exercises.map((ex) => ({ name: ex.name, group: ex.group, rest: restOf(ex), sets: ex.sets.map((s) => ({ done: s.done })) })),
  };
}

let lastSent = '';

// שולח את המצב הנוכחי לשרת, אם השתנה משהו מאז הפעם הקודמת
export function syncWorkout() {
  return inOrder(async () => {
    const w = getActiveWorkout();
    const active = localStorage.getItem(ACTIVE);

    // האימון נסגר או בוטל - גם בשרת
    if (!w) {
      if (active && await post('/sync', { key: remoteKey(), state: null })) localStorage.removeItem(ACTIVE);
      return;
    }
    if (!w.timer && !active) return; // עוד לא השתמשו בטיימר
    const sub = await currentSubscription();
    if (!sub) return;

    const body = { key: remoteKey(), subscription: sub.toJSON(), state: snapshot(w) };
    const json = JSON.stringify(body);
    if (json === lastSent) return;
    localStorage.setItem(ACTIVE, '1');
    const res = await post('/sync', body);
    if (!res) return; // אין אינטרנט - ננסה שוב בהמשך
    if (res.remote) applyRemote(res.remote); // היו לחיצות שלא ראינו: קודם מסמנים אותן, ואז שולחים שוב
    else lastSent = json;
  });
}

// שואל את השרת אם היו לחיצות על הכפתור מאז שהאפליקציה הייתה פתוחה
export function pullWorkout() {
  return inOrder(async () => {
    if (!getActiveWorkout() || !localStorage.getItem(ACTIVE)) return;
    const res = await post('/pull', { key: remoteKey() });
    if (res?.remote) applyRemote(res.remote);
  });
}

let refreshScreen = null; // מסך האימון, כשהוא פתוח, מצייר את עצמו מחדש
export function onRemoteChange(fn) { refreshScreen = fn; }

function applyRemote(remote) {
  const w = getActiveWorkout();
  const seen = w?.ack || 0;
  if (!w || remote.id !== w.startedAt || remote.n <= seen) return;
  for (const p of remote.presses) {
    const set = w.exercises[p.ex]?.sets[p.set];
    if (p.n > seen && set) set.done = true;
  }
  const t = remote.timer;
  w.timer = t && w.exercises[t.exIndex]?.sets[t.set] ? t : null;
  w.lastExIndex = remote.lastExIndex;
  w.ack = remote.n;
  setActiveWorkout(w); // שומר, וגם מאשר לשרת שראינו
  refreshScreen?.();
}

onWorkoutSaved(syncWorkout);
