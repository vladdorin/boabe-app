# Portafiltru: arhitectură și contract de date

Acest fișier e contractul dintre părțile proiectului: aplicația clientului, aplicația de staff cu consola cafenelei, consola Portafiltru, Worker-ul Cloudflare și regulile Firestore. Orice schimbare de date sau de API se face întâi aici.

Pilotul (`../jaded-card`) e sursa din care preluăm cod. Nu se modifică.

## Pe scurt

- **Un singur client, multe cafenele.** Clientul are un cont Portafiltru și un cod QR personal (`PF-123456`). Același cod merge în toate cafenelele la care are card.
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
| `/admin/` | Consola Portafiltru, doar pentru noi | `public/admin/` |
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
// role: 'owner' (un singur owner, creat de Portafiltru) | 'manager' | 'barista'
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
  code: 'PF-123456',               // ^(PF|BOA)-[0-9]{6}$ (BOA- = conturi făcute înainte de Portafiltru), generat de client la înregistrare; unicitatea nu e garantată,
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

### `platformAdmins/{uid}`: echipa Portafiltru

`{ email }`. Le creăm de mână în consola Firebase. Persoana își poate citi documentul. Echipa Portafiltru poate citi orice în Firestore. Scrierile ei trec prin Worker.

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

Emailurile pleacă prin Brevo, cu numele cafenelei ca expeditor (`"Cafeneaua Ta via Portafiltru" <MAIL_FROM>`).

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
| `APP_URL` | Adresa aplicației, pentru linkurile din emailuri (implicit `https://portafiltru.ro`) |
| `SUBREQUEST_BUDGET` | Câte cereri face cron-ul într-o rulare: 45 pe planul gratuit (implicit), circa 900 pe planul plătit |

## Module comune din browser

`public/shared/config.js` definește `window.BOABE_CONFIG`: configurarea Firebase și cheia publică VAPID. `public/shared/boabe.js` definește `window.Boabe`:

- `Boabe.initFirebase()`: pornește Firebase și leagă emulatorii pe localhost. Întoarce `{ auth, db }`.
- `Boabe.defaultCafe(name)`: configurarea implicită a unei cafenele noi.
- `Boabe.cardStyle(brand)`, `Boabe.applyTheme(el, brand)`, `Boabe.patternImage(name)`, `Boabe.onColor(hex)`: aspectul cardului.
- `Boabe.logoHtml(cafe)`, `Boabe.esc(text)`.
- `Boabe.eligibleOffers(offers, card, now)`, `Boabe.offerRewardText(o)`, `Boabe.offerTitle(o)`, `Boabe.offerUntilText(o)`, `Boabe.lastVisit(card)`: logica ofertelor, preluată din pilot.
- `Boabe.FONTS`, `Boabe.PATTERNS`, `Boabe.LIMITS`: valorile permise, aceleași ca în reguli (lista completă, versiunea 2: vezi „Cardul, versiunea 2”).

## Rularea locală

Vezi `README.md`.

---

# Versiunea 2: pagina cafenelei, meniu, recenzii, rezervări, poze, aplicații native

Secțiunile de mai jos completează contractul de mai sus. Unde se contrazic, are prioritate versiunea 2.

## Două aplicații

| Aplicație | Pentru cine | Conținut | Magazine |
| --- | --- | --- | --- |
| **Portafiltru** (`ro.portafiltru.app`) | clienți | `public/` (portofel, paginile cafenelelor, recenzii, rezervări) | App Store și Google Play, publică, gratuită |
| **Portafiltru Casă** (`ro.portafiltru.casa`) | personalul cafenelelor | `public/staff/` (casa + consola cafenelei) | App Store *unlisted*, Google Play pe track de test închis, gratuită. Fără înregistrare: conturile le creează owner-ul sau Portafiltru (invitație, ca acum) |

Pe web rămân aceleași adrese (`/`, `/staff/`, `/admin/`). Consola Portafiltru (`/admin/`) rămâne doar pe web.

Aplicațiile native sunt învelișuri Capacitor (`native/boabe/`, `native/casa/`) care împachetează fișierele din `public/` (fără server live). De aceea:

- **`BOABE_CONFIG.apiBase`**: `''` pe web, `'https://portafiltru.vladvdorin.workers.dev'` (sau domeniul final) în aplicațiile native. Orice apel la API trece prin `Boabe.api(path, opts)`, iar orice poză prin `Boabe.mediaUrl(path)`. Niciun `fetch('/api/...')` direct.
- **CORS**: Worker-ul răspunde la `/api/*` și `/m/*` pentru originile `capacitor://localhost`, `https://localhost` și `http://localhost` (plus aceeași origine). Preflight `OPTIONS` cu `Authorization, Content-Type`.
- **`BOABE_CONFIG.native`**: `true` doar în aplicațiile native. `public/shared/native.js` (`window.BoabeNative`) face legătura cu pluginurile: login Google/Apple nativ, token FCM pentru push, scanare cu camera. Pe web toate funcțiile lui întorc `null`/`false`, iar aplicațiile folosesc ce au acum.

## Poze (Cloudflare R2)

Bucket R2 `boabe-media`, legat la Worker ca `MEDIA`.

- **Încărcare:** `POST /api/media?kind={cover|gallery|menu|card|logo|section}` cu corpul brut al imaginii (`Content-Type: image/webp | image/jpeg | image/png`), maximum **1,5 MB**. Doar owner/manager. Browserul redimensionează înainte de upload (latura mare 1600 px pentru cover/gallery/card/section, 800 px pentru menu, 320 px pentru logo; WebP calitate ~0,82). Răspuns: `{ ok: true, url: '/m/cafes/{cafeId}/{id}.webp' }`, cu `id` = `[A-Za-z0-9_-]{10,40}`.
- **Servire:** `GET /m/cafes/{cafeId}/{file}` din R2, `cache-control: public, max-age=31536000, immutable`, tipul corect. 404 dacă lipsește.
- **Ștergere:** `DELETE /api/media` `{ url }`. Doar owner/manager, doar pozele cafenelei lui.
- **Limită:** maximum 300 de fișiere pe cafenea (409 `media-limit`).
- **În Firestore** o poză e mereu calea relativă `'/m/cafes/{cafeId}/{file}'` sau `''`. Regulile acceptă doar căi cu `cafeId`-ul propriu: `^/m/cafes/{cafeId}/[A-Za-z0-9_-]{10,40}[.](webp|jpg|png)$`.
- `brand.logo` acceptă în continuare și data URL-ul vechi (sub 60 000 de caractere), pentru compatibilitate.

## Cardul, versiunea 2 (`cafes/{cafeId}.brand`)

Câmpuri noi, toate opționale (lipsa lor înseamnă valoarea implicită, deci cardurile vechi arată la fel):

```js
brand: {
  c1, c2, pattern, font, ini, logo,          // ca înainte; pattern și font au liste mai lungi, vezi mai jos
  c1b: '',                // '' sau #rrggbb: a doua culoare, pentru gradient (c1 -> c1b)
  text: '',               // '' (automat, alb sau negru după contrast) sau #rrggbb
  layout: 'clasic',       // vezi LAYOUTS
  stampIcon: 'cana',      // vezi STAMP_ICONS
  stampShape: 'cerc',     // vezi STAMP_SHAPES
  radius: 'mare',         // vezi RADII
  bgImage: '',            // '' sau poză R2: imaginea de fundal a cardului
  bgDim: 40,              // 0..90: cât de mult se întunecă poza de fundal (procente)
  showName: true          // numele cafenelei pe card
}
```

Listele de valori permise (aceleași, în aceeași ordine, în `public/shared/boabe.js`, `firestore.rules`, `worker/src/lib/defaults.js`; testul `worker/test/enums.test.js` verifică asta). Etichetele românești pentru editoare sunt în `Boabe.*_LABELS`.

| Listă | Valori (etichetă) |
| --- | --- |
| `FONTS` (10) | `Manrope` (Modern), `Fraunces` (Clasic), `Space Grotesk` (Tehnic), `Playfair Display` (Elegant), `Caveat` (De mână), `Bebas Neue` (Afiș), `DM Serif Display` (Editorial), `Lora` (Carte), `Pacifico` (Retro), `Quicksand` (Rotunjit) |
| `PATTERNS` (10) | `simplu`, `dungi`, `boabe`, `puncte`, `valuri`, `grila`, `frunze`, `zigzag`, `carouri`, `terrazzo` |
| `LAYOUTS` (8) | `clasic`, `centrat`, `minimal`, `poza` (Poză mare), `bilet` (bilet cu perforație), `polaroid` (ramă deschisă, numele jos), `premium` (chenar fin, accente metalice, luciu), `impartit` (panou lateral cu numărul de ștampile) |
| `STAMP_ICONS` (10) | `cana`, `boaba`, `inima`, `stea`, `frunza`, `croissant`, `ceainic`, `briosa`, `coroana`, `logo` |
| `STAMP_SHAPES` (6) | `cerc`, `rotunjit`, `patrat`, `picatura`, `hexagon`, `floare` |
| `RADII` (5) | `fara` (0), `mic` (10px), `mediu` (16px), `mare` (22px), `extra` (32px) |

Fonturile sunt găzduite în `public/shared/fonts/` (woff2, latin + latin-ext, licență OFL) și declarate în `public/shared/fonts.css`. Fonturile cu o singură grosime nu sunt îngroșate artificial (`font-synthesis: style`). Modelele sunt desenate în alb; pe un card deschis (text închis) devin automat gri închis, mai discrete (`Boabe.cardBackground`). Valorile vechi rămân valabile, deci cardurile existente arată la fel.

Cafeneaua scrie `brand` ca înainte (owner/manager).

## Pagina cafenelei (`cafes/{cafeId}/site/page`)

Pagina publică a cafenelei, construită din secțiuni. O citește oricine. Scriu owner/manager. Dacă documentul lipsește, aplicația arată pagina implicită (`BoabePage.defaultPage(cafe)`), construită din `info`.

```js
{
  template: 'clasic',     // unul din cele 10 șabloane (lista de mai jos): punctul de plecare ales
  theme: {
    mode: 'light',        // 'light' | 'dark'
    bg: '#faf7f2', surface: '#ffffff', text: '#1b1714', accent: '#0e4a43',   // #rrggbb
    headFont: 'Fraunces', bodyFont: 'Manrope',   // din Boabe.FONTS
    radius: 'mare',       // 'fara' | 'mic' | 'mediu' | 'mare' | 'extra' (0, 8, 14, 22, 30 px)
    buttons: 'plin'       // 'plin' | 'contur' | 'pastila' | 'umbra' (umbră plină, decalată); lipsă = 'plin'
  },
  cover: {
    image: '',            // poză R2 sau '' (folosită de stilurile 'poza' și 'split')
    title: '',            // 0..80 ('' = numele cafenelei)
    subtitle: '',         // 0..160
    style: 'poza'         // 'poza' (poză mare; fără poză arată ca 'culoare') | 'culoare' | 'card' (cardul de fidelitate ca element principal)
                          // | 'split' (bandă cu poză sau gradient, logo rotund peste margine) | 'centrat' (fără poză, logo și titlu centrate, ornament)
  },
  sections: [ Section ],  // maximum 30, în ordinea afișării
  updatedAt: Timestamp, updatedBy: uid
}
```

**Section**: `{ id: '[a-z0-9]{4,20}', type, on: true, variant?, ...câmpuri }`. `variant` alege aspectul secțiunii (coloana a treia); lipsa lui sau o valoare necunoscută înseamnă prima variantă, adică aspectul original. Tipuri și câmpuri (limitele sunt lungimi de text sau numere de elemente):

| type | câmpuri | `variant` |
| --- | --- | --- |
| `text` | `title` ≤80, `body` ≤2000 (paragrafe separate prin rând gol; `**bold**` permis) | `simplu` \| `centrat` \| `evidentiat` |
| `story` | `kicker` ≤40, `title` ≤80, `chapters` ≤6 × `{ k ≤40, title ≤80, body ≤400, image? }` (image = cale R2, kind `section`) | |
| `quote` | `text` ≤300, `author` ≤80 | `accent` (pe culoarea accent) \| `simplu` \| `card` |
| `image` | `image` (R2), `caption` ≤120 | |
| `gallery` | `title` ≤80, `images` ≤12 × poză R2 | `grila` \| `carusel` \| `mozaic` |
| `menu` | `title` ≤80. Conținutul vine din `site/menu` | `lista` \| `carduri` (carduri cu poze) \| `tabla` (table glisabile, ca pilotul) \| `compact` (listă de prețuri, toate categoriile) |
| `hours` | `title` ≤80, `rows` ≤8 × `{ days ≤40, hours ≤40 }`, `note` ≤120 | `lista` \| `blocuri` \| `centrat` |
| `location` | `title` ≤80, `address` ≤120, `city` ≤60, `mapsUrl` (URL), `note` ≤200 | |
| `social` | `title` ≤80, `links` ≤10 × `{ kind, url, label ≤40 }`, `kind`: `instagram` `facebook` `tiktok` `youtube` `website` `whatsapp` `email` `phone` `maps` `custom` | `pastile` \| `butoane` \| `iconite` |
| `buttons` | `items` ≤6 × `{ label ≤40, url }` | `lista` \| `grila` \| `pastile` |
| `booking` | `title` ≤80, `body` ≤600, `images` ≤6 căi R2 (poze cu spațiul, kind `gallery`), `types` ≤8 × text ≤40, `open` și `close` `'HH:MM'`, `maxHours` 1..12, `maxGuests` 1..500, `note` ≤300 | |
| `reviews` | `title` ≤80 | `lista` \| `carusel` |
| `faq` | `title` ≤80, `items` ≤12 × `{ q ≤120, a ≤600 }` | |
| `wifi` | `title` ≤80, `network` ≤60, `password` ≤60 | |
| `announcement` | `text` ≤200, `tone`: `'info'` \| `'accent'` | |

Variantele sunt câmpuri `select` în `BoabePage.SECTION_TYPES`, cu câte o miniatură (`pic`) pe care editorul o arată în loc de listă.

Regulile verifică doar forma de sus (chei permise, `template` din listă, `sections` listă ≤30, `theme`/`cover` hărți, `updatedAt == request.time`), nu fiecare secțiune și nici câmpurile temei (deci `theme.buttons` și `variant` nu cer schimbări de reguli). **Siguranța e în afișare:** `BoabePage` afișează orice text escapat (`Boabe.esc`) și orice URL prin `Boabe.safeUrl(url)`, care acceptă doar `https:`, `http:`, `mailto:`, `tel:` și căile R2 proprii. Editorul validează limitele de mai sus înainte de salvare.

**Șabloane** (`BoabePage.TEMPLATES`, 10): fiecare dă o temă completă (culori, fonturi, colțuri, butoane), un stil de copertă și o listă de secțiuni de pornire (unele cu variantă), completate din `info`. Lista e aceeași în `firestore.rules`, `worker/src/lib/defaults.js` (`PAGE_TEMPLATES`) și `public/staff/staff-page.js`.

| Șablon | Temă | Copertă | Secțiuni |
| --- | --- | --- | --- |
| `clasic` | deschis, accent = culoarea cardului, Fraunces + Manrope, butoane pline | `poza` | anunț, program, locație, meniu, recenzii, social |
| `minimal` | alb, Space Grotesk, colțuri mici, butoane contur | `culoare` | text, program, locație, social (`butoane`) |
| `indraznet` | întunecat, accent = culoarea ștampilelor, Bebas Neue | `card` | galerie (`mozaic`), meniu, recenzii, locație, social |
| `poveste` | roz-crem, Playfair Display | `poza` | povestea, citat, meniu, rezervări, locație, social |
| `elegant` | ivoriu și bronz, DM Serif Display + Lora, fără colțuri, butoane contur | `centrat` | text (`centrat`), citat (`simplu`), meniu (`compact`), galerie, program (`centrat`), locație, social (`iconite`) |
| `retro` | crem și roșu de bistro, Pacifico + Manrope, butoane pastilă | `culoare` | anunț, meniu (`tabla`), program (`blocuri`), recenzii, locație, social |
| `natura` | verde, Lora + Manrope, colțuri extra | `split` | povestea, galerie (`mozaic`), meniu (`carduri`), program, locație, social |
| `urban` | beton și galben, Space Grotesk, fără colțuri, butoane cu umbră | `poza` | anunț, galerie (`carusel`), meniu (`compact`), butoane (`grila`), locație, social (`butoane`) |
| `pastel` | roz pudrat, Quicksand, colțuri extra, butoane pastilă | `centrat` | anunț (`info`), text (`centrat`), meniu (`carduri`), galerie, recenzii (`carusel`), întrebări |
| `noapte` | întunecat, bleumarin și auriu, Playfair Display + Manrope, butoane contur | `split` | anunț, meniu, galerie (`carusel`), rezervări, recenzii (`carusel`), program (`centrat`), locație |

Pe lângă temă, câteva detalii de aspect țin de șablon (clasa `.bp-tpl-{template}` din `page.css`: titluri centrate la `elegant` și `pastel`, bară accent sub titluri la `urban`, chenare aurii la `noapte` etc.). Stilul butoanelor vine din `theme.buttons` (clasa `.bp-b-{buttons}`).

Alegerea unui șablon înlocuiește tema și secțiunile (cu confirmare). Apoi totul se poate modifica.

## Meniul (`cafes/{cafeId}/site/menu`)

O citește oricine. Scriu owner/manager.

```js
{
  currency: 'lei',                     // ≤8
  categories: [                        // ≤30
    { id, name /* ≤40 */, items: [     // ≤60 pe categorie
      { id, name /* ≤60 */, desc /* ≤200 */, price /* ≤20, text: '14' sau '14 / 18' */,
        image /* R2 sau '' */, tags /* ≤4 din: 'nou' 'popular' 'vegan' 'fara-lactoza' 'fara-gluten' 'picant' */,
        available: true }
    ] }
  ],
  updatedAt: Timestamp, updatedBy: uid
}
```

## Recenzii (`cafes/{cafeId}/reviews/{uid}`)

O recenzie pe client și cafenea (ID-ul e uid-ul clientului). O citește oricine. **Scrie doar Worker-ul** (validează, apoi recalculează media pe cafenea).

```js
{
  uid, name: 'Maria P.',     // prenumele și inițiala, din users/{uid}.name
  stars: 5,                  // 1..5
  text: '',                  // 0..1000
  createdAt: Timestamp, updatedAt: Timestamp,
  reply: null,               // sau { text ≤600, at: Timestamp, by: uid }: răspunsul cafenelei
  hidden: false,             // îl setează doar Portafiltru (moderare); recenziile ascunse nu se afișează și nu intră în medie
  reportCount: 0             // câte persoane au raportat recenzia (vezi /api/reviews/report)
}
```

Pe `cafes/{cafeId}` Worker-ul ține `rating: { avg: 4.6, count: 23 }` (media cu o zecimală).

Poate lăsa recenzie doar un client care are card la cafenea **și** a primit măcar o ștampilă (`lastStampAt` există pe card).

## Rezervări și închirierea localului (`cafes/{cafeId}/bookings/{bookingId}`)

```js
{
  uid, name, phone, email,           // din contul clientului
  type: 'Atelier',                   // unul din booking.types
  date: '2026-03-14',                // YYYY-MM-DD
  start: '18:00',                    // HH:MM
  hours: 2,                          // 1..12
  guests: 20,                        // 1..500
  details: '',                       // 0..1000
  status: 'pending',                 // 'pending' | 'confirmed' | 'declined' | 'cancelled'
  reply: '',                         // 0..500, mesajul cafenelei la confirmare sau refuz
  createdAt: Timestamp, updatedAt: Timestamp,
  decidedBy: ''                      // uid-ul staff-ului care a decis
}
```

- **Creare:** clientul, pentru el (`uid == auth.uid`), cu `status: 'pending'`, `reply: ''`, `decidedBy: ''`. Cafeneaua trebuie să fie `active`.
- **Client:** își citește rezervările și poate schimba doar `status` din `pending`/`confirmed` în `cancelled` (+ `updatedAt`).
- **Staff (owner/manager):** citește toate rezervările cafenelei, schimbă `status` (`confirmed`/`declined`), `reply`, `decidedBy`, `updatedAt`. Barista le poate doar citi.
- După decizie, aplicația de staff cheamă `POST /api/notify {type:'booking', bookingId}`, iar Worker-ul trimite push clientului.

## API nou (Worker)

| Metodă și rută | Cine | Ce face |
| --- | --- | --- |
| `POST /api/media?kind=` | owner, manager | Încarcă o poză în R2, vezi mai sus |
| `DELETE /api/media` `{url}` | owner, manager | Șterge o poză a cafenelei |
| `GET /m/cafes/{cafeId}/{file}` | oricine | Servește poza din R2 |
| `POST /api/reviews` `{cafeId, stars, text}` | client cu card și cel puțin o ștampilă | Creează sau actualizează recenzia, recalculează `rating` |
| `DELETE /api/reviews` `{cafeId}` | clientul | Își șterge recenzia, recalculează `rating` |
| `POST /api/reviews/reply` `{uid, text}` | owner, manager | Răspunsul cafenelei (`text: ''` îl șterge) |
| `POST /api/account/cleanup` | clientul | Chemat de aplicație chiar înainte de ștergerea contului: șterge rezervările, recenziile și rapoartele persoanei de la toate cafenelele și recalculează `rating`. Cardurile, `users/{uid}` și contul Auth le șterge aplicația |
| `POST /api/reviews/report` `{cafeId, uid, reason}` | orice client logat, nu autorul | Raportează o recenzie (cerința App Store 1.2). Un raport pe persoană, în `reviews/{uid}/reports/{reporterUid}`; recenzia ține `reportCount` |
| `POST /api/admin/reviews/hide` `{cafeId, uid, hidden}` | platform admin | Ascunde sau reafișează o recenzie, recalculează `rating` |
| `POST /api/notify` `{type:'booking', bookingId}` | owner, manager | Push clientului cu decizia |
| `POST /api/push` `{fcmToken}` / `DELETE /api/push` `{fcmToken}` | client | Token FCM din aplicația nativă, în `users/{uid}.fcmTokens` (maximum 5). Push-ul pleacă și prin FCM HTTP v1 când `FCM_ENABLED == 'true'` |
| `GET /.well-known/apple-app-site-association`, `GET /.well-known/assetlinks.json` | oricine | Pentru linkurile `/j/*` și `/?cafe=` deschise direct în aplicație. Valorile vin din variabilele `APPLE_TEAM_ID` și `ANDROID_SHA256` (goale = 404) |

Coduri noi de eroare: `media-limit`, `too-large`, `bad-type` (400/409/413), `no-visit` (403, recenzie fără ștampilă).

## Module comune noi din browser

- `public/shared/page.js` (`window.BoabePage`): `TEMPLATES`, `SECTION_TYPES` (cu limitele și variantele de mai sus), `THEME_FIELDS`, `COVER_FIELDS`, `BUTTON_STYLES`, `COVER_STYLES`, `RADIUS_PX`, `STAMP_SVG`, `variantOf(section)`, `defaultPage(cafe)`, `applyTemplate(name, cafe)`, `renderPage(el, { cafe, page, menu, reviews, card, user, mode })` (`mode`: `'app'` sau `'preview'`; în preview butoanele nu trimit nimic), `cardHtml(cafe, card, opts)` (cardul v2, folosit și de portofel și de editor), `themeVars(theme)`, `validatePage(page)` și `validateMenu(menu)` (întorc lista de erori, pentru editor).
- `Boabe.api(path, opts)`, `Boabe.mediaUrl(path)`, `Boabe.safeUrl(url)`, `Boabe.uploadImage(file, kind)` (redimensionează și încarcă, întoarce calea R2).
- `public/shared/native.js` (`window.BoabeNative`): `isNative()`, `signInGoogle()`, `signInApple()` (întorc un credential Firebase sau `null`), `pushToken()` (token FCM sau `null`), `scan()` (codul citit sau `null`).

## Consola cafenelei în Portafiltru Casă (`/staff/`)

Taburi noi pentru owner/manager: **Pagina** (șablon, temă, copertă, secțiuni: adaugă, mută, ascunde, șterge, editează; previzualizare live pe un telefon), **Card** (designerul de card v2 cu previzualizare; 10 palete rapide), **Meniu**, **Recenzii** (răspunsuri), **Rezervări** (confirmă sau refuză; barista doar vede). Casa rămâne prima pentru toate rolurile.

Toate alegerile din editoare se fac vizual, nu din liste derulante: miniaturi de șablon (copertă, font, buton), mostre „Aa” pentru fonturi, mini-carduri reale pentru așezări, modele și colțuri randate cu culorile cafenelei, ștampile în culoarea lor, miniaturi pentru stilurile de copertă, butoane și variantele secțiunilor.
