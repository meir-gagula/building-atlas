// The contractor's page. Everything it shows came inside the link; nothing is sent anywhere
// except the WhatsApp messages the contractor chooses to send.
import { unpackData } from './workflow.js';

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const ST = { none: 'לא התחיל', work: 'בעבודה', check: 'ממתין לבדיקה', ok: 'אושר', defect: 'יש ליקוי' };
const INS = { pending: 'לא נבדק', passed: 'עבר', failed: 'לא עבר' };

async function main() {
  const app = document.getElementById('app');
  let d;
  try { d = await unpackData(location.hash.slice(1)); } catch { app.innerHTML = '<p class="err">הקישור לא שלם. כדאי לבקש ממנהל העבודה קישור חדש.</p>'; return; }
  const wa = text => `https://wa.me/${d.m || ''}?text=${encodeURIComponent(text)}`;
  const day = new Date(d.d).toLocaleDateString('he-IL');
  document.title = `${d.t}: ${d.p}`;
  app.innerHTML = `
    <header><small>${esc(d.p)}, מצב ליום ${esc(day)}</small><h1>${esc(d.s)}, ${esc(d.t)}</h1></header>
    <main>
      <section><h2>הקומות שלך</h2>
        ${d.f.map(([name, s, note, bl, hand]) => `<div class="fl"><b>${esc(name)}</b><span class="st ${s}">${ST[s] || s}</span>
          ${s === 'work' || s === 'defect' ? `<a class="btn" href="${wa(`${d.s} (${d.t}): סיימתי ב${name}. אפשר לבדוק.`)}">סיימתי</a>` : ''}
          ${note ? `<div class="note">${esc(note)}</div>` : ''}
          ${bl && s === 'work' ? `<div class="warn">לפני שנכנסים: ${esc(bl)} עוד לא אושרו בקומה הזו.</div>` : ''}
          ${s === 'work' && !hand ? '<div class="note">קבלת השטח עוד לא נרשמה. כדאי לעבור עליה עם מנהל העבודה.</div>' : ''}</div>`).join('')}
      </section>
      ${d.k.length ? `<section><h2>משימות וליקויים פתוחים</h2><ul>${d.k.map(([kind, title, due, st, where]) => `<li><b>${esc(kind)}:</b> ${esc(title)}${where ? `, ${esc(where)}` : ''}${due ? `, עד ${esc(due)}` : ''} <span class="muted">(${esc(st)})</span></li>`).join('')}</ul></section>` : ''}
      ${d.i.length ? `<section><h2>בדיקות</h2><ul>${d.i.map(([n, f, s]) => `<li>${esc(n)}, ${esc(f)}: <b>${INS[s] || s}</b></li>`).join('')}</ul></section>` : ''}
      <section><h2>הגיליונות העדכניים שלך</h2>
        ${d.g.length ? `<ul>${d.g.map(([no, t, rev, date]) => `<li><span dir="ltr">${esc(no)}</span> ${esc(t)}, <b>גרסה ${esc(rev || '?')}</b>${date ? ` <span class="muted">(${esc(date)})</span>` : ''}</li>`).join('')}</ul>
          <p class="muted">לעבוד רק לפי הגרסאות האלה. אם בשטח יש גרסה אחרת, לעדכן את מנהל העבודה.</p>` : '<p class="muted">אין גיליונות רשומים לתחום שלך.</p>'}
      </section>
      <section><h2>משהו לא בסדר?</h2>
        <p class="muted">השטח לא מוכן, חסרה תוכנית, או שמישהו פגע בעבודה שלך: שלח הודעה עם תמונה.</p>
        <a class="btn ghost" href="${wa(`${d.s} (${d.t}): יש בעיה בשטח: `)}">הודעה למנהל העבודה</a>
      </section>
      <p class="muted">הדף הוא תמונת מצב מיום ${esc(day)}. הוא לא מתעדכן לבד: מנהל העבודה שולח קישור חדש כשיש שינוי.</p>
    </main>`;
}
main();
