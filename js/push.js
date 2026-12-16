// התראות גם כשהטלפון נעול (Web Push).
//
// אפליקציית אינטרנט לא יכולה לתזמן התראה בעצמה כשהיא ברקע - אפל עוצרת אותה.
// לכן שרת קטן (ב-Cloudflare, בתיקייה push-server) יודע מתי המנוחה נגמרת (ראה js/remote.js).
// השרת שולח את ההתראה דרך אפל, והטלפון מציג אותה גם כשהוא נעול.
// עובד באייפון עם iOS 16.4 ומעלה, רק באפליקציה שהוספה למסך הבית.

// כתובת השרת והמפתח הציבורי שלו (המפתח הפרטי שמור רק בשרת)
export const PUSH_SERVER = 'https://fitness-timer.tomere-fitness.workers.dev';
const VAPID_PUBLIC_KEY = 'BIbPMUXuEPXEIGMhe4FQtwWynNdTjeXMA2_cGtgUoIoUJ1o72eY0X-QEPysGubTd0_bxvuvomqVTQCGdPQ2Zk0U';

export function pushSupported() {
  return !!PUSH_SERVER && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
}

// "BPq..." (base64url) → בייטים
function b64urlToBytes(b64) {
  const s = atob(b64.replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(s, (c) => c.charCodeAt(0));
}

async function registration() {
  // במחשב בזמן פיתוח אין Service Worker - אז אין גם התראות
  return navigator.serviceWorker.getRegistration();
}

// מבקש רשות להתראות (רק בפעם הראשונה) ונרשם לקבלת התראות.
// חייב להיקרא מתוך לחיצה של המשתמש - אחרת האייפון לא מציג את בקשת הרשות.
// מחזיר true אם ההתראות פעילות
export async function enablePush() {
  if (!pushSupported()) return false;
  try {
    if (Notification.permission === 'default') await Notification.requestPermission();
    if (Notification.permission !== 'granted') return false;
    const reg = await registration();
    if (!reg) return false;
    if (!(await reg.pushManager.getSubscription())) {
      await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64urlToBytes(VAPID_PUBLIC_KEY) });
    }
    return true;
  } catch (err) {
    console.warn('הרשמה להתראות נכשלה', err);
    return false;
  }
}

export async function currentSubscription() {
  if (!pushSupported() || Notification.permission !== 'granted') return null;
  const reg = await registration();
  return reg ? reg.pushManager.getSubscription() : null;
}

// הבקשות נשלחות אחת אחרי השנייה, כדי שיגיעו לשרת לפי הסדר (למשל בלחיצות מהירות על +15)
let queue = Promise.resolve();
export function inOrder(task) {
  queue = queue.then(task, task);
  return queue;
}

// הלחיצה האחרונה על התראה: { body, at }, או null. כל לחיצה נקראת פעם אחת בלבד
export async function takeAlertTap() {
  try {
    const cache = await caches.open('fitness-tap');
    const saved = await cache.match('./alert-tap');
    if (!saved || !(await cache.delete('./alert-tap'))) return null;
    const tap = await saved.json();
    return Date.now() - tap.at < 60000 ? tap : null; // לחיצה ישנה כבר לא רלוונטית
  } catch {
    return null;
  }
}

// שולח בקשה לשרת ומחזיר את התשובה, או null אם לא הצליח
export async function post(path, body) {
  try {
    const res = await fetch(PUSH_SERVER + path, {
      method: 'POST',
      // טקסט רגיל חוסך לדפדפן בקשת הכנה, ו-keepalive נותן לבקשה להסתיים
      // גם אם נעלת את הטלפון מיד אחרי הלחיצה
      headers: { 'Content-Type': 'text/plain' },
      keepalive: true,
      signal: AbortSignal.timeout(5000), // קליטה גרועה: לא נתקעים
      body: JSON.stringify(body),
    });
    return res.ok ? await res.json() : null;
  } catch (err) {
    console.warn('השרת לא זמין (אולי אין אינטרנט)', err);
    return null;
  }
}

