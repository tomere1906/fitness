// שרת קטן שמתזמן התראות לטלפון (Web Push), רץ ב-Cloudflare Workers בחינם.
//
// האפליקציה שולחת: "שלח התראה למכשיר הזה בשעה X" (/schedule), או "בטל" (/cancel).
// כל מכשיר מקבל "Durable Object" משלו - מעין שעון מעורר קטן בענן ששומר את המנוי
// ומעיר את עצמו בזמן (alarm), ואז שולח את ההתראה דרך שרתי אפל.
//
// סודות (לא בקוד, מוגדרים ב-Cloudflare): VAPID_PRIVATE_JWK - המפתח הפרטי לחתימה.
// משתנים (ב-wrangler.toml): VAPID_PUBLIC_KEY, VAPID_SUBJECT, ALLOWED_ORIGINS.

import { DurableObject } from 'cloudflare:workers';

export default {
  async fetch(request, env) {
    const origin = request.headers.get('Origin') || '';
    const allowed = env.ALLOWED_ORIGINS.split(',').includes(origin);
    const cors = {
      'Access-Control-Allow-Origin': allowed ? origin : 'null',
      'Access-Control-Allow-Methods': 'POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type',
    };
    if (request.method === 'OPTIONS') return new Response(null, { headers: cors });
    if (request.method !== 'POST' || !allowed) return new Response('Not allowed', { status: 403, headers: cors });

    const { pathname } = new URL(request.url);
    let body;
    try { body = await request.json(); } catch { return new Response('Bad JSON', { status: 400, headers: cors }); }

    const endpoint = body.subscription?.endpoint || body.endpoint;
    if (!endpoint || !/^https:\/\//.test(endpoint)) return new Response('Missing endpoint', { status: 400, headers: cors });

    // שעון מעורר אחד לכל מכשיר
    const stub = env.TIMERS.get(env.TIMERS.idFromName(endpoint));
    if (pathname === '/schedule') {
      const at = Number(body.at);
      // לא יותר מ-30 דקות קדימה (מנוחה ארוכה מזה כנראה טעות)
      if (!Number.isFinite(at) || at > Date.now() + 30 * 60 * 1000) {
        return new Response('Bad time', { status: 400, headers: cors });
      }
      await stub.schedule(body.subscription, at, String(body.title || '').slice(0, 100), String(body.body || '').slice(0, 200));
    } else if (pathname === '/cancel') {
      await stub.cancel();
    } else {
      return new Response('Not found', { status: 404, headers: cors });
    }
    return new Response('ok', { headers: cors });
  },
};

// ===== שעון מעורר למכשיר אחד =====

export class Timer extends DurableObject {
  async schedule(subscription, at, title, body) {
    await this.ctx.storage.put('job', { subscription, title, body });
    await this.ctx.storage.setAlarm(Math.max(at, Date.now()));
  }

  async cancel() {
    await this.ctx.storage.deleteAlarm();
    await this.ctx.storage.delete('job');
  }

  // הגיע הזמן - שולחים את ההתראה
  async alarm() {
    const job = await this.ctx.storage.get('job');
    await this.ctx.storage.delete('job');
    if (!job) return;
    const res = await sendPush(job.subscription, JSON.stringify({ title: job.title, body: job.body }), this.env);
    if (!res.ok) console.log('push failed', res.status, await res.text());
  }
}

// ===== שליחת Web Push (תקנים RFC 8291 + RFC 8292) =====

const enc = new TextEncoder();
const b64url = (bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes)))
  .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const fromB64url = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
const concat = (...parts) => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let i = 0;
  for (const p of parts) { out.set(p, i); i += p.length; }
  return out;
};

// HKDF: מפתח חדש מתוך סוד משותף
async function hkdf(salt, ikm, info, bytes) {
  const key = await crypto.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, key, bytes * 8));
}

// הצפנת תוכן ההתראה כך שרק המכשיר יוכל לקרוא אותו (aes128gcm)
async function encrypt(subscription, payload) {
  const uaPublic = fromB64url(subscription.keys.p256dh);
  const authSecret = fromB64url(subscription.keys.auth);

  const local = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
  const asPublic = new Uint8Array(await crypto.subtle.exportKey('raw', local.publicKey));
  const uaKey = await crypto.subtle.importKey('raw', uaPublic, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: uaKey }, local.privateKey, 256));

  const ikm = await hkdf(authSecret, shared, concat(enc.encode('WebPush: info\0'), uaPublic, asPublic), 32);
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const cek = await hkdf(salt, ikm, enc.encode('Content-Encoding: aes128gcm\0'), 16);
  const nonce = await hkdf(salt, ikm, enc.encode('Content-Encoding: nonce\0'), 12);

  const aesKey = await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['encrypt']);
  const plain = concat(enc.encode(payload), new Uint8Array([2])); // 2 = סוף התוכן
  const cipher = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce }, aesKey, plain));

  const header = new Uint8Array(21);
  header.set(salt, 0);
  new DataView(header.buffer).setUint32(16, 4096);
  header[20] = asPublic.length;
  return concat(header, asPublic, cipher);
}

// חתימה (VAPID): מוכיחה לאפל שההתראה באה מהשרת שלנו
async function vapidHeader(endpoint, env) {
  const aud = new URL(endpoint).origin;
  const jwtHeader = b64url(enc.encode(JSON.stringify({ typ: 'JWT', alg: 'ES256' })));
  const jwtBody = b64url(enc.encode(JSON.stringify({ aud, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: env.VAPID_SUBJECT })));
  const unsigned = `${jwtHeader}.${jwtBody}`;
  const key = await crypto.subtle.importKey('jwk', JSON.parse(env.VAPID_PRIVATE_JWK), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, enc.encode(unsigned));
  return `vapid t=${unsigned}.${b64url(sig)}, k=${env.VAPID_PUBLIC_KEY}`;
}

async function sendPush(subscription, payload, env) {
  return fetch(subscription.endpoint, {
    method: 'POST',
    headers: {
      Authorization: await vapidHeader(subscription.endpoint, env),
      'Content-Encoding': 'aes128gcm',
      'Content-Type': 'application/octet-stream',
      TTL: '60', // אם המכשיר לא זמין דקה - כבר לא רלוונטי
      Urgency: 'high',
    },
    body: await encrypt(subscription, payload),
  });
}
