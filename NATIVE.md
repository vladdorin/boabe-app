# Aplicațiile native: Portafiltru și Portafiltru Casă

Ghid pas cu pas pentru construirea și rularea celor două aplicații de iPhone și Android. Textele pentru magazine și publicarea sunt în `STORE.md`.

## Ce sunt

| Aplicație | ID | Ce conține | Pornește la |
| --- | --- | --- | --- |
| **Portafiltru** | `ro.portafiltru.app` | aplicația clientului: `public/` fără `staff/` și `admin/` | `/` |
| **Portafiltru Casă** | `ro.portafiltru.casa` | casa și consola cafenelei: `public/staff/` + `public/shared/` | `/staff/` |

Amândouă sunt „învelișuri” **Capacitor 9**. Paginile web din `public/` sunt copiate în aplicație și rulează local, într-un browser intern (WebView). Datele vin din Firebase, iar API-ul și pozele vin de la Worker (`APP_URL`, implicit `https://portafiltru.vladvdorin.workers.dev`). Consola Portafiltru (`/admin/`) rămâne doar pe web.

Ce adaugă partea nativă, prin `public/shared/native.js` (`window.BoabeNative`):

- login Google și Apple cu fereastra nativă a telefonului (doar în Portafiltru);
- notificări push prin Firebase Cloud Messaging;
- scanarea codului QR cu camera (doar în Portafiltru Casă);
- linkurile `/j/...` și `/?cafe=...`, care deschid direct aplicația (doar în Portafiltru);
- butonul „Înapoi” pe Android, ecranul de pornire și bara de stare.

### Unde sunt fișierele

```
native/
  capacitor.common.cjs     setările comune Capacitor
  setup-platforms.cjs      aplică setările Portafiltru peste proiectele iOS/Android (rulat automat la build)
  icons/make.sh            desenează iconițele și ecranele de pornire
  boabe/                   aplicația clientului
    capacitor.config.js
    assets/                sursele pentru iconițe și splash (1024 px, 2732 px)
    ios/                   proiectul Xcode (se deschide cu: npx cap open ios)
    android/               proiectul Android Studio
    www/                   generat la build, nu e în git
  casa/                    Portafiltru Casă, aceeași structură
scripts/build-native.sh    build-ul
```

---

## 1. Ce îți trebuie, o singură dată

1. **Un Mac cu Xcode.** E deja instalat, în `/Applications/Xcode.app`. Deschide-l o dată și acceptă componentele suplimentare.
2. **Node.js.** E deja în `~/.local/node`. În Terminal, înainte de comenzi:
   ```bash
   export PATH="$HOME/.local/node/bin:$PATH"
   ```
3. **Android Studio**, pentru Android: <https://developer.android.com/studio>.
   - La prima pornire, alege „Standard”. Wizard-ul instalează Android SDK-ul și un emulator.
   - Android Studio include și Java-ul de care are nevoie Gradle.
4. **Cont Apple Developer**, personal (Individual), 99 USD pe an: <https://developer.apple.com/programs/enroll/>. Te înscrii cu Apple ID-ul tău. Aprobarea durează de la câteva ore la două zile.
5. **Cont Google Play Console**, personal, 25 USD o singură dată: <https://play.google.com/console/signup>. Citește în `STORE.md` regula celor 12 testeri timp de 14 zile.

---

## 2. Construirea aplicațiilor

Din folderul proiectului (`boabe/`):

```bash
export PATH="$HOME/.local/node/bin:$PATH"
bash scripts/build-native.sh boabe     # aplicația clientului
bash scripts/build-native.sh casa      # Portafiltru Casă
```

Ce face scriptul:

1. Copiază fișierele potrivite din `public/` în `native/<app>/www/`.
   - Portafiltru nu primește `staff/`, `admin/` și `sw.js`.
   - Portafiltru Casă primește `staff/`, `shared/` și `icons/`, plus un `index.html` care trimite la `/staff/`.
2. Scrie `www/shared/config.js`: configurarea publică, plus `native: true`, `nativeApp`, `apiBase = APP_URL` și `authOnSameHost: false`.
3. Adaugă în paginile din `www/` scripturile `/shared/vendor/capacitor.js` și `/shared/native.js`. Fișierele din `public/` rămân neatinse.
4. Aplică setările native: Info.plist, entitlements, AppDelegate, AndroidManifest (`native/setup-platforms.cjs`).
5. Pe iOS, dacă există `GoogleService-Info.plist`, setează schema URL pentru login-ul Google.
6. Rulează `npx cap sync`, care copiază `www/` în proiectele iOS/Android și actualizează pluginurile.

**Rulează scriptul după orice schimbare în `public/`.** Aplicația nativă conține o copie a fișierelor web, nu le ia live de pe server.

Altă adresă de server, de exemplu domeniul final:

```bash
APP_URL=https://portafiltru.ro bash scripts/build-native.sh boabe
```

`APP_URL` schimbă adresa API-ului, domeniul linkurilor universale (iOS) și filtrul de linkuri (Android).

Deschiderea proiectelor:

```bash
cd native/boabe && npx cap open ios        # Xcode
cd native/boabe && npx cap open android    # Android Studio
```

### Ce s-a verificat deja

Ambele aplicații se compilează pentru Simulatorul iOS, fără semnare și fără fișierele Firebase. Ambele pornesc în Simulator și afișează ecranul de login. Fără `GoogleService-Info.plist`, pluginurile Firebase doar scriu un avertisment și nu opresc aplicația. Proiectele Android sunt generate, dar nu au fost compilate, pentru că pe Mac nu e instalat Android SDK-ul.

---

## 3. Firebase (proiectul `boabe-2195c`)

Toate setările sunt în <https://console.firebase.google.com/project/boabe-2195c>.

### 3.1 Aplicațiile iOS

1. Project settings (rotița) → General → „Add app” → iOS.
2. Apple bundle ID: `ro.portafiltru.app`, nickname „Portafiltru iOS”. Sari peste pașii cu SDK-ul, pentru că sunt deja făcuți.
3. Descarcă `GoogleService-Info.plist` și pune-l în `native/boabe/ios/App/App/GoogleService-Info.plist`.
   Nu trebuie adăugat în Xcode: un pas de build îl copiază automat dacă există.
4. Repetă pentru `ro.portafiltru.casa` („Portafiltru Casă iOS”). Fișierul lui merge în `native/casa/ios/App/App/GoogleService-Info.plist`.
5. Rulează din nou `bash scripts/build-native.sh boabe` (și `casa`). Pentru Portafiltru, scriptul pune în Info.plist schema URL Google (`REVERSED_CLIENT_ID`).

### 3.2 Aplicațiile Android

1. Ai nevoie de amprentele SHA-1 și SHA-256 ale cheii de semnare.
   - **Cheia de debug** (pentru rulările din Android Studio):
     ```bash
     keytool -list -v -keystore ~/.android/debug.keystore -alias androiddebugkey -storepass android -keypass android
     ```
   - **Cheia de upload** pe care o creezi la 6.2.
   - **Cheia Google** (Play App Signing): după primul upload, o găsești în Play Console → Test and release → App integrity → App signing.
2. Firebase → Add app → Android, package `ro.portafiltru.app`. Adaugă toate amprentele SHA-1 (și SHA-256) la „SHA certificate fingerprints”.
   **Fără SHA-1, login-ul Google pe Android nu merge.** Amprentele se pot adăuga și mai târziu, din Project settings.
3. Descarcă `google-services.json` și pune-l în `native/boabe/android/app/google-services.json`.
4. La fel pentru `ro.portafiltru.casa`, în `native/casa/android/app/google-services.json`.
5. Rulează din nou build-ul. Fără acest fișier, scriptul scoate pluginurile Firebase din build-ul Android, pentru că altfel aplicația s-ar închide la pornire. Cu fișierul prezent, le include automat.

Fișierele `GoogleService-Info.plist` și `google-services.json` conțin doar identificatori publici, ca `public/shared/config.js`. Le poți ține în git, cât timp repo-ul e privat.

### 3.3 Login cu Google

Furnizorul Google e deja activ, pentru că îl folosește site-ul. Pe iPhone nu mai trebuie nimic altceva. Pe Android trebuie doar amprentele SHA-1 de la 3.2.

### 3.4 Login cu Apple

Apple cere „Sign in with Apple” în orice aplicație iOS care are login cu Google (regula 4.8).

1. Firebase → Authentication → Sign-in method → Add new provider → **Apple** → Enable.
2. Pentru login-ul din aplicația iOS ajunge atât. Completează totuși și secțiunea „OAuth code flow configuration”: Firebase o folosește ca să revoce accesul Apple când un client își șterge contul, iar Apple cere asta (regula 5.1.1(v)).
3. În <https://developer.apple.com/account/resources>:
   1. **Identifiers → Services IDs → +**, cu identificatorul `ro.portafiltru.app.signin` și descrierea „Portafiltru Sign in”. Bifează „Sign in with Apple” → Configure:
      - Primary App ID: `ro.portafiltru.app`;
      - Domains: `boabe-2195c.firebaseapp.com`;
      - Return URL: `https://boabe-2195c.firebaseapp.com/__/auth/handler`.
   2. **Keys → +**, cu numele „Portafiltru Sign in with Apple”. Bifează „Sign in with Apple” → Configure → `ro.portafiltru.app`. Descarcă fișierul `.p8`: se poate descărca **o singură dată**, așa că păstrează-l în `boabe-secrets/`. Notează și Key ID-ul.
   3. **Team ID**-ul îl găsești în dreapta sus, în pagina Membership.
4. În Firebase, la furnizorul Apple, completează Services ID (`ro.portafiltru.app.signin`), Apple Team ID, Key ID și conținutul fișierului `.p8`.

### 3.5 Notificări push pe iPhone (APNs)

1. developer.apple.com → **Keys → +**, cu numele „Portafiltru Push”. Bifează **Apple Push Notifications service (APNs)**, apoi descarcă `.p8` și notează Key ID-ul. Poți folosi aceeași cheie pentru ambele aplicații.
2. Firebase → Project settings → **Cloud Messaging** → Apple app configuration. La fiecare aplicație iOS (`ro.portafiltru.app` și `ro.portafiltru.casa`) → APNs Authentication Key → Upload: fișierul `.p8`, Key ID și Team ID.
3. Pe Android nu trebuie nimic în plus: push-ul merge după ce ai pus `google-services.json`.
4. Worker-ul trimite prin FCM doar cu `FCM_ENABLED = 'true'` (vezi `ARCHITECTURE.md`).

### 3.6 Cheia web Firebase

Paginile din aplicație folosesc aceeași cheie web ca site-ul (`public/shared/config.js`). Dacă ai restrâns-o în Google Cloud Console → APIs & Services → Credentials la anumite site-uri (HTTP referrers), cererile din aplicație vor fi respinse. Pagina rulează pe `capacitor://localhost` (iOS) și `https://localhost` (Android). Lasă cheia fără restricție de referrer. Poți păstra restricțiile pe API-uri.

---

## 4. Worker: linkurile care deschid aplicația

Când un client scanează QR-ul de pe tejghea (`https://<domeniu>/j/<slug>`) și are aplicația instalată, telefonul deschide direct aplicația. Pentru asta, Worker-ul servește două fișiere de verificare, construite din două variabile:

| Variabilă | Valoare | De unde |
| --- | --- | --- |
| `APPLE_TEAM_ID` | de exemplu `AB12CD34EF` | developer.apple.com → Membership |
| `ANDROID_SHA256` | amprenta SHA-256 a cheii de semnare Google, de forma `AA:BB:...` | Play Console → App integrity → App signing (pentru teste, și cea de debug) |

Le pui în `wrangler.toml` la `[vars]` sau în dashboard-ul Cloudflare, apoi verifici:

```bash
curl https://portafiltru.vladvdorin.workers.dev/.well-known/apple-app-site-association
curl https://portafiltru.vladvdorin.workers.dev/.well-known/assetlinks.json
```

Dacă domeniul se schimbă, rulează build-ul cu noul `APP_URL`. Domeniul din aplicație se actualizează singur, iar în Apple Developer nu trebuie schimbat nimic.

---

## 5. iPhone: rulare și publicare

### 5.1 Prima rulare pe telefonul tău

1. `bash scripts/build-native.sh boabe`, apoi `cd native/boabe && npx cap open ios`.
2. În Xcode:
   1. Click pe proiectul **App** (stânga sus) → target **App** → tab-ul **Signing & Capabilities**.
   2. Bifează „Automatically manage signing” și alege la **Team** contul tău (Xcode → Settings → Accounts, dacă nu apare).
   3. Xcode creează singur identificatorul `ro.portafiltru.app` și capabilitățile din `App.entitlements`: Push Notifications, Sign in with Apple, Associated Domains.
   4. Pentru Portafiltru Casă (`ro.portafiltru.casa`), capabilitatea e doar Push Notifications.
3. Conectează iPhone-ul prin cablu și deblochează-l. Pe iPhone: Settings → Privacy & Security → **Developer Mode** → On (telefonul repornește).
4. În Xcode, sus, alege iPhone-ul tău în loc de Simulator → ▶ (Run).
5. Prima dată, pe telefon: Settings → General → VPN & Device Management → contul tău → Trust.

Simulatorul merge fără cont Apple. Login-ul Google/Apple și push-ul se testează însă doar pe un telefon real, cu fișierele Firebase puse.

### 5.2 App Store Connect

1. <https://appstoreconnect.apple.com> → Apps → **+** → New App:
   - platforma iOS;
   - numele „Portafiltru”;
   - limba principală română;
   - Bundle ID `ro.portafiltru.app`;
   - SKU `boabe-app`.
2. La fel pentru „Portafiltru Casă” (`ro.portafiltru.casa`, SKU `boabe-casa`).

### 5.3 Upload

1. La fiecare upload crește **Build** (`CURRENT_PROJECT_VERSION`), din target App → General → Identity. La o versiune nouă pentru clienți, crește **Version** (`MARKETING_VERSION`), de exemplu 1.0 → 1.1.
2. Sus, la destinație, alege „Any iOS Device (arm64)” → Product → **Archive**.
3. În fereastra Organizer → **Distribute App** → App Store Connect → Upload.
4. După 10–30 de minute, build-ul apare în App Store Connect → TestFlight. Îl instalezi pe telefon cu aplicația TestFlight.
5. Restul (fișa, recenzia, Unlisted pentru Portafiltru Casă) e în `STORE.md`.

---

## 6. Android: rulare și publicare

### 6.1 Rulare

1. `bash scripts/build-native.sh boabe`, apoi `cd native/boabe && npx cap open android`.
2. Așteaptă ca Android Studio să termine „Gradle sync” (prima dată durează câteva minute).
3. Alege un emulator sau un telefon conectat. Pe telefon activează Settings → About phone → apasă de 7 ori pe Build number, apoi Developer options → USB debugging.
4. Apasă ▶ (Run).

### 6.2 Semnare și upload

1. Build → **Generate Signed App Bundle or APK** → Android App Bundle → Create new keystore.
   - Pune fișierul în afara proiectului, de exemplu în `boabe-secrets/boabe-upload.jks`.
   - **Păstrează-l, împreună cu parolele.** Fără el nu mai poți urca versiuni noi decât cu o procedură de resetare la Google.
2. Alege varianta „release”. Rezultatul e un fișier `.aab` în `android/app/release/`.
3. La fiecare upload crește `versionCode` (și `versionName` pentru versiuni noi) în `native/<app>/android/app/build.gradle`.
4. Play Console → aplicația → Test and release → Testing → Closed testing → Create release → încarcă `.aab`. Restul e în `STORE.md`.
5. După primul upload, adaugă în Firebase (3.2) amprentele SHA-1/SHA-256 ale cheii **Google** (App integrity). Pune SHA-256-ul și în `ANDROID_SHA256` (4).

---

## 7. Iconițe și ecranul de pornire

- Sursele sunt în `native/boabe/assets/` și `native/casa/assets/`:
  - Portafiltru: P-ul cu portafiltru, cremă pe prună (`#3b1f2b`), la fel ca site-ul;
  - Portafiltru Casă: P-ul prună pe roz pal (`#f4b6a6`), ca să se deosebească pe telefon.
  - Sursa vectorială a logo-ului e în `public/shared/brand/`.
- Le redesenezi cu `bash native/icons/make.sh` (folosește Google Chrome).
- După orice schimbare a surselor, regenerezi iconițele:
  ```bash
  cd native/boabe && npx @capacitor/assets@4.0.0 generate --ios --android \
    --iconBackgroundColor '#3b1f2b' --iconBackgroundColorDark '#3b1f2b' \
    --splashBackgroundColor '#fbe9e2' --splashBackgroundColorDark '#2e1621'
  cd native/casa && npx @capacitor/assets@4.0.0 generate --ios --android \
    --iconBackgroundColor '#f4b6a6' --iconBackgroundColorDark '#f4b6a6' \
    --splashBackgroundColor '#3b1f2b' --splashBackgroundColorDark '#3b1f2b'
  ```
- Dacă ai o iconiță făcută de un designer, înlocuiește `assets/icon-only.png` (1024×1024, fără transparență), `icon-foreground.png` (P-ul pe transparent, în cercul central de 66%) și `icon-background.png`, apoi rulează comanda de mai sus.

---

## 8. Dacă ceva nu merge

| Problemă | Ce faci |
| --- | --- |
| Avertisment în Xcode: „GoogleService-Info.plist lipseste” | Normal până faci pasul 3.1. Aplicația merge, dar fără login Google/Apple și fără push |
| „No account for team” / „Signing requires a development team” | Alege Team-ul la 5.1 |
| Login-ul Google pe Android eșuează imediat | Lipsește amprenta SHA-1 în Firebase (3.2) sau `google-services.json` e vechi. Descarcă-l din nou după ce adaugi amprentele |
| Push-ul nu ajunge pe iPhone | Verifică cheia APNs în Firebase (3.5), `FCM_ENABLED` în Worker și testează pe telefon real (Simulatorul nu primește push FCM) |
| Linkul `/j/...` deschide Safari, nu aplicația | Verifică `APPLE_TEAM_ID` și fișierul `apple-app-site-association` (4). Reinstalează aplicația: iOS citește fișierul la instalare |
| Am șters folderul `ios/` sau `android/` | `cd native/<app> && npx cap add ios` (sau `android`), apoi `bash scripts/build-native.sh <app>` (reaplică setările) și comanda de iconițe de la 7 |
| Prima scanare QR pe Android spune că nu e disponibilă | Telefonul descarcă modulul de scanare Google la prima folosire. Încearcă din nou după câteva secunde |
| Erori ciudate după actualizarea pachetelor | În Xcode: File → Packages → Reset Package Caches, apoi Product → Clean Build Folder |

### Note tehnice

- **Pluginuri** (versiuni fixe în `package.json`):
  - ambele aplicații: `@capacitor/app`, `@capacitor/splash-screen`, `@capacitor/status-bar`, `@capacitor-firebase/messaging`;
  - Portafiltru: `@capacitor-firebase/authentication` (Google și Apple, `skipNativeAuth: true`: pluginul doar obține credențialul, iar login-ul îl face SDK-ul web Firebase);
  - Portafiltru Casă: `@capacitor-mlkit/barcode-scanning`.
  - Portafiltru Casă nu are pluginul de autentificare, pentru că personalul intră cu email și parolă.
- **iOS folosește Swift Package Manager** (fără CocoaPods), pentru că pluginurile Firebase nu mai suportă CocoaPods. ML Kit vine pe SPM dintr-un pachet al comunității (`google-mlkit-swiftpm`), marcat „experimental” de autorii pluginului. Dacă vreodată nu mai compilează, `native.js` știe să folosească și pluginul oficial `@capacitor/barcode-scanner`: îl instalezi în `native/casa` în locul celui ML Kit și rulezi build-ul.
- **Fără service worker** în aplicații: actualizările vin prin magazin.
- iPhone-ul e doar portret pentru Portafiltru. Portafiltru Casă merge și pe iPad, în orice orientare.

### Pentru dezvoltatori: `window.BoabeNative`

Scriptul e `public/shared/native.js`. Pe web toate funcțiile întorc `null`/`false` și nu aruncă erori.

| Funcție | Întoarce |
| --- | --- |
| `isNative()` | `true` în aplicațiile native |
| `platform()` | `'ios'`, `'android'` sau `'web'` |
| `app()` | `'boabe'`, `'casa'` sau `null` |
| `has(feature)` | dacă e disponibil: `'google'`, `'apple'` (doar iOS), `'push'`, `'scan'` |
| `signInGoogle()` | `Promise<firebase.auth.AuthCredential \| null>`; apoi `auth.signInWithCredential(cred)` |
| `signInApple()` | la fel, doar pe iOS. `lastProfile.displayName` are numele (doar la primul login), iar `lastProfile.authorizationCode` servește la revocare, la ștergerea contului |
| `signOut()` | închide și sesiunea nativă Google; se cheamă la logout |
| `pushToken()` | cere permisiunea și întoarce tokenul FCM sau `null`; se trimite cu `POST /api/push {fcmToken}` |
| `onPush(cb)` | push primit cu aplicația deschisă: `cb({ title, body, data })`; întoarce funcția de dezabonare |
| `scan()` | textul codului QR scanat sau `null` (anulat sau indisponibil) |
| `onDeepLink(cb)` | `cb({ url, path, params, cafe, join, slug, cont, source })`, cu `source`: `'launch'`, `'link'` sau `'push'`; linkurile sosite înainte de abonare sunt livrate la abonare |
| `lastError` | după un `null`: `'canceled'`, `'unavailable'`, `'denied'`, `'not-configured'`, `'installing'`, `'failed'` |

Pe Android, butonul „Înapoi” trimite pe `window` evenimentul `boabe:back`. Dacă pagina cheamă `preventDefault()` pe el (de exemplu, ca să închidă o fereastră), aplicația nu mai merge înapoi.

În aplicațiile native, pe `<html>` există clasele `native` și `native-ios` sau `native-android`.
