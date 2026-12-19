// מסך אימון פעיל: מזינים חזרות ומשקל לכל סט, ובסוף שומרים
import {
  getPlan, planName, getActiveWorkout, setActiveWorkout,
  addSession, getLastPerformance, newId, exerciseKey, restOf, betweenRestOf,
} from './storage.js';
import {
  esc, fmtNum, toast, stepper, bindSteppers, shortDate, icon, iconChip, screenHead, emptyCard, confirmDialog, alertDialog, choiceDialog,
  lightToggleCard, lightExerciseButton, fmtClock, fmtDuration, fmtStopwatch,
} from './ui.js';
import { currentDeclineStreak, DECLINE_ALERT } from './history.js';
import { enablePush } from './push.js';
import { syncWorkout, pullWorkout, onRemoteChange } from './remote.js';
import {
  openSet, nextExercise, betweenTimer, timerAfterSet, restEnded, alertBody,
  groupOf, groupStart, groupLast, groupName, groupOpenSet, markRound,
} from './timer-logic.js';

// ===== התחלת אימון מתוך תוכנית =====
export async function startWorkout(planId) {
  const plan = getPlan(planId);
  if (!plan) return;

  const active = getActiveWorkout();
  if (active) {
    // אותו אימון כבר פתוח - פשוט ממשיכים בו
    if (active.planId === planId) {
      location.hash = '#/workout';
      return;
    }
    const ok = await confirmDialog({
      title: 'יש אימון פתוח',
      message: `האימון "${active.planName}" עוד לא נשמר. לבטל אותו ולהתחיל אימון חדש?`,
      confirmText: 'התחל אימון חדש',
      cancelText: 'השאר',
      danger: true,
    });
    if (!ok) return;
  }

  if (!plan.exercises.length) {
    toast('אין תרגילים באימון הזה', 'info');
    location.hash = `#/plans/${plan.id}`;
    return;
  }

  setActiveWorkout({
    planId: plan.id,
    planName: planName(plan),
    startedAt: new Date().toISOString(),
    exercises: plan.exercises.map((ex) => newWorkoutExercise(ex, plan.id)),
    betweenRest: plan.betweenRest, // ריק = לפי ההגדרה הכללית
    prefillRule: PREFILL_RULE,
  });
  location.hash = '#/workout';
}

// גרסת הכלל שלפיו ממלאים ערכים מראש. 2 = רק מאותו סוג אימון (מגרסה 1.6)
const PREFILL_RULE = 2;

// "פעם קודמת" ומספר הירידות מחושבים מחדש בכל פתיחה של מסך האימון,
// ולא רק ברגע שהאימון התחיל - כך הם תמיד לפי הנתונים והכללים העדכניים
function refreshFromHistory(w) {
  for (const ex of w.exercises) {
    ex.previous = getLastPerformance(ex.name, w.planId);
    ex.declineStreak = currentDeclineStreak(w.planId, ex.name);
  }

  // אימון שהתחיל בגרסה ישנה, שבה הערכים יכלו להגיע מאימון אחר:
  // בתרגילים שעוד לא סימנת בהם אף סט - ממלאים מחדש לפי הכלל הנוכחי
  if ((w.prefillRule || 1) < PREFILL_RULE) {
    const plan = getPlan(w.planId);
    w.exercises = w.exercises.map((ex) => {
      if (ex.sets.some((s) => s.done)) return ex;
      const pe = plan?.exercises.find((p) => p.id === ex.exerciseId)
        || plan?.exercises.find((p) => exerciseKey(p.name) === exerciseKey(ex.name));
      return pe ? newWorkoutExercise(pe, w.planId) : ex;
    });
    w.prefillRule = PREFILL_RULE;
  }

  setActiveWorkout(w);
}

// תרגיל באימון הפעיל, מתוך תרגיל בתוכנית
function newWorkoutExercise(ex, planId) {
  const last = getLastPerformance(ex.name, planId);
  return {
    exerciseId: ex.id, // כדי לדעת לאיזה תרגיל בתוכנית הוא שייך
    group: ex.group, // סופר-סט (תרגילים צמודים עם אותו group)
    name: ex.name.trim() || 'תרגיל ללא שם',
    planned: { sets: ex.sets, reps: ex.reps, weight: ex.weight, rest: restOf(ex) },
    rest: restOf(ex), // זמן המנוחה בין סטים - אפשר לשנות באימון עצמו
    previous: last,
    declineStreak: currentDeclineStreak(planId, ex.name),
    // כל סט ממולא מראש: מה שעשית בפעם הקודמת, ואם אין - מה שמתוכנן
    sets: Array.from({ length: ex.sets }, (_, j) => {
      const prev = last?.sets[j];
      return {
        weight: prev ? prev.weight : ex.weight,
        reps: prev ? prev.reps : ex.reps,
        done: false,
      };
    }),
  };
}

// ===== עדכון אימון פעיל כשהתוכנית שלו משתנה =====
// נקרא מעורך התוכנית בכל שינוי. מעדכן רק סטים שעוד לא סומנו כבוצעו,
// ורק את הערך שהשתנה (אם שינית משקל - החזרות שמילאנו מהפעם הקודמת נשארות)
export function syncActiveWorkout(plan) {
  const w = getActiveWorkout();
  if (!w || w.planId !== plan.id) return;

  const findCurrent = (pe) => w.exercises.find((ex) => ex.exerciseId === pe.id)
    // אימון שהתחיל לפני שהוספנו exerciseId - מזהים לפי השם
    || w.exercises.find((ex) => !ex.exerciseId && exerciseKey(ex.name) === exerciseKey(pe.name));

  // התרגילים באימון שעדיין קיימים בתוכנית
  const matched = new Set(plan.exercises.map(findCurrent).filter(Boolean));

  const synced = plan.exercises.map((pe) => {
    const ex = findCurrent(pe);
    if (!ex) return newWorkoutExercise(pe, plan.id); // תרגיל שנוסף לתוכנית עכשיו

    const old = ex.planned;
    let sets = ex.sets.map((s) => (s.done ? s : {
      ...s,
      weight: pe.weight !== old.weight ? pe.weight : s.weight,
      reps: pe.reps !== old.reps ? pe.reps : s.reps,
    }));

    // מספר הסטים השתנה בתוכנית: מתאימים את האימון למספר החדש,
    // אבל אף פעם לא פחות מהסטים שכבר בוצעו
    if (pe.sets !== old.sets) {
      const target = Math.max(pe.sets, sets.filter((s) => s.done).length, 1);
      while (sets.length < target) sets.push({ weight: pe.weight, reps: pe.reps, done: false });
      // מורידים מהסוף, רק סטים שעוד לא בוצעו
      for (let k = sets.length - 1; k >= 0 && sets.length > target; k--) {
        if (!sets[k].done) sets.splice(k, 1);
      }
    }

    return {
      ...ex,
      exerciseId: pe.id,
      group: pe.group,
      name: pe.name.trim() || ex.name,
      planned: { sets: pe.sets, reps: pe.reps, weight: pe.weight, rest: restOf(pe) },
      // זמן מנוחה: אם שינית אותו בתוכנית - מתעדכן; אחרת נשאר מה שקבעת באימון
      rest: restOf(pe) !== restOf(old) ? restOf(pe) : restOf(ex),
      sets,
    };
  });

  // תרגיל שנמחק מהתוכנית: נשאר באימון רק אם כבר ביצעת בו סטים
  const kept = w.exercises.filter((ex) => !matched.has(ex) && ex.sets.some((s) => s.done));

  w.planName = planName(plan);
  w.betweenRest = plan.betweenRest;
  w.exercises = [...synced, ...kept];
  setActiveWorkout(w);
}

// ===== כניסה מהתראה =====
// לחיצה על ההתראה מוקדם מזה (אחרי סוף המנוחה) היא כנראה סתם הצצה, ולא "סיימתי"
const MIN_SET_MS = 10000;

// לחיצה על ההתראה של סוף המנוחה פירושה "סיימתי את הסט הזה"
let pendingTap = null;    // הטקסט של ההתראה, עד שמסך האימון מטפל בה
let handleTap = null;     // הטיפול של מסך האימון, כשהוא פתוח

export function openFromAlert(body) {
  if (!getActiveWorkout()) return;
  pendingTap = body;
  if (location.hash === '#/workout' && handleTap) handleTap();
  else location.hash = '#/workout';
}

// ===== המסך (#/workout) =====
export function renderWorkout(root) {
  const w = getActiveWorkout();
  if (!w) {
    root.innerHTML = emptyCard('dumbbell', 'אין אימון פעיל כרגע', 'התחל אימון ממסך "היום" או מלשונית "תוכניות".',
      `<a class="btn btn-primary" href="#/today">למסך היום</a>`);
    return;
  }
  refreshFromHistory(w);

  root.innerHTML = `
    ${screenHead(esc(w.planName), `<span class="workout-clock">${icon('timer')}<span id="elapsed">${fmtStopwatch(elapsedSeconds(w))}</span></span>`, true)}
    <div class="card progress-card head-extra">
      <div class="progress-top">
        <span class="label">התקדמות</span>
        <span class="progress-count" id="progress"></span>
      </div>
      <div class="bar"><div class="bar-fill" id="progress-bar"></div></div>
      <!-- טיימר: מופיע כשמתחילים תרגיל עם ▶ -->
      <div class="timer" id="timer" hidden>
        <div class="timer-main">
          <div class="timer-label" id="timer-label"></div>
          <div class="timer-clock" id="timer-clock">0:00</div>
        </div>
        <div class="timer-actions" id="timer-actions"></div>
      </div>
      <!-- כשאין טיימר פעיל: מנוחה לפני התרגיל הבא -->
      <button class="btn btn-soft btn-block between-btn" id="between-btn" hidden></button>
    </div>
    ${lightToggleCard(!!w.light)}
    ${w.exercises.map((ex, i) => `
      <section class="${exClass(w, ex)}" data-ex="${i}">${exerciseHtml(ex, w)}</section>`).join('')}
    <div class="footer-actions">
      <button class="btn btn-primary btn-lg btn-block btn-glow" data-action="finish">${icon('check')} סיים ושמור אימון</button>
      <button class="btn btn-danger btn-block" data-action="cancel">${icon('x')} בטל אימון</button>
    </div>
  `;
  updateProgress(root, w);

  // מאיזה תרגיל ואיזה סט הגיע האירוע
  const where = (el) => ({
    ex: w.exercises[Number(el.closest('.ex').dataset.ex)],
    i: Number(el.closest('.ex').dataset.ex),
    exEl: el.closest('.ex'),
    j: el.closest('.set-row') ? Number(el.closest('.set-row').dataset.set) : -1,
  });

  // שינוי משקל / חזרות / זמן מנוחה
  bindSteppers(root, (stepperEl, value) => {
    const { ex, j } = where(stepperEl);
    if (stepperEl.dataset.field === 'rest') ex.rest = value;
    else ex.sets[j][stepperEl.dataset.field] = value;
    setActiveWorkout(w);
  });

  // מציירים מחדש את כרטיס התרגיל (ואת הסימון "קל" שלו)
  const redraw = (exEl, ex) => {
    exEl.className = exClass(w, ex);
    exEl.innerHTML = exerciseHtml(ex, w);
  };
  const redrawIndex = (i) => {
    const el = root.querySelector(`.ex[data-ex="${i}"]`);
    if (el && w.exercises[i]) redraw(el, w.exercises[i]);
  };

  // ===== טיימר =====
  // w.timer מתואר ב-js/timer-logic.js, ושם גם הכללים. כל שמירה של האימון נשלחת גם לשרת,
  // והוא שולח את ההתראה בסוף המנוחה (js/remote.js).
  // הזמנים נשמרים כשעה מדויקת (ולא "כמה נשאר"), כך שהטיימר נכון גם אחרי שהאפליקציה הייתה ברקע

  function setTimer(next) {
    const prevIndex = w.timer ? w.timer.exIndex : null;
    w.timer = next;
    setActiveWorkout(w);
    // בסופר-סט: כל הכרטיסים בקבוצה
    if (prevIndex !== null) groupOf(w, prevIndex).forEach(redrawIndex);
    if (next && next.exIndex !== prevIndex) groupOf(w, next.exIndex).forEach(redrawIndex);
    drawTimer(true);
    if (next) keepAwake(); else releaseAwake();
  }

  const stopTimer = () => setTimer(null);

  // ▶ בתרגיל: מתחילים את הסט הראשון שעוד לא בוצע
  function startExercise(i) {
    i = groupStart(w, i); // בסופר-סט: הטיימר על כל הקבוצה
    const j = groupOpenSet(w, i);
    if (j === -1) {
      toast('כל הסטים בתרגיל הזה כבר בוצעו', 'info');
      return;
    }
    unlockSound();
    enablePush().then(syncWorkout); // בפעם הראשונה: האייפון שואל אם לאשר התראות
    setTimer({ exIndex: i, phase: 'set', set: j, startedAt: Date.now() });
  }

  // מנוחה בין תרגילים: בסופה נשלחת התראה, והשעון של התרגיל הבא מתחיל לבד
  function startBetweenRest() {
    unlockSound();
    enablePush().then(syncWorkout); // בפעם הראשונה: האייפון שואל אם לאשר התראות
    setTimer(betweenTimer(w, Date.now(), betweenRestOf(w)));
  }

  // האם אפשר להחליף את התרגיל שהאפליקציה ניחשה: במנוחה בין תרגילים,
  // וגם אחרי שהשעון שלו כבר התחיל לבד - כל עוד לא סומן בו סט באמצעות הטיימר
  // התרגילים (או הסופר-סטים) שעוד נשארו בהם סטים: [התרגיל הראשון בכל אחד]
  const openGroups = () => w.exercises.map((_, i) => i)
    .filter((i) => groupStart(w, i) === i && groupOpenSet(w, i) !== -1);
  const canSwap = (t) => !!(t && (t.between || t.guessed)) && openGroups().length > 1; // יש במה להחליף

  // "עשיתי סדר אחר היום": בוחרים איזה תרגיל באמת הבא. הסדר בתוכנית לא משתנה
  async function swapNext() {
    if (!canSwap(w.timer)) return;
    const id = await choiceDialog({
      title: 'מה התרגיל הבא?',
      iconName: 'dumbbell',
      choices: openGroups().map((i) => ({
        id: String(i), text: groupName(w, i), style: i === w.timer?.exIndex ? 'primary' : 'secondary',
      })),
    });
    // בזמן שהחלון היה פתוח הטיימר אולי נעצר, או שהמנוחה נגמרה
    const t = w.timer;
    if (id === null || !canSwap(t)) return;
    const i = Number(id);
    setTimer({ ...t, exIndex: i, set: groupOpenSet(w, i) });
  }

  // המנוחה נגמרה: מתחיל השעון של הסט הבא
  const endRest = () => setTimer(restEnded(w.timer));

  // "סט הושלם": מסמן את הסט שבביצוע ומתחיל מנוחה
  // בסופר-סט: מסמן סט בכל אחד מהתרגילים. מחזיר מה סומן
  function completeSet() {
    const t = w.timer;
    const marked = markRound(w, t.exIndex);
    setActiveWorkout(w);
    marked.forEach((m) => redrawIndex(m.ex));
    updateProgress(root, w);
    afterSetDone(t.exIndex);
    return marked;
  }

  // לחצת על ההתראה. מסמנים רק אם היא של הסט שבביצוע עכשיו - התראה ישנה רק פותחת את האפליקציה
  handleTap = () => {
    const body = pendingTap;
    pendingTap = null;
    if (w.timer?.phase === 'rest' && Date.now() >= w.timer.endsAt) endRest();
    const t = w.timer;
    if (!t || t.phase !== 'set' || alertBody(w, t) !== body) return;
    if (Date.now() - t.startedAt < MIN_SET_MS) {
      toast('הסט עוד לא סומן, רק התחיל', 'info');
      return;
    }
    const before = w.lastExIndex;
    const marked = completeSet();
    toast(`${groupName(w, t.exIndex)}: סט ${t.set + 1} סומן`, 'circle-check', {
      text: 'בטל',
      onClick: () => {
        marked.forEach((m) => { w.exercises[m.ex].sets[m.set].done = false; });
        w.lastExIndex = before;
        setTimer(t); // חוזרים לשעון של הסט, כאילו לא נלחץ
        marked.forEach((m) => redrawIndex(m.ex));
        updateProgress(root, w);
      },
    });
  };

  // אחרי שסט סומן כבוצע: אם התרגיל בטיימר - מתחילה מנוחה עד הסט הבא, או לפני התרגיל הבא
  // אחרי שסומן סט מתחילה מנוחה - גם אם לא הפעלת את הטיימר עם ▶.
  // (אם הטיימר רץ על תרגיל אחר - לא נוגעים בו)
  function afterSetDone(i) {
    i = groupStart(w, i);
    const t = w.timer;
    if (t && t.exIndex !== i) return;
    const round = groupOpenSet(w, i);
    if (t && round !== -1 && round <= t.set) return; // הסבב עוד לא הושלם
    if (!t) {
      unlockSound();
      enablePush().then(syncWorkout); // בפעם הראשונה: האייפון שואל אם לאשר התראות
    }
    if (round === -1) toast(`${groupName(w, i)}: כל הסטים בוצעו`);
    setTimer(timerAfterSet(w, i, Date.now(), restOf(w.exercises[groupLast(w, i)]), betweenRestOf(w)));
  }

  // ציור התיבה בכותרת. force = לצייר מחדש גם את הכפתורים
  function drawTimer(force) {
    const box = document.getElementById('timer');
    if (!box) return;
    const t = w.timer;
    box.hidden = !t;
    const betweenBtn = document.getElementById('between-btn');
    const next = t || !betweenRestOf(w) ? -1 : nextExercise(w);
    betweenBtn.hidden = next === -1;
    if (next !== -1 && (force || !betweenBtn.innerHTML)) {
      betweenBtn.innerHTML = `${icon('timer')} מנוחה בין תרגילים · ${fmtClock(betweenRestOf(w))}`;
    }
    if (!t) return;
    const ex = { name: groupName(w, t.exIndex) }; // בסופר-סט: כל השמות
    const resting = t.phase === 'rest';

    if (force || box.dataset.phase !== t.phase) {
      box.dataset.phase = t.phase;
      box.classList.toggle('is-rest', resting);
      const text = t.between
        ? `הבא: ${ex.name}`
        : resting ? `מנוחה · אחריה סט ${t.set + 1} ב${ex.name}`
        : `${ex.name} · סט ${t.set + 1}`;
      document.getElementById('timer-label').innerHTML = canSwap(t)
        ? `<button class="timer-swap" data-timer="swap"><span>${esc(text)}</span> <b>החלף</b></button>`
        : esc(text);
      document.getElementById('timer-actions').innerHTML = resting
        ? `<button class="timer-btn" data-timer="minus" aria-label="פחות 15 שניות">−15</button>
           <button class="timer-btn" data-timer="plus" aria-label="עוד 15 שניות">+15</button>
           <button class="timer-btn timer-stop" data-timer="stop" aria-label="עצור טיימר">${icon('square')}</button>`
        : `<button class="btn btn-primary btn-sm" data-timer="set-done">${icon('check')} סט הושלם</button>
           <button class="timer-btn timer-stop" data-timer="stop" aria-label="עצור טיימר">${icon('square')}</button>`;
    }

    const seconds = resting
      ? Math.ceil((t.endsAt - Date.now()) / 1000)
      : Math.floor((Date.now() - t.startedAt) / 1000);
    document.getElementById('timer-clock').textContent = fmtClock(seconds);
  }

  // כפתורי הטיימר (התיבה עוברת לכותרת הקבועה, לכן המאזין עליה ולא על root)
  root.querySelector('.progress-card').addEventListener('click', (e) => {
    if (e.target.closest('#between-btn')) {
      startBetweenRest();
      return;
    }
    const btn = e.target.closest('[data-timer]');
    const t = w.timer;
    if (!btn || !t) return;
    const action = btn.dataset.timer;

    if (action === 'stop') stopTimer();
    if (action === 'swap') swapNext();

    if ((action === 'minus' || action === 'plus') && t.phase === 'rest') {
      t.endsAt = Math.max(Date.now(), t.endsAt + (action === 'plus' ? 15000 : -15000));
      setActiveWorkout(w);
      drawTimer(false);
    }

    // "סט הושלם" - מסמן את הסט הנוכחי ומתחיל מנוחה
    if (action === 'set-done' && t.phase === 'set') {
      completeSet();
    }
  });

  // שעון שמתעדכן 4 פעמים בשנייה. כשהמנוחה נגמרת - צליל, ומתחיל השעון של הסט הבא
  let ticks = 0;
  const tickId = setInterval(() => {
    if (!document.body.contains(root)) {
      clearInterval(tickId); // יצאת ממסך האימון
      if (handleTap === myTapHandler) {
        handleTap = null;
        onRemoteChange(null);
      }
      return;
    }
    const elapsed = document.getElementById('elapsed');
    if (elapsed) elapsed.textContent = fmtStopwatch(elapsedSeconds(w));
    const t = w.timer;
    // כל 4 שניות: לשלוח מה שלא נשלח (אם לא הייתה קליטה), ולבדוק אם לחצת על הכפתור בטלפון
    if (++ticks % 16 === 0 && document.visibilityState === 'visible') {
      syncWorkout();
      if (t) pullWorkout();
    }
    if (t && t.phase === 'rest' && Date.now() >= t.endsAt) {
      endRest();
      ring();
      root.querySelector(`.ex[data-ex="${t.exIndex}"] .set-row[data-set="${t.set}"]`)
        ?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    } else {
      drawTimer(false);
    }
  }, 250);
  drawTimer(true);
  const myTapHandler = handleTap;
  // סטים שסומנו בכפתור בטלפון: מציירים מחדש את התרגילים, ההתקדמות והטיימר
  onRemoteChange(() => {
    w.exercises.forEach((_, i) => redrawIndex(i));
    updateProgress(root, w);
    drawTimer(true);
  });
  if (pendingTap) handleTap();
  if (w.timer) keepAwake();

  // מתג "אימון קל" לכל האימון
  root.addEventListener('change', (e) => {
    if (e.target.dataset.light !== 'workout') return;
    w.light = e.target.checked;
    setActiveWorkout(w);
    e.target.closest('.light-card').classList.toggle('is-on', w.light);
    e.target.closest('.light-card').querySelector('.icon-chip').className = `icon-chip chip-${w.light ? 'cyan' : 'muted'}`;
    root.querySelectorAll('.ex').forEach((exEl) => redraw(exEl, w.exercises[Number(exEl.dataset.ex)]));
  });

  root.addEventListener('click', async (e) => {
    const btn = e.target.closest('[data-action]');
    if (!btn) return;
    const action = btn.dataset.action;

    // סימון סט. בסופר-סט: אותו סט מסומן (או מבוטל) בכל התרגילים בקבוצה
    if (action === 'toggle') {
      const { ex, i, j } = where(btn);
      const done = !ex.sets[j].done;
      const group = groupOf(w, i);
      for (const k of group) if (w.exercises[k].sets[j]) w.exercises[k].sets[j].done = done;
      if (done) w.lastExIndex = groupLast(w, i); // ממנו מחשבים מה "התרגיל הבא"
      setActiveWorkout(w);
      group.forEach(redrawIndex); // הסימון, צבע האייקון, והסט הבא שמודגש
      updateProgress(root, w);
      if (done) afterSetDone(i);
      // ביטלת סימון בזמן שהמנוחה שלו רצה - המנוחה כבר לא נכונה
      else if (w.timer && w.timer.exIndex === groupStart(w, i)) stopTimer();
    }

    // ▶ / ⏹ בתרגיל
    if (action === 'ex-play') {
      const { i } = where(btn);
      if (w.timer && w.timer.exIndex === groupStart(w, i)) stopTimer();
      else startExercise(i);
    }

    // כפתור "קל" לתרגיל בודד
    if (action === 'light-ex') {
      const { ex, exEl } = where(btn);
      ex.light = !ex.light;
      setActiveWorkout(w);
      redraw(exEl, ex);
    }

    // סימון כל הסטים בתרגיל בלחיצה אחת (עם הערכים שכבר מופיעים בהם).
    // אם כולם כבר מסומנים - הלחיצה מבטלת את הסימון
    if (action === 'all-done') {
      const { ex, i } = where(btn);
      const markDone = !ex.sets.every((s) => s.done);
      const group = groupOf(w, i); // בסופר-סט: כל התרגילים בקבוצה
      for (const k of group) w.exercises[k].sets.forEach((s) => { s.done = markDone; });
      if (markDone) w.lastExIndex = groupLast(w, i);
      setActiveWorkout(w);
      group.forEach(redrawIndex);
      updateProgress(root, w);
      if (markDone) afterSetDone(i); // אם הטיימר על התרגיל הזה - עוברים למנוחה לפני הבא
    }

    if (action === 'add-set') {
      const { ex, exEl } = where(btn);
      const last = ex.sets[ex.sets.length - 1] || ex.planned;
      ex.sets.push({ weight: last.weight, reps: last.reps, done: false });
      setActiveWorkout(w);
      redraw(exEl, ex);
      updateProgress(root, w);
    }

    if (action === 'remove-set') {
      const { ex, exEl } = where(btn);
      if (ex.sets.length <= 1) return;
      if (ex.sets[ex.sets.length - 1].done
        && !(await confirmDialog({ title: 'להסיר את הסט האחרון?', message: 'הוא כבר סומן כבוצע.', confirmText: 'הסר', danger: true }))) return;
      ex.sets.pop();
      setActiveWorkout(w);
      redraw(exEl, ex);
      updateProgress(root, w);
    }

    if (action === 'finish') finishWorkout(w);

    if (action === 'cancel') {
      const ok = await confirmDialog({
        title: 'לבטל את האימון?',
        message: 'מה שהזנת באימון הזה לא יישמר.',
        confirmText: 'בטל אימון',
        cancelText: 'המשך להתאמן',
        danger: true,
      });
      if (!ok) return;
      releaseAwake();
      setActiveWorkout(null);
      location.hash = '#/today';
    }
  });
}

// ===== מסך דולק וצליל =====

// המסך לא נכבה כל עוד הטיימר פועל (כך האפליקציה נשארת פעילה בזמן האימון)
let wakeLock = null;
async function keepAwake() {
  try {
    if (!wakeLock && 'wakeLock' in navigator && document.visibilityState === 'visible') {
      wakeLock = await navigator.wakeLock.request('screen');
      wakeLock.addEventListener('release', () => { wakeLock = null; });
    }
  } catch { /* לא נתמך / לא אושר - לא נורא */ }
}
function releaseAwake() {
  wakeLock?.release();
  wakeLock = null;
}
// כשחוזרים לאפליקציה, הטלפון משחרר את "המסך דולק" - מבקשים שוב
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && getActiveWorkout()?.timer) keepAwake();
});

// צליל בסוף המנוחה. באייפון צליל אפשר להשמיע רק אחרי לחיצה - לכן "מפעילים" אותו בלחיצה על ▶
let audio = null;
function unlockSound() {
  try {
    audio ||= new (window.AudioContext || window.webkitAudioContext)();
    audio.resume();
  } catch { /* אין צליל - לא נורא */ }
}
// שלושה צפצופים קצרים
function ring() {
  if (!audio) return;
  const t0 = audio.currentTime;
  for (let k = 0; k < 3; k++) {
    const osc = audio.createOscillator();
    const gain = audio.createGain();
    osc.frequency.value = 880;
    gain.gain.setValueAtTime(0.0001, t0 + k * 0.25);
    gain.gain.exponentialRampToValueAtTime(0.5, t0 + k * 0.25 + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + k * 0.25 + 0.18);
    osc.connect(gain).connect(audio.destination);
    osc.start(t0 + k * 0.25);
    osc.stop(t0 + k * 0.25 + 0.2);
  }
}

// גולל אל הסט הראשון שעוד לא סומן, ומדגיש אותו לרגע
function jumpToFirstOpenSet() {
  const row = document.querySelector('.set-row:not(.done)');
  if (!row) return;
  row.scrollIntoView({ behavior: 'smooth', block: 'center' });
  row.classList.remove('highlight');
  void row.offsetWidth; // מאפשר להפעיל את האנימציה שוב גם אם כבר הודגש קודם
  row.classList.add('highlight');
}

// כמה שניות עברו מאז "התחל אימון"
const elapsedSeconds = (w) => Math.max(0, Math.round((Date.now() - new Date(w.startedAt)) / 1000));

async function finishWorkout(w) {
  const all = w.exercises.flatMap((ex) => ex.sets);
  const done = all.filter((s) => s.done).length;

  if (done === 0) {
    await alertDialog('עוד לא סימנת אף סט', 'לחץ על מספר הסט כדי לסמן אותו כבוצע.');
    jumpToFirstOpenSet();
    return;
  }
  if (done < all.length) {
    const open = all.length - done;
    const choice = await choiceDialog({
      title: open === 1 ? 'נשאר סט אחד לא מסומן' : `נשארו ${open} סטים לא מסומנים`,
      message: 'לקפוץ לסט הראשון שלא סימנת, או לשמור רק את מה שסימנת?',
      iconName: 'triangle-alert',
      color: 'orange',
      choices: [
        { id: 'jump', text: 'קח אותי לשם', style: 'primary' },
        { id: 'save', text: 'שמור רק מה שסימנתי', style: 'secondary' },
        { id: 'back', text: 'ביטול', style: 'ghost' },
      ],
    });
    if (choice === 'jump') jumpToFirstOpenSet();
    if (choice !== 'save') return;
  }

  const duration = elapsedSeconds(w);
  addSession({
    id: newId(),
    planId: w.planId,
    planName: w.planName,
    date: w.startedAt,
    duration,
    light: !!w.light, // אימון קל - לא נכנס להשוואות
    exercises: w.exercises
      .map((ex) => ({
        name: ex.name,
        light: !!ex.light, // תרגיל קל - לא נכנס להשוואות
        planned: ex.planned, // מה שתוכנן - כדי להשוות אליו בהיסטוריה
        sets: ex.sets.filter((s) => s.done).map((s) => ({ weight: s.weight, reps: s.reps })),
      }))
      .filter((ex) => ex.sets.length),
  });
  releaseAwake();
  setActiveWorkout(null);
  toast(`האימון נשמר · ${fmtDuration(duration)}`);
  location.hash = '#/today';
}

function updateProgress(root, w) {
  const all = w.exercises.flatMap((ex) => ex.sets);
  const done = all.filter((s) => s.done).length;
  document.getElementById('progress').textContent = `${done} מתוך ${all.length} סטים`;
  document.getElementById('progress-bar').style.width = `${(done / all.length) * 100}%`;
}

// ===== HTML של תרגיל אחד =====
const isLight = (w, ex) => !!(w.light || ex.light);
const exClass = (w, ex) => {
  const i = w.exercises.indexOf(ex);
  const group = groupOf(w, i);
  const pos = group.length < 2 ? '' : `in-group ${group[0] === i ? 'group-first' : ''} ${group.at(-1) === i ? 'group-last' : ''}`;
  return `card ex ${isLight(w, ex) ? 'is-light' : ''} ${pos}`;
};

function exerciseHtml(ex, w) {
  const p = ex.planned;
  const light = isLight(w, ex);
  // האם הטיימר רץ על התרגיל הזה
  const i = w.exercises.indexOf(ex);
  const t = w.timer && w.timer.exIndex === groupStart(w, i) ? w.timer : null;
  const current = t ? openSet(ex) : -1; // הסט הבא בתרגיל הזה, כשהטיימר עליו
  const group = groupOf(w, i);
  return `
    ${group.length > 1 && group[0] === i ? `
      <div class="superset-tag">${icon('link')} סופר סט · ${group.length} תרגילים · סימון סט מסמן את כולם</div>` : ''}
    <div class="row-card ex-head">
      ${iconChip('dumbbell', ex.sets.every((s) => s.done) ? 'green' : 'muted')}
      <div class="grow">
        <div class="card-title">${esc(ex.name)}</div>
        <div class="label">מתוכנן: ${p.sets} סטים × ${p.reps} חזרות${p.weight ? ` · ${fmtNum(p.weight)} ק״ג` : ''}</div>
      </div>
      <button class="play-btn ${t ? 'is-playing' : ''}" data-action="ex-play"
              aria-label="${t ? 'עצור טיימר' : 'התחל תרגיל'}">${icon(t ? 'square' : 'play')}</button>
    </div>
    <div class="ex-tools">
      ${lightExerciseButton(light, !!w.light)}
      <div class="rest-stepper">
        ${icon('timer')}
        ${stepper({ field: 'rest', value: restOf(ex), step: 15, min: 0, label: 'מנוחה (שנ׳)' })}
      </div>
    </div>
    ${light ? `
      <div class="light-note small">${icon('feather')} תרגיל קל: מה שתעשה יישמר, אבל לא יושווה ולא ייחשב ירידה</div>`
    : ex.declineStreak >= DECLINE_ALERT ? `
      <div class="trend-alert small">${icon('triangle-alert')} ירידה ב-${ex.declineStreak} האימונים האחרונים ברצף. היום המטרה: לא לרדת.</div>` : ''}
    ${ex.previous ? `
      <div class="ex-prev small">פעם קודמת (${shortDate(ex.previous.date)}): ${formatSets(ex.previous.sets)}</div>` : ''}

    <div class="set-grid set-head">
      <span>סט</span><span>משקל (ק״ג)</span><span>חזרות</span>
    </div>
    ${ex.sets.map((s, j) => `
      <div class="set-grid set-row ${s.done ? 'done' : ''} ${j === current ? `is-${t.phase === 'set' ? 'current' : 'next'}` : ''}" data-set="${j}">
        <button class="set-done" data-action="toggle" aria-label="סט ${j + 1} - סמן כבוצע">${s.done ? icon('check') : j + 1}</button>
        ${stepper({ field: 'weight', value: s.weight, step: 2.5, decimal: true })}
        ${stepper({ field: 'reps', value: s.reps })}
      </div>`).join('')}

    ${ex.sets.every((s) => s.done)
      ? `<button class="btn btn-ghost btn-block all-done-btn" data-action="all-done">בטל סימון של כל הסטים</button>`
      : `<button class="btn btn-soft btn-block all-done-btn" data-action="all-done">${icon('check-check')} סמן את כל הסטים כבוצעו</button>`}

    <div class="ex-actions">
      <button class="btn btn-ghost" data-action="remove-set">${icon('minus')} הסר סט</button>
      <button class="btn btn-ghost" data-action="add-set">${icon('plus')} הוסף סט</button>
    </div>`;
}

// "40 ק״ג: 10, 10, 8 חזרות" או "40 ק״ג × 10 · 45 ק״ג × 8"
function formatSets(sets) {
  const sameWeight = sets.every((s) => s.weight === sets[0].weight);
  if (sameWeight) {
    const reps = `${sets.map((s) => s.reps).join(', ')} חזרות`;
    return sets[0].weight ? `${fmtNum(sets[0].weight)} ק״ג: ${reps}` : reps;
  }
  return sets.map((s) => `${fmtNum(s.weight)} ק״ג × ${s.reps}`).join(' · ');
}
