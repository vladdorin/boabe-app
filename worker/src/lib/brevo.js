// Transactional email through Brevo, sent in the café's name ("<Café> via Portafiltru" <MAIL_FROM>) and
// styled with its brand colours. Ported from the pilot's win-back and campaign emails.
// Sends only when EMAIL_ENABLED === 'true'; otherwise it logs and returns false.
import { offerRewardText, offerTitle } from './offers.js';
import { onColor } from './defaults.js';
import { fmtDayRo } from './dates.js';

const BREVO_URL = 'https://api.brevo.com/v3/smtp/email';

export const appUrl = env => String(env.APP_URL || 'https://portafiltru.ro').replace(/\/+$/, '');
export function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
const hex = (h, d) => /^#[0-9a-fA-F]{6}$/.test(h || '') ? h : d;
const firstName = name => String(name || '').trim().split(/\s+/)[0] || '';

function untilText(offer) {
  return offer.until ? offer.until.toLocaleDateString('ro-RO', { day: 'numeric', month: 'long', timeZone: 'Europe/Bucharest' }) : '';
}

function progressText(cafe, card) {
  const total = (cafe.program && cafe.program.stamps) || 9;
  const reward = String((cafe.program && cafe.program.reward) || 'recompensa').trim();
  const stamps = Math.max(0, Math.min((card && card.stamps) || 0, total));
  const left = total - stamps;
  if (stamps >= total) return 'Ai deja toate cele ' + total + ' ștampile: ' + reward + '.';
  if (stamps === 0) return 'Prima ștampilă te așteaptă la casă.';
  return 'Ai ' + stamps + ' din ' + total + ' ștampile. ' + (left === 1 ? 'Încă o ștampilă' : 'Încă ' + left + ' ștampile') + ' până la recompensă: ' + reward + '.';
}

// kind: 'winback' | 'campaign'. Returns { subject, html, text }.
export function buildEmail({ env, cafeId, cafe, kind, offer, card, name }) {
  const url = appUrl(env);
  const cardUrl = url + '/?cafe=' + encodeURIComponent(cafeId);
  const stopUrl = cardUrl + '&cont=1';
  const brand = cafe.brand || {};
  const c1 = hex(brand.c1, '#0e4a43'), c2 = hex(brand.c2, '#ffb347');
  const onc1 = onColor(c1), onc2 = onColor(c2);
  const cafeName = String(cafe.name || 'Cafeneaua ta');
  const first = firstName(name);
  const reward = offerRewardText(offer);
  const until = untilText(offer);
  const info = cafe.info || {};
  const legal = cafe.legal || {};
  const place = [cafeName, [info.address, info.city].filter(Boolean).join(', '), info.hours].filter(Boolean).join(' · ');
  const operator = legal.company ? legal.company + (legal.cui ? ' (CUI ' + legal.cui + ')' : '') : cafeName;
  const serif = "Georgia, 'Times New Roman', serif";
  const sans = "-apple-system, 'Segoe UI', Helvetica, Arial, sans-serif";

  let subject, eyebrow, heading, intro, boxNote, progress = '';
  if (kind === 'winback') {
    subject = 'Ne-a fost dor de tine' + (first ? ', ' + first : '') + ' · ' + cafeName;
    eyebrow = offerTitle(offer);
    heading = esc(first ? first + ', cafeaua ta' : 'Cafeaua ta') + ' <em style="color:' + c1 + ';">te așteaptă.</em>';
    intro = 'N-ai mai trecut pe la ' + cafeName + ' de câteva zile. Ca să ne vedem mai repede, ai o reducere care stă deja pe cardul tău.';
    boxNote = (until ? 'Valabilă până pe ' + until + ' · ' : '') + 'arată QR-ul la casă';
    progress = progressText(cafe, card);
  } else {
    subject = offerTitle(offer) + ' · ' + cafeName;
    eyebrow = cafeName;
    heading = esc(offerTitle(offer));
    intro = (first ? 'Bună, ' + first + '! ' : '') + cafeName + ' are o ofertă pentru tine, pe cardul tău din aplicația Portafiltru.';
    const period = offer.start && offer.end ? 'Valabilă între ' + fmtDayRo(offer.start) + ' și ' + fmtDayRo(offer.end) : '';
    boxNote = (period ? period + ' · ' : '') + 'arată QR-ul la casă';
  }

  const html = `<!doctype html><html lang="ro"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${esc(subject)}</title></head>
<body style="margin:0;background:#fbe9e2;padding:24px 12px;font-family:${sans};color:#3b1f2b;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;margin:0 auto;background:#ffffff;border-radius:14px;border:1px solid #efd3c9;overflow:hidden;">
<tr><td style="background:${c1};padding:18px 28px;">
<table role="presentation" cellpadding="0" cellspacing="0"><tr>
<td style="width:40px;height:40px;border-radius:20px;background:${c2};color:${onc2};text-align:center;font-weight:700;font-size:15px;">${esc(brand.ini || cafeName.slice(0, 2).toUpperCase())}</td>
<td style="padding-left:12px;color:${onc1};font-weight:700;font-size:17px;">${esc(cafeName)}</td>
</tr></table>
</td></tr>
<tr><td style="padding:24px 28px 0;">
<p style="margin:0 0 6px;font-size:11px;letter-spacing:2px;text-transform:uppercase;color:${c1};">${esc(eyebrow)}</p>
<h1 style="margin:0;font-family:${serif};font-weight:700;font-size:32px;line-height:1.12;">${heading}</h1>
<p style="margin:14px 0 0;font-size:16px;line-height:1.55;color:#5c534d;">${esc(intro)}</p>
</td></tr>
<tr><td style="padding:22px 28px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${c1};border-radius:12px;"><tr><td style="padding:22px;color:${onc1};">
<div style="font-family:${serif};font-weight:700;font-size:28px;line-height:1.15;color:${c2};">${esc(reward)}</div>
<div style="font-size:12px;letter-spacing:1.5px;text-transform:uppercase;color:${onc1};opacity:.8;margin-top:10px;">${esc(boxNote)}</div>
</td></tr></table>
</td></tr>
<tr><td style="padding:0 28px 8px;">
${progress ? `<p style="margin:0 0 18px;font-size:15px;line-height:1.55;">${esc(progress)}</p>` : ''}
<a href="${esc(cardUrl)}" style="display:block;text-align:center;background:${c1};color:${onc1};text-decoration:none;border-radius:999px;padding:16px 20px;font-weight:600;font-size:14px;letter-spacing:1.5px;text-transform:uppercase;">Deschide cardul &rarr;</a>
</td></tr>
<tr><td style="padding:22px 28px 26px;font-size:12px;line-height:1.6;color:#5c534d;">
${esc(place)}<br>
Primești acest email pentru că ai bifat ofertele de la ${esc(cafeName)} în aplicația Portafiltru. <a href="${esc(stopUrl)}" style="color:${c1};">Nu mai vreau emailuri</a> (în aplicație, pe cardul ${esc(cafeName)}, oprești ofertele dintr-un buton).<br>
Trimis prin Portafiltru în numele ${esc(operator)}.
</td></tr>
</table></body></html>`;

  const lines = [subject, ''];
  if (kind === 'winback') {
    lines.push(intro, 'Ai pe card: ' + reward + (until ? ' (valabilă până pe ' + until + ')' : '') + '. Arată QR-ul la casă.', progress);
  } else {
    lines.push(intro, reward + '. ' + boxNote.replace(' · arată', '. Arată') + '.');
  }
  lines.push('', 'Cardul tău: ' + cardUrl, '', 'Nu mai vrei emailuri de la ' + cafeName + '? În aplicație, pe cardul cafenelei, oprești ofertele: ' + stopUrl, place);
  return { subject, html, text: lines.join('\n') };
}

// Sends one email. Returns true when Brevo accepted it.
export async function sendEmail(io, { cafeId, cafe, to, name, mail }) {
  const env = io.env;
  if (env.EMAIL_ENABLED !== 'true') {
    console.log('[email] off, would send "' + mail.subject + '" for cafe ' + cafeId);
    return false;
  }
  if (!env.BREVO_API_KEY || !env.MAIL_FROM) { console.log('[email] BREVO_API_KEY or MAIL_FROM missing'); return false; }
  const senderName = (String(cafe.name || 'Cafenea').replace(/["<>\r\n]/g, '').trim() + ' via Portafiltru').slice(0, 70);
  const stopUrl = appUrl(env) + '/?cafe=' + encodeURIComponent(cafeId) + '&cont=1';
  try {
    const res = await io.fetch(BREVO_URL, {
      method: 'POST',
      headers: { 'api-key': env.BREVO_API_KEY, 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({
        sender: { email: env.MAIL_FROM, name: senderName },
        to: [{ email: to, name: name || undefined }],
        subject: mail.subject,
        htmlContent: mail.html,
        textContent: mail.text,
        headers: { 'List-Unsubscribe': '<' + stopUrl + '>' },
        tags: ['cafe-' + cafeId]
      })
    });
    if (!res.ok) console.log('[email] Brevo ' + res.status + ': ' + (await res.text()).slice(0, 300));
    return res.ok;
  } catch (e) {
    if (e && e.name === 'BudgetError') throw e;
    console.log('[email] ' + e.message);
    return false;
  }
}
