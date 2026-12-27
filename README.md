# SCHIETFABRIEK — 3D Co-op Zombie Shooter

Een realistische, speelbare 3D co-op zombie shooter browsergame gebouwd met **Three.js**, **Node.js**, **Express** en **WebSockets**.

## Kenmerken

- **Echte Co-op Multiplayer (1–4 spelers):** Maak een co-op lobby met kamercode of sluit aan bij een actieve wedstrijd. Server-authoritative simulatie synchroniseert zombies, kogels, headshots, kills, waves en scores.
- **Samenwerken & Revive-systeem:** Uitgeschakelde teamgenoten kun je binnen 25 seconden reviven met `[E]`. Vul munitie aan bij de Munitiekisten op de map.
- **Wave-systeem & Slimme AI-zombies:** Vier zombie-types (*Besmette Arbeider*, *Sprinter*, *Fabrieksbeul* en *Chemische Mutatie*) spawnen op 8 verschillende locaties rondom de fabriek en worden iedere wave sterker.
- **Geld-, Wapenwinkel-, Wapenkist- & Inventarissysteem:**
  - Start met een beperkt budget (€500) en kies voor elke wedstrijd uit **3 standaard startwapens** (*M9 Tactical*, *M4A1 Fabriek*, *M870 Breacher*).
  - Verdien geld na iedere wave op basis van kills, headshots en prestaties; je saldo, gekochte wapens, level en statistieken worden blijvend opgeslagen op de server (`server/data/profiles.json`).
  - Koop betere pistolen, assault rifles, shotguns, SMG's en sniper rifles in de **Wapenwinkel**, of open **Wapenkisten (Crates)** met geanimeerde roulette.
- **Interactieve 3D-Wapenweergave:** Inspecteer en draai elk 3D-wapenmodel rechtstreeks in het hoofdmenu.
- **Volledige Map — Verlaten Industrieterrein (Sector 4):** Fabriekshal, verlaten bakstenen loods, gestapelde zeecontainers, opslagplaatsen, toegangswegen, 8 zombie-spawns, dynamische schaduwen en Google AI PBR-textures.

## Starten

```bash
npm install
npm start
```

Open daarna in je browser: **http://localhost:3000** (open meerdere tabbladen of verbind via je lokale netwerk om direct co-op multiplayer te spelen).

## Besturing

| Toets | Actie |
|---|---|
| `W A S D` | Bewegen |
| `Shift` | Sprinten |
| `Spatie` | Springen |
| `Linkermuisknop` | Schieten |
| `Rechtermuisknop` | Richten (ADS / Sniper Scope) |
| `R` | Herladen |
| `1` / `2` of Scrollwiel | Wapen wisselen (Primair / Secundair) |
| `E` | Munitiekist gebruiken / Teamgenoot reviven (ingedrukt houden) |
| `F` | Tactische zaklamp aan/uit |
| `Tab` | Scorebord bekijken |
| `Esc` | Pauzemenu & instellingen |
