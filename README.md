# kiekapp.de

Website von Kiek: Startseite mit Warteliste, Impressum, Datenschutz, Nutzungsbedingungen.
Reines HTML/CSS/JS, gehostet über GitHub Pages mit eigener Domain (`CNAME`).

- `index.html` – Startseite (Design: Entwurf A „Zimmer-Kacheln“)
- `assets/site.css` – Farben und Schriften aus dem Kiek Design System; Schriften liegen lokal (`assets/fonts`, keine Google-Server)
- `assets/waitlist.js` – trägt E-Mails in die Supabase-Tabelle `waitlist` ein (Migration im Repo `kiek-app`, nur Eintragen, kein Lesen von außen)
- `impressum/`, `datenschutz/`, `nutzungsbedingungen/` – ausgefüllt (Stand Dezember 2026). Vor dem App-Start rechtlich prüfen lassen; Datenschutz für die App ergänzen.
- Zimmerbilder in `assets/rooms` stammen aus den Test-Panoramen. Nur Zimmer zeigen, deren Besitzer zugestimmt haben.

Warteliste ansehen: Supabase-Dashboard → Table Editor → `waitlist`.
