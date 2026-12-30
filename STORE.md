# Publicarea în App Store și Google Play

Ghid pentru publicarea celor două aplicații. Partea tehnică (build, Firebase, semnare) e în `NATIVE.md`; aici sunt textele pentru magazine, notele pentru recenzie, formularele de confidențialitate și pașii specifici fiecărui magazin.

| | **Portafiltru** | **Portafiltru Casă** |
| --- | --- | --- |
| Pentru cine | clienții cafenelelor | personalul cafenelelor (casă și consolă) |
| Bundle ID / package | `ro.portafiltru.app` | `ro.portafiltru.casa` |
| App Store | public, gratuit | **Unlisted** (nu apare în căutare, doar prin link), gratuit |
| Google Play | public, gratuit (după testul închis obligatoriu) | rămâne pe un **track de test închis**, gratuit |
| Conturi | înregistrare liberă (email, Google, Apple) | doar invitație: conturile le creează owner-ul cafenelei sau echipa Portafiltru |
| Categorie | Food & Drink (principală), Lifestyle (secundară) | Business (principală), Productivity (secundară) |
| Dispozitive iOS | iPhone | iPhone și iPad |

---

## 1. Conturile de dezvoltator (personale)

- **Apple Developer Program**, ca persoană fizică (Individual), 99 USD pe an. În App Store, la „Vânzător”, apare numele tău legal. Poți publica oricâte aplicații din același cont.
- **Google Play Console**, cont personal, 25 USD o singură dată. Google cere verificarea identității și a unui telefon Android real (aplicația Play Console).

**Modelul de business și regulile magazinelor.** Ambele aplicații sunt gratuite și nu vând nimic în aplicație. Abonamentul cafenelei (planurile Start, Pro, Rețea) se facturează direct firmelor, în afara aplicației.

- **Apple, ghidul 3.1.3(c) „Enterprise Services”:** o aplicație vândută direct organizațiilor pentru angajații lor poate da acces la abonamente plătite în afara aplicației. Portafiltru Casă e exact acest caz.
- **Google Play, modelul „consumption-only”:** aplicația poate folosi un abonament cumpărat în altă parte, cât timp nu are în interior butoane, prețuri sau linkuri de cumpărare.
- **Condiție pentru ambele magazine:** în aplicațiile native nu apar prețuri, butoane „Cumpără” sau „Schimbă planul” și nici linkuri spre pagini de plată. Pe web acestea pot rămâne.

---

## 2. Textele pentru magazine

Limite Apple: nume ≤ 30 de caractere, subtitlu ≤ 30, text promoțional ≤ 170, cuvinte cheie ≤ 100 (separate prin virgulă, fără spații), descriere ≤ 4000. Limite Google: titlu ≤ 30, descriere scurtă ≤ 80, descriere completă ≤ 4000.

Dacă numele „Portafiltru” e deja luat în App Store, folosește „Portafiltru: carduri de fidelitate”. Numele de sub iconiță rămâne „Portafiltru”, pentru că vine din `CFBundleDisplayName`.

### 2.1 Portafiltru, română (limba principală)

**Nume:** Portafiltru

**Subtitlu (Apple):** Cardurile cafenelelor tale

**Text promoțional (Apple):**
Un singur cod QR pentru toate cafenelele tale preferate. Strângi ștampile, primești cafeaua din partea casei și afli primul de ofertele lor.

**Cuvinte cheie (Apple):**
`fidelitate,cafea,cafenea,card,ștampile,recompense,oferte,portofel,qr,loialitate,reduceri,espresso`

**Descriere scurtă (Google):** Carduri de fidelitate pentru cafenele: un cod QR, ștampile și recompense.

**Descriere:**

Portafiltru adună cardurile de fidelitate de la cafenelele tale preferate într-un singur loc. Fără cartonașe pierdute, fără ștampile uitate acasă.

CUM FUNCȚIONEAZĂ
• Scanezi codul QR de pe tejgheaua cafenelei și primești cardul ei în aplicație.
• La casă arăți codul tău QR personal. Barista îl scanează și primești ștampila pe loc.
• Când strângi ștampilele, cafeaua (sau ce a ales cafeneaua) e din partea casei.

UN SINGUR COD PENTRU TOATE CAFENELELE
Ai un singur cod Portafiltru, care merge la toate cafenelele la care ai card. Fiecare card arată ca al cafenelei: culorile, logo-ul și recompensa ei.

PAGINA CAFENELEI
Vezi programul, adresa, meniul cu prețuri, pozele și conturile de social media ale fiecărei cafenele. Poți lăsa o recenzie cu stele după ce ai fost acolo, și poți cere o rezervare sau închirierea localului pentru un eveniment.

OFERTE ȘI NOTIFICĂRI
Primești o notificare când ți se pune o ștampilă, când ai o recompensă sau când o cafenea are o ofertă pentru tine. Ofertele pe email vin doar de la cafenelele cărora le-ai dat acordul, iar acordul îl poți retrage oricând din card.

DATELE TALE
Fiecare cafenea vede doar cardul de la ea: numele, telefonul și ștampilele. Îți poți șterge contul oricând, din aplicație.

Portafiltru e gratuită pentru clienți.

### 2.2 Portafiltru, engleză

**Name:** Portafiltru

**Subtitle (Apple):** Your café loyalty cards

**Promotional text (Apple):**
One QR code for all your favourite cafés. Collect stamps, get your free coffee and be the first to hear about their offers.

**Keywords (Apple):**
`loyalty,coffee,cafe,stamp card,rewards,punch card,wallet,qr,offers,coffee shop,espresso,romania`

**Short description (Google):** Loyalty cards for independent cafés: one QR code, stamps and rewards.

**Description:**

Portafiltru keeps the loyalty cards of your favourite cafés in one place. No more lost paper cards or stamps left at home.

HOW IT WORKS
• Scan the QR code on the café counter and the café's card appears in the app.
• Show your personal QR code at the till. The barista scans it and you get your stamp right away.
• Fill the card and your coffee (or whatever the café chose) is on the house.

ONE CODE FOR EVERY CAFÉ
You have a single Portafiltru code that works at every café where you have a card. Each card looks like the café's own: its colours, logo and reward.

THE CAFÉ'S PAGE
See each café's opening hours, address, menu with prices, photos and social media. Leave a star review after your visit, request a booking or rent the place for an event.

OFFERS AND NOTIFICATIONS
Get a notification when you receive a stamp, when a reward is ready or when a café has an offer for you. Emails come only from cafés you agreed to hear from, and you can withdraw your consent at any time from the card.

YOUR DATA
Each café sees only its own card: your name, phone number and stamps. You can delete your account at any time from the app.

Portafiltru is free for customers.

### 2.3 Portafiltru Casă, română

**Nume:** Portafiltru Casă

**Subtitlu (Apple):** Casa și consola cafenelei

**Text promoțional (Apple):**
Aplicația personalului cafenelelor Portafiltru: scanezi clientul, dai ștampila și administrezi cardul, pagina și meniul cafenelei.

**Cuvinte cheie (Apple, contează puțin fiind unlisted):**
`casa,cafenea,fidelitate,stampile,scanare,qr,barista,meniu,rezervari,staff,boabe`

**Descriere scurtă (Google):** Aplicația personalului cafenelelor Portafiltru: scanare QR, ștampile, consolă.

**Descriere:**

Portafiltru Casă este aplicația pentru personalul cafenelelor partenere Portafiltru. Conturile se creează doar prin invitație, de către proprietarul cafenelei sau de echipa Portafiltru. Aplicația nu are înregistrare publică.

LA CASĂ
• Scanezi cu camera codul QR al clientului.
• Dai ștampile, acorzi recompense și aplici ofertele active, cu o atingere.
• Poți anula o greșeală imediat.

CONSOLA CAFENELEI (proprietar și manager)
• Designul cardului de fidelitate: culori, model, font, logo, poză de fundal.
• Pagina cafenelei pornind de la un șablon: copertă, program, locație, galerie, social media, întrebări frecvente și altele.
• Meniul cu categorii, prețuri și poze.
• Recenziile clienților și răspunsurile tale.
• Cererile de rezervare și de închiriere a localului: confirmi sau refuzi.
• Oferte și campanii, echipa și statisticile.

Fiecare angajat vede doar ce îi permite rolul: barista, manager sau proprietar.

Ai nevoie de un cont primit de la cafeneaua la care lucrezi.

### 2.4 Portafiltru Casă, engleză

**Name:** Portafiltru Casă

**Subtitle (Apple):** Counter app for Portafiltru cafés

**Promotional text (Apple):**
The staff app for Portafiltru cafés: scan the customer, give the stamp and manage the café's card, page and menu.

**Keywords (Apple):**
`pos,cafe,loyalty,stamps,scanner,qr,barista,menu,bookings,staff,boabe`

**Short description (Google):** Staff app for Portafiltru partner cafés: QR scanning, stamps and café console.

**Description:**

Portafiltru Casă is the app for the staff of Portafiltru partner cafés. Accounts are invitation-only: the café owner or the Portafiltru team creates them. There is no public sign-up.

AT THE COUNTER
• Scan the customer's QR code with the camera.
• Give stamps, redeem rewards and apply active offers in one tap.
• Undo a mistake right away.

CAFÉ CONSOLE (owner and manager)
• Loyalty card design: colours, pattern, font, logo and background photo.
• The café's page, starting from a template: cover, opening hours, location, gallery, social media, FAQ and more.
• Menu with categories, prices and photos.
• Customer reviews and your replies.
• Booking and venue rental requests: confirm or decline.
• Offers and campaigns, team and statistics.

Each staff member sees only what their role allows: barista, manager or owner.

You need an account from the café you work at.

### 2.5 Câmpuri comune

| Câmp | Valoare |
| --- | --- |
| Adresa de suport (Support URL) | o pagină publică cu un email de contact, de exemplu `https://<domeniu>/#/contact` (trebuie să existe înainte de trimitere) |
| Politica de confidențialitate (Privacy Policy URL) | o adresă publică cu politica (azi politica e în aplicație, ca fereastră; trebuie și o adresă web) |
| Ștergerea contului (Google, „Delete account URL”) | o pagină publică ce explică cum îți ștergi contul: din aplicație, Cont → Șterge contul, sau prin email |
| Copyright | `© 2027 <numele tău legal>` |
| Preț | Gratuit, în toate țările (sau doar România la început) |

---

## 3. Notele pentru echipa de recenzie (App Review)

Le pui în App Store Connect → versiunea → „App Review Information”, iar în Google Play în „App access”. **Creează conturile demo înainte de trimitere** și verifică-le în aplicația din TestFlight.

### 3.1 Portafiltru

- **Sign-in required:** da.
- **Demo account:** `review-client@<domeniu>` / `<parolă>`. Contul are deja carduri la cafeneaua demo, cu câteva ștampile.

```
Portafiltru is a free loyalty-card wallet for independent cafés in Romania.

Demo account (email + password on the sign-in screen):
  Email: review-client@<domain>
  Password: <password>
The account already has loyalty cards at the demo café "Cafeneaua Demo" with some stamps.

How it works: at the café counter, the barista scans the customer's personal QR code
(tab "Carduri", tap the QR code) with our separate staff app, and a stamp is added in real time.
To join a café, customers scan the café's QR code, which opens https://<domain>/j/<slug> in the app.
You can try it with: https://<domain>/j/cafeneaua-demo

Sign in with Apple is offered next to Google sign-in (guideline 4.8).
Account deletion: tab "Cont" -> "Șterge contul" (guideline 5.1.1(v)).
Reviews are moderated by the Portafiltru team; users can report a review (guideline 1.2).
The app has no in-app purchases and shows no ads. Cafés pay Portafiltru a subscription that is invoiced to the
business outside the app; customers never pay.
```

### 3.2 Portafiltru Casă

- **Sign-in required:** da.
- **Demo account:** `review-staff@<domeniu>` / `<parolă>`, cu rolul **owner** la cafeneaua demo, ca să vadă toate taburile.
- **Atașament:** o poză cu un cod QR de client demo (din contul `review-client`), ca recenzorul să poată testa scanarea. Pune și codul scris (`PF-123456`), dacă aplicația are căutare manuală.

```
Portafiltru Casă is a business tool for the staff of cafés that use the Portafiltru loyalty platform
(point-of-sale companion and café console). It is not meant for the general public, which is why
we requested Unlisted distribution.

Accounts are invitation-only: the café owner or the Portafiltru team creates staff accounts
(email + password). There is no sign-up screen on purpose.

Demo account (owner role at the demo café "Cafeneaua Demo"):
  Email: review-staff@<domain>
  Password: <password>

To test scanning: tab "Casa" -> "Scanează" and scan the attached QR code (a demo customer).
You can then give a stamp. The other tabs (Card, Pagina, Meniu, Recenzii, Rezervări) are the café console.

Business model (guideline 3.1.3(c), Enterprise Services): cafés buy a Portafiltru subscription directly from us;
it is invoiced to the business outside the app. The app contains no purchases, prices or links to buy.
Camera: used only to scan customers' QR codes and to take photos for the café page.
```

---

## 4. Confidențialitatea: App Privacy (Apple) și Data safety (Google)

Ce colectează aplicațiile, conform `ARCHITECTURE.md`: numele, emailul, telefonul, codul de client, cardurile cu istoricul ștampilelor (vizite și recompense, asemănător unui istoric de cumpărături), recenziile, cererile de rezervare și tokenul de push. Pentru staff: numele, emailul, pozele și textele încărcate pentru cafenea. **Fără tracking, fără reclame, fără analytics.** Firebase Analytics nu e inclus.

### 4.1 Apple: App Privacy

La „Do you or your third-party partners collect data from this app?” răspunzi **Yes**. La fiecare tip de date: **Linked to the user: Yes**, **Used for tracking: No**.

**Portafiltru**

| Categorie Apple | Tip | Scopuri |
| --- | --- | --- |
| Contact Info | Name | App Functionality; Developer's Advertising or Marketing (ofertele cafenelelor, doar cu acord) |
| Contact Info | Email Address | App Functionality; Developer's Advertising or Marketing (idem) |
| Contact Info | Phone Number | App Functionality |
| Identifiers | User ID (contul și codul PF-…) | App Functionality |
| Identifiers | Device ID (tokenul de push FCM) | App Functionality |
| Purchases | Purchase History (istoricul ștampilelor și recompenselor) | App Functionality |
| User Content | Other User Content (recenzii, cereri de rezervare) | App Functionality |

**Portafiltru Casă**

| Categorie Apple | Tip | Scopuri |
| --- | --- | --- |
| Contact Info | Name, Email Address (contul angajatului) | App Functionality |
| Identifiers | User ID | App Functionality |
| Identifiers | Device ID (tokenul de push, dacă e folosit) | App Functionality |
| User Content | Photos or Videos (pozele pentru pagină, meniu, card) | App Functionality |
| User Content | Other User Content (textele paginii, răspunsurile la recenzii) | App Functionality |

Datele clienților afișate în Portafiltru Casă (nume, telefon, ștampile) sunt colectate de aplicația Portafiltru și sunt declarate acolo.

### 4.2 Google Play: Data safety

Răspunsuri generale, pentru ambele aplicații:

- **Colectează sau partajează date:** Da.
- **Datele sunt criptate în tranzit:** Da (doar HTTPS).
- **Utilizatorii pot cere ștergerea datelor:** Da (din aplicație și prin adresa de ștergere de la 2.5).
- **Partajare (sharing):** Nu. Cafeneaua vede cardul doar după ce clientul aderă singur la ea. Google consideră un astfel de transfer, inițiat de utilizator, ca fiind exceptat de la „sharing”.

**Portafiltru** (toate: Collected, nu Shared, Required, cu excepția mențiunilor)

| Categorie Google | Tip | Scop |
| --- | --- | --- |
| Personal info | Name, Email address, Phone number | App functionality, Account management; Email și Name și pentru Marketing (opțional, cu acord) |
| Personal info | User IDs | App functionality, Account management |
| Financial info | Purchase history (istoricul ștampilelor) | App functionality |
| App activity | Other user-generated content (recenzii, rezervări) | App functionality (Optional) |
| Device or other IDs | Device or other IDs (token FCM) | App functionality (Optional, doar dacă activează notificările) |

**Portafiltru Casă**

| Categorie Google | Tip | Scop |
| --- | --- | --- |
| Personal info | Name, Email address, User IDs | App functionality, Account management |
| Photos and videos | Photos | App functionality (Optional) |
| App activity | Other user-generated content | App functionality |
| Device or other IDs | Device or other IDs | App functionality (Optional) |

---

## 5. Clasificarea de vârstă

**Apple (chestionarul din App Store Connect):** la toate întrebările despre violență, conținut sexual, limbaj, droguri, jocuri de noroc, horror și conținut medical răspunzi **None** sau **No**. La „Unrestricted Web Access” răspunzi **No**. La „User-Generated Content”, Portafiltru are recenzii publice, deci **Yes**, cu moderare și raportare. Portafiltru Casă: **No**. Rezultatul așteptat e 4+ (sau clasa pe care o calculează App Store Connect pentru conținut generat de utilizatori).

**Google (chestionarul IARC):**

- Categoria: „All Other App Types”.
- Violență, sex, limbaj, substanțe, jocuri de noroc: **No**.
- „Users can interact or exchange content”: Portafiltru **Yes** (recenzii publice), Portafiltru Casă **No**.
- „Shares user's current location”: **No**.
- „Digital purchases”: **No**.

Rezultatul așteptat: PEGI 3 / Everyone.

**Public țintă (Google, „Target audience”):** 18+ pentru Portafiltru Casă. Pentru Portafiltru, 16+, pentru că aplicația cere confirmarea vârstei de 16 ani la înregistrare. Nicio aplicație nu e pentru copii.

---

## 6. App Store: Portafiltru Casă ca aplicație Unlisted

Unlisted înseamnă că aplicația trece prin recenzia obișnuită, dar nu apare în căutare, în topuri sau în recomandări. O instalează doar cine are linkul direct `https://apps.apple.com/app/id<ID>`.

1. Creează aplicația în App Store Connect (`ro.portafiltru.casa`), completează fișa și urcă un build prin TestFlight.
2. Trimite cererea la <https://developer.apple.com/support/unlisted-app-distribution/> (formularul „Request unlisted app distribution”). Explică pe scurt: aplicație pentru angajații cafenelelor partenere, conturi doar prin invitație, cu linkul de instalare trimis de proprietarul cafenelei. Pune Apple ID-ul aplicației, luat din App Store Connect → App Information.
3. După aprobare, în App Store Connect → Pricing and Availability → **App Distribution Methods**, alege **Unlisted**. Apoi trimite versiunea la recenzie, cu notele de la 3.2.
4. Linkul de instalare îl pui în consola cafenelei și în emailul de bun venit pentru owner.

Varianta temporară, până la aprobare, e TestFlight cu testeri externi: până la 10 000 de persoane, prin link public. Build-urile expiră după 90 de zile și prima versiune trece printr-o recenzie scurtă (Beta App Review).

---

## 7. Google Play

### 7.1 Regula testului închis (conturi personale noi)

Pentru conturile personale create după noiembrie 2023, Google cere, **pentru fiecare aplicație**, un test închis cu **cel puțin 12 testeri** care au acceptat invitația și au aplicația instalată **14 zile la rând**. Abia apoi poți cere acces la producție (Dashboard → „Apply for production”), cu câteva răspunsuri despre test.

Pași:

1. Play Console → Create app: numele, limba implicită română, App, Free. Bifează declarațiile.
2. Completează secțiunile din „Set up your app”: App access (conturile demo de la 3), Ads (No), Content rating (5), Target audience (5), Data safety (4.2), Government apps (No), Financial features (No), Health (No), politica de confidențialitate.
3. Testing → **Closed testing** → creează un track (de exemplu „Testeri Portafiltru”) → Testers: o listă de emailuri (Google Groups sau listă de emailuri) cu cel puțin 12 persoane, plus țările.
4. Urcă build-ul `.aab` (vezi `NATIVE.md`) și trimite-l la recenzie. După aprobare, testerii primesc linkul de opt-in, acceptă și instalează aplicația din Play Store.
5. Ține-i activi 14 zile: aplicația instalată și deschisă din când în când. Notează-ți feedbackul lor, pentru că Google te întreabă de el la cererea de producție.
6. Apply for production → după aprobare, publici în **Production**.

### 7.2 Portafiltru Casă rămâne pe testul închis

Portafiltru Casă nu are nevoie de producție. Rămâne pe un track **Closed testing** (sau **Internal testing**, până la 100 de testeri, fără recenzie lungă), iar personalul fiecărei cafenele se adaugă în lista de testeri:

- Cea mai simplă variantă e un Google Group (de exemplu `boabe-casa@googlegroups.com`) adăugat ca testeri. Adaugi sau scoți oameni din grup, fără să atingi Play Console.
- Linkul de opt-in (`https://play.google.com/apps/testing/ro.portafiltru.casa`) îl pui în emailul de bun venit pentru owner, alături de linkul Unlisted pentru iPhone.
- Limita unui track închis e de 2 000 de testeri pe listă de emailuri, iar Google Groups nu au limită practică.
- Și aplicația de pe testul închis trece prin recenzia Google și are nevoie de fișa completă (texte, iconiță, Data safety).

---

## 8. Capturile de ecran și grafica

| Ce | Apple | Google |
| --- | --- | --- |
| Iconiță | inclusă în build (1024×1024, fără transparență; generată din `native/<app>/assets`) | 512×512 PNG, 32-bit, se urcă separat (exportă din `native/<app>/assets/icon-only.png`) |
| Telefon | **6,9"**: 1320×2868 (sau 1290×2796), minimum 1 și maximum 10. Le faci în Simulator, pe cel mai mare iPhone Pro Max disponibil, cu ⌘S | minimum 2, recomandat 4–8, 1080×1920 sau 1080×2400 (9:16 sau 9:19,5) |
| Tabletă | **Portafiltru Casă: obligatoriu iPad 13"**, 2064×2752 (sau 2048×2732). Portafiltru e doar pentru iPhone și nu are nevoie | opțional, recomandat pentru Portafiltru Casă (7" și 10") |
| Feature graphic | nu există | **obligatoriu**, 1024×500 JPG/PNG, fără transparență |
| Video de prezentare | opțional (App Preview, 15–30 s) | opțional (link YouTube) |

Lista de capturi recomandate:

- **Portafiltru:**
  1. Portofelul cu 2–3 carduri colorate.
  2. Codul QR mărit („Arată ecranul la casă”).
  3. Un card cu ștampile și recompensa aproape.
  4. Pagina unei cafenele (copertă, program, meniu).
  5. Meniul.
  6. Recenziile cu stele.
  7. Cererea de rezervare.
  8. Notificarea de ștampilă.
- **Portafiltru Casă:**
  1. Ecranul Casa după scanare: clientul, ștampilele și butonul „Dă ștampila”.
  2. Designerul de card cu previzualizare.
  3. Editorul paginii cafenelei, cu telefonul de previzualizare.
  4. Meniul în editare.
  5. Rezervările.
  6. Statisticile.

Pentru iPad, aceleași ecrane, pe un iPad Pro 13" în Simulator.

Sfaturi:

- Folosește cafeneaua demo, cu date credibile în română. Nu folosi date reale ale clienților.
- Poți pune un titlu scurt deasupra capturii („Un singur cod QR pentru toate cafenelele”), dar nu e obligatoriu.
- Ora din bara de stare: în Simulator rulează `xcrun simctl status_bar booted override --time 9:41 --batteryLevel 100 --cellularBars 4`.

---

## 9. Lista finală înainte de trimitere

- [ ] Fișierele Firebase sunt adăugate pentru ambele aplicații și pe ambele platforme, iar login-ul Google/Apple și push-ul merg pe un telefon real (`NATIVE.md`).
- [ ] Domeniul final e setat (`APP_URL`), iar `/.well-known/apple-app-site-association` și `/.well-known/assetlinks.json` răspund (`APPLE_TEAM_ID`, `ANDROID_SHA256`).
- [ ] Conturile demo există și au date.
- [ ] Adresele de suport, de confidențialitate și de ștergere a contului sunt publice.
- [ ] În aplicațiile native nu apar prețuri și nici linkuri de plată.
- [ ] Recenziile au „Raportează” (Apple 1.2).
- [ ] Build number-ul a crescut la fiecare upload (`CURRENT_PROJECT_VERSION` în Xcode, `versionCode` în Android).
- [ ] Capturile de ecran, iconița de 512 și feature graphic-ul pentru Google sunt pregătite.
- [ ] Ai trimis cererea Unlisted pentru Portafiltru Casă.
- [ ] Testul închis cu 12 testeri a pornit pentru Portafiltru pe Google Play (durează minimum 14 zile, deci pornește-l primul).
