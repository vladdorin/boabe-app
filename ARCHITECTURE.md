# Boabe: arhitectură și contract de date

Acest fișier e contractul dintre părțile proiectului: aplicația clientului, aplicația de staff cu consola cafenelei, consola Boabe, Worker-ul Cloudflare și regulile Firestore. Orice schimbare de date sau de API se face întâi aici.

Pilotul (`../jaded-card`) e sursa din care preluăm cod. Nu se modifică.

## Pe scurt

- **Un singur client, multe cafenele.** Clientul are un cont Boabe și un cod QR personal (`BOA-123456`). Același cod merge în toate cafenelele la care are card.
- **Datele fiecărei cafenele stau sub `cafes/{cafeId}`.** Staff-ul unei cafenele vede doar clienții care au card la cafeneaua lui.
- **Fără build.** Paginile sunt HTML, CSS și JavaScript simplu, cu Firebase compat SDK din `public/shared/vendor/`. Worker-ul e un modul ES.
- **Găzduire:** un singur Cloudflare Worker care servește fișierele statice din `public/` și rutele `/api/*`, plus un cron zilnic. Configurarea e în `wrangler.toml`.
- **Baza de date și conturile:** Firebase (Firestore și Auth). În dezvoltare rulează emulatorii, proiectul `demo-boabe`.

## Adrese

| Adresă | Ce e | Folder |
| --- | --- | --- |
| `/` | Aplicația clientului (portofel de carduri) | `public/` |
| `/j/{slug}` | Link de aderare, tipărit ca QR pe tejghea. Worker-ul îl redirecționează la `/?join={cafeId}` | Worker |
| `/staff/` | Aplicația de staff și consola cafenelei | `public/staff/` |
| `/admin/` | Consola Boabe, doar pentru noi | `public/admin/` |
| `/api/*` | API, vezi mai jos | `worker/src/` |

Totul e pe aceeași origine, deci API-ul nu are nevoie de CORS.

## Model de date (Firestore)

Datele de tip timp sunt `Timestamp` Firestore acolo unde regulile le compară cu `request.time`: `createdAt`, `updatedAt`, `consentMarketingAt` și `lastStampAt` se scriu **obligatoriu** cu `serverTimestamp()`, iar o dată pusă din browser e respinsă. În `history`, `at` e un string ISO, ca în pilot.

### `cafes/{cafeId}`: profilul public și configurarea cafenelei

Îl citește oricine, pentru că aplicația clientului are nevoie de el înainte de login. Scrie doar personalul cu rol `owner` sau `manager`, și doar câmpurile `brand`, `program`, `info`, `offers`, `legal`, `updatedAt`, `updatedBy`. Restul îl scrie Worker-ul.

```js
{
  name: 'Cafeneaua Ta',             // 1..40
  slug: 'cafeneaua-ta',             // [a-z0-9-]{3,40}, unic, din linkul /j/{slug}; îl setează Worker-ul
  status: 'active',                 // 'active' | 'paused' (paused = nu mai acceptă carduri noi și ștampile)
  plan: 'start',                    // 'start' | 'pro' | 'retea'; îl setează Worker-ul
  createdAt: Timestamp,
  brand: {
    c1: '#0e4a43',                  // culoarea cardului, #rrggbb
    c2: '#ffb347',                  // culoarea ștampilelor, #rrggbb
    pattern: 'boabe',               // 'simplu' | 'dungi' | 'boabe'
    font: 'Manrope',                // 'Manrope' | 'Fraunces' | 'Space Grotesk'
    ini: 'CT',                      // 1..3 caractere, folosite când nu există logo
    logo: ''                        // '' sau data URL JPEG/PNG/WebP, 160x160, strict sub 60 000 de caractere
  },
  program: {
    stamps: 9,                      // 5..12 ștampile până la recompensă
    reward: 'A 10-a cafea e din partea casei',   // 1..60
    expireMonths: 0,                // 0 | 6 | 12: ștampilele expiră după atâtea luni fără vizită (0 = niciodată)
    welcomeBonus: 0                 // 0 | 1: ștampilă bonus la prima scanare
  },
  info: { address: '', city: '', hours: '', instagram: '', phone: '' },   // fiecare 0..120
  legal: { company: '', cui: '', address: '', email: '' },               // operatorul de date, apare în politica de confidențialitate
  offers: [ /* Offer, maximum 20; vezi mai jos */ ],
  updatedAt: Timestamp, updatedBy: uid
}
```

**Offer** (aceeași formă ca în pilot, plus `id`):

```js
{
  id: 'k3x9a1',                     // [a-z0-9]{4,20}
  name: 'Revino după pauză',        // numele intern, 1..60
  active: true,
  trigger: 'inactive',              // 'inactive' | 'welcome' | 'campaign'
  days: 14,                         // doar la 'inactive': după câte zile fără vizită
  start: '2026-02-01', end: '2026-02-14',   // doar la 'campaign', YYYY-MM-DD
  notifyOn: '',                     // doar la 'campaign': ziua în care pleacă push și email ('' = prima zi)
  validDays: 7,                     // la 'inactive' și 'welcome': câte zile e valabilă (0 = fără limită)
  reward: 'percent',                // 'percent' | 'amount' | 'free' | 'stamp'
  value: 20, product: 'espresso',
  title: '',                        // titlul văzut de client ('' = titlul implicit)
  notifiedAt: ''                    // îl setează Worker-ul după ce trimite campania
}
```

Regulile de eligibilitate sunt în `public/shared/boabe.js` (`Boabe.eligibleOffers`). Worker-ul folosește aceeași logică, copiată în `worker/src/lib/offers.js`: cele două copii se țin la fel.

### `cafes/{cafeId}/staff/{uid}`: personalul cafenelei

Le citesc personalul aceleiași cafenele și persoana însăși. Scrie doar Worker-ul.

```js
{ name: 'Ana Popescu', email: 'ana@cafenea.ro', role: 'owner', createdAt: Timestamp }
// role: 'owner' (un singur owner, creat de Boabe) | 'manager' | 'barista'
```

Ce poate face fiecare rol:

| Acțiune | owner | manager | barista |
| --- | --- | --- | --- |
| Scanează, dă ștampile și recompense, aplică oferte | da | da | da |
| Vede clienții și statisticile | da | da | nu |
| Exportă clienții cu consimțământ de marketing | da | da | nu |
| Schimbă brandul, programul, ofertele, datele cafenelei | da | da | nu |
| Adaugă sau șterge angajați | da | doar barista | nu |

### `staffIndex/{uid}`: cafeneaua unui cont de staff

```js
{ cafeId: 'abc123', role: 'barista' }
```

Persoana își poate citi propriul document, pentru că aplicația de staff află așa, la login, la ce cafenea lucrează. Scrie doar Worker-ul. În MVP, un cont de staff aparține unei singure cafenele.

### `users/{uid}`: contul clientului

```js
{
  uid, email,                       // email == request.auth.token.email
  code: 'BOA-123456',               // ^BOA-[0-9]{6}$, generat de client la înregistrare; unicitatea nu e garantată,
                                    // deci aplicația de staff tratează cazul cu mai multe rezultate
  name: 'Maria',                    // 1..80
  phone: '0722123456',              // ^07[0-9]{8}$
  consentAge: true,                 // are cel puțin 16 ani
  privacyVersion: '2026-01',
  cafes: ['abc123', 'def456'],      // ordinea din portofel; clientul o modifică singur
  createdAt: Timestamp,
  pushSubs: [], pushOn: false       // le scrie doar Worker-ul (/api/push)
}
```

Îl citesc doar clientul însuși și Worker-ul. Staff-ul nu citește `users`, ci cardurile.

### `cafes/{cafeId}/cards/{uid}`: cardul clientului la o cafenea

ID-ul documentului e uid-ul clientului.

```js
{
  uid, code, name, phone,           // copiate din users/{uid} la aderare (regulile verifică code)
  stamps: 0,                        // 0..program.stamps
  rewardsRedeemed: 0,
  history: [],                      // ultimele 200 de intrări, vezi mai jos
  consentMarketing: false,          // acord pentru oferte de la ACEASTĂ cafenea (GDPR, pe cafenea)
  consentMarketingAt: Timestamp,    // doar dacă s-a schimbat; mereu request.time
  createdAt: Timestamp,
  lastStampAt: Timestamp            // îl scrie staff-ul odată cu ștampila
}
```

- **Creare:** doar clientul, pentru el însuși (aderare). Pornește cu `stamps: 0`, `rewardsRedeemed: 0` și `history: []`, iar cafeneaua trebuie să fie `active`.
- **Actualizare de către client:** doar `name`, `consentMarketing` și `consentMarketingAt`.
- **Actualizare de către staff:** doar `stamps`, `rewardsRedeemed`, `history` și `lastStampAt`, cu `stamps` între 0 și `program.stamps`.
- **Citire:** clientul însuși și personalul cafenelei.
- **Ștergere:** clientul însuși (părăsește cafeneaua sau își șterge contul).

**Intrare în history** (ca în pilot):

```js
{ type: 'stamp', n: 1, at: '2026-01-05T09:12:00.000Z', by: staffUid }
// type: 'join' | 'stamp' (n) | 'bonus' (n) | 'redeem' | 'redeem-undo' | 'offer' (offerId)
```

Vizitele (pentru „Revino după pauză” și statistici) sunt intrările `stamp`, `redeem` și `offer`.

### `cafes/{cafeId}/sends/{uid}_{offerId}`: ce a trimis serverul

```js
{ at, lastVisit, kind, offerId, push, email }   // kind: 'winback' | 'campaign'
```

Le scrie doar Worker-ul, și doar când a trimis efectiv ceva. Așa „Revino după pauză” pleacă o singură dată pe pauză (un `lastVisit` nou înseamnă o pauză nouă), iar o campanie întreruptă continuă fără dubluri. Clienții nu au niciun acces.

### `platformAdmins/{uid}`: echipa Boabe

`{ email }`. Le creăm de mână în consola Firebase. Persoana își poate citi documentul. Echipa Boabe poate citi orice în Firestore. Scrierile ei trec prin Worker.

## API (Worker)

Toate rutele primesc și răspund JSON (`{ ok: true, ... }` sau `{ ok: false, error: 'cod' }`). Autentificarea se face cu `Authorization: Bearer <Firebase ID token>`. Worker-ul verifică tokenul cu cheile publice Google. În emulator acceptă tokenurile nesemnate ale emulatorului.

| Metodă și rută | Cine | Ce face |
| --- | --- | --- |
| `GET /j/{slug}` | oricine | Caută cafeneaua după `slug` și redirecționează (302) la `/?join={cafeId}`; 404 dacă nu există |
| `POST /api/push` `{subscription}` | client | Salvează abonamentul push în `users/{uid}.pushSubs` (maximum 5) |
| `DELETE /api/push` `{subscription}` | client | Îl șterge |
| `POST /api/staff` `{name, email, password, role}` | owner, manager | Creează contul în Auth, `cafes/{cafeId}/staff/{uid}` și `staffIndex/{uid}`. Managerul poate crea doar `barista` |
| `DELETE /api/staff/{uid}` | owner, manager | Șterge contul și cele două documente. Nimeni nu-l poate șterge pe owner, iar managerul poate șterge doar baristi |
| `POST /api/notify` `{type:'campaign', offerId}` | owner, manager | Trimite acum campania (push la toți cei cu card la cafenea, email doar celor cu `consentMarketing`) și setează `notifiedAt` |
| `POST /api/notify` `{type:'stamp', uid}` | orice staff | Push la client după o ștampilă dată când telefonul nu are aplicația deschisă (opțional, best effort) |
| `GET /api/admin/cafes` | platform admin | Lista cafenelelor, cu numărul de carduri |
| `POST /api/admin/cafes` `{name, slug, ownerName, ownerEmail, ownerPassword, plan}` | platform admin | Creează cafeneaua cu configurarea implicită (`Boabe.defaultCafe`), apoi contul owner-ului |
| `PATCH /api/admin/cafes/{cafeId}` `{status?, plan?}` | platform admin | Pune pe pauză sau reactivează cafeneaua, schimbă planul |
| cron, zilnic la 07:00 UTC | Worker | Pentru fiecare cafenea activă: „Revino după pauză” (push și email o singură dată pe pauză) și campaniile cu `(notifyOn sau start) <= azi <= end` și fără `notifiedAt`, după calendarul din București. Dacă bugetul de cereri se termină, continuă a doua zi fără să trimită de două ori |

Emailurile pleacă prin Brevo, cu numele cafenelei ca expeditor (`"Cafeneaua Ta via Boabe" <MAIL_FROM>`).

Răspunsurile de eroare au forma `{ ok: false, error }`; datele invalide dau 400 `{ ok: false, error: 'invalid', field }`. Coduri comune: `unauthenticated` (401), `forbidden` (403), `not-found` (404), `email-exists`, `slug-taken`, `cafe-paused`, `already-sent` (409).

**Notificările push** au conținutul `{ title, body, url: '/?cafe={cafeId}', cafeId, tag }`. **Linkurile** din push și email: `/?cafe={cafeId}` deschide cardul acelei cafenele, iar `/?cafe={cafeId}&cont=1` îl deschide la acordul de marketing (dezabonare).

### Variabile de mediu (Worker)

| Nume | Ce e |
| --- | --- |
| `FIREBASE_PROJECT_ID` | ID-ul proiectului Firebase |
| `FIREBASE_SERVICE_ACCOUNT` | Secret: JSON-ul contului de serviciu (Firestore și Identity Toolkit) |
| `FIREBASE_WEB_API_KEY` | Cheia web, aceeași ca în `public/shared/config.js` |
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` | Secrete pentru push (perechea nouă, nu cea din pilot) |
| `BREVO_API_KEY`, `MAIL_FROM` | Secret, adresa expeditorului |
| `EMULATOR` | `'1'` în dezvoltare: Worker-ul vorbește cu emulatorii și acceptă tokenurile lor |
| `FIRESTORE_EMULATOR_HOST`, `AUTH_EMULATOR_HOST` | De exemplu `127.0.0.1:8080` și `127.0.0.1:9099` |
| `PUSH_ENABLED`, `EMAIL_ENABLED` | `'true'` ca să trimită efectiv |
| `APP_URL` | Adresa aplicației, pentru linkurile din emailuri (implicit `https://boabe.ro`) |
| `SUBREQUEST_BUDGET` | Câte cereri face cron-ul într-o rulare: 45 pe planul gratuit (implicit), circa 900 pe planul plătit |

## Module comune din browser

`public/shared/config.js` definește `window.BOABE_CONFIG`: configurarea Firebase și cheia publică VAPID. `public/shared/boabe.js` definește `window.Boabe`:

- `Boabe.initFirebase()`: pornește Firebase și leagă emulatorii pe localhost. Întoarce `{ auth, db }`.
- `Boabe.defaultCafe(name)`: configurarea implicită a unei cafenele noi.
- `Boabe.cardStyle(brand)`, `Boabe.applyTheme(el, brand)`, `Boabe.patternImage(name)`, `Boabe.onColor(hex)`: aspectul cardului.
- `Boabe.logoHtml(cafe)`, `Boabe.esc(text)`.
- `Boabe.eligibleOffers(offers, card, now)`, `Boabe.offerRewardText(o)`, `Boabe.offerTitle(o)`, `Boabe.offerUntilText(o)`, `Boabe.lastVisit(card)`: logica ofertelor, preluată din pilot.
- `Boabe.FONTS`, `Boabe.PATTERNS`, `Boabe.LIMITS`: valorile permise, aceleași ca în reguli.

## Rularea locală

Vezi `README.md`.
