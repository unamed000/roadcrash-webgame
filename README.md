# Road Crash Multiplayer

A Road Rash–style motorcycle combat racer for the browser. One person hosts, shares the link, and up to 12 riders race (plus up to 8 AI riders) while punching, clubbing and chaining each other off their bikes.

## Run it

```bash
npm install
npm start          # http://localhost:3000  (set PORT=xxxx to change)
```

1. Open the page, enter a name, click **Host a race**.
2. Copy the room link from the lobby and send it to friends (max 12 riders per room). The link keeps working: if the room was closed, the first person to open it recreates it with the same code and becomes the host.
   Or pick **BROWSE RACES** on the main menu to see every open lobby (rooms still waiting to start, with at least one rider and a free slot) and join one with a click. The list refreshes every 3 s.
3. Pick the track, length and number of AI riders, then hit **Start race**.

### Letting friends join

`localhost` links only work on your own machine. Options:

- **Same Wi‑Fi/LAN:** the server prints a `LAN: http://192.168.x.x:3000` address on startup. Open the game from that address so the share link uses it.
- **Over the internet, quick:** run a tunnel and open the game from the public URL it prints, e.g. `cloudflared tunnel --url http://localhost:3000` or `npx localtunnel --port 3000`.
- **Permanent:** deploy to any Node host that supports WebSockets (Render, Railway, Fly.io…). The start command is `npm start`; the app respects `PORT`.

## Controls

Ctrl also jumps, but **Ctrl+W closes the browser tab** (the game asks you to confirm during a race) and on macOS **Ctrl+arrow keys switch desktops**. Shift avoids both.

| Key | Action |
| --- | --- |
| ↑ / W | Throttle |
| ↓ / S | Brake |
| ← → / A D | Steer |
| Z / J | Attack left |
| X / K | Attack right |
| Space | Attack nearest rider |
| Hold any attack key | Tuck behind the windscreen (+20% top speed, drains stamina) |
| Shift / Ctrl | Jump: tap for a hop, hold for a big jump |
| C / L | Use your item: pour oil behind you, or fire a missile |
| M | Mute everything |
| N | Music on/off |

**Phones and tablets** (landscape only; portrait shows a "turn your phone" screen, and Android goes fullscreen and locks to landscape):

- **Left thumb, floating joystick:** touch anywhere on the left side and keep your finger down, then drag. Up = gas, down = brake, sideways = steer, all analog. For example, 11 o'clock = accelerate and steer left, and 3 o'clock = coast and steer hard right.
- **Right thumb:** **HIT** (swings at the nearest rider) and **JUMP** (tap for a hop, hold for a big jump).

## Music

Drop MP3/OGG files into `public/assets/music/` and list them in `public/assets/music/playlist.json`:

```json
["track1.mp3", "track2.mp3"]
```

Tracks play in order during races (starting at a random one) and loop. An empty list means no music.

## Gameplay

- **Weapons:** fists by default. Glowing **club**, **crowbar** and **chain** pickups lie on the road. Ride over one to grab it. It disappears for everyone and comes back after 25 s. Knocking out an armed rider also steals their weapon, and getting knocked out costs you yours.

  | Weapon | Damage | Reach | Knockback |
  | --- | --- | --- | --- |
  | Fists | 9 | short | light |
  | Club | 15 | medium | medium |
  | Crowbar | 18 | medium+ | heavy |
  | Chain | 21 | long | heaviest |

- **Hammer:** melee weapon pickup with fist-length reach (the shortest) but the heaviest hit: 30 damage and the biggest knockback.
- **Durability:** a picked-up or stolen weapon breaks after 5 hits that land, and you're back to fists. The cop's baton never breaks.
- **Oil slick:** oil cans are road pickups, and you can carry one alongside your weapon. Press C (or OIL on mobile) to pour a slick behind you. It lasts 20 s. Anyone else who rides over it spins out: a strong wobble, a sideways shove, 30% speed lost, and weak steering for ~1.6 s. If the spin throws them into traffic, you get the credit. You can't slip on your own oil, and jumping clears it. AI riders use oil too.
- **Missile:** a road pickup that shares the item slot with oil. Picking up a new item replaces the old one. Press C (or FIRE on mobile) to launch it at the next rider ahead of you. The target gets a lock-on warning with a beeping countdown bar. The only way to dodge is to jump at the right moment (JUMP! flashes when it's close), and then the missile flies on to the next rider ahead. A hit blows the rider off their bike. AI riders fire and dodge missiles too.
- **Shield:** item. Press C to get a 3 s bubble. It blocks every strike, missile, oil slick and pedestrian penalty, and stops you from crashing. Any car you drive into explodes (it's gone for 20 s), and any bike you touch crashes. The armored car only bounces off.
- **Effect tiles:** glowing strips painted across one lane, or sometimes the whole road. They trigger the moment you ride onto one; there's nothing to pick up or press. Blue tiles with arrows are a **jet boost**: 1 s of double top speed (up to 160 MPH) that then eases back off, with normal handling. Crashing ends it. Orange tiles are a **launch**: an automatic jump twice as high as the biggest normal jump, with no stamina cost, clearing anything on the road. Jumping over a tile skips it. AI riders and cops get the same effects.
- **Minigun:** item with unlimited ammo, kept until you pick up a different item. Hold C to fire about 4 shots a second straight ahead in your lane. Each bullet does 20 damage to riders, cops and armored cars.
- **Item boxes:** every ~450 segments a row of 5 "?" boxes spans the road. Hitting one gives you a random item that replaces your current one. Boxes come back after 6 s.
- **Revenge:** whoever knocks you out becomes your revenge target, marked by a red crosshair only you can see. Your next 3 hits on them do double damage (**x2!**, or **x6!** if they're exhausted). AI riders hold grudges too and go after whoever knocked them out.
- **Pedestrians:** people cross the road. Hitting one doesn't crash you, but it drains all your stamina (you're exhausted) and costs half your current health. They go flying and walk back in 20 s later. You can jump over them.
- **Knockback:** every hit shoves the victim sideways and cuts their steering for about 1–1.5 s (longer with heavier weapons). Use it to push riders into traffic or roadside objects. The kill feed credits you ("X slammed Y into traffic!").
- **Stamina:** the yellow bar under your health. Each strike costs 1/5. A **tap** jump (hop) costs 1/3 and clears cars and vans. **Holding** the jump key stretches it into a big jump for 1/2 in total, which clears trucks. Stamina refills 1/5 every 2 s, with a 1 s pause after you run dry. At zero you're **exhausted**: you take ×3 damage and steering gets much heavier. The opponent's bar shows when they're exhausted, which is your moment to strike.
- **Tuck (hide from the wind):** hold an attack key (or HIT on mobile) to tuck. It drains 1/10 stamina every 0.5 s and lets you go 20% past top speed (stacks with the wind trace). Hold too long and you run dry, which leaves you exhausted. A quick tap still strikes. Strikes fire when you release the key, so a hold can become a tuck.
- **Health regen:** after 5 s without taking damage, health refills at 4 per second.
- **Hit feedback:** every hit shows a floating damage number (red **x3!** on exhausted riders), a starburst, weapon-colored sparks, and a white flash on the victim.
- **Jumping:** in the air throttle and brake do nothing (you coast), steering is reduced, and nobody can hit you. Time it: jump earlier the faster you're closing on traffic, especially oncoming trucks.
- **Wind trace (slipstream):** every racer leaves wind streaks behind them. Ride along the path a rider took (the streaks follow their line through curves and lane changes, up to ~100 road segments back) and your top speed goes up 10% (150 → 165 MPH). The boost lingers briefly after you leave the trail. Only human players get the boost, which helps them catch the pack and start a fight.
- **The cop:** rides a much stronger bike (96 MPH top speed vs your 80, 4× acceleration) so it can always catch the leader. From 20 s in, a police rider spawns behind whoever is in 1st place (human or AI) and hunts only them with a baton. It switches when the lead changes. It has 1/3 of a normal rider's health and swings at most once every 2 s, and anyone can fight back. A cop that gets knocked out, crashes, or falls far behind disappears and returns 15–25 s later. Taking one down pays a $250 bounty. Listen for the siren.
- **Patrol cops:** on top of the chaser, there are (riders + AI riders) / 2 patrol cops, rounded. From 10 s in they spawn one by one around random riders at any position, either behind or ahead of them, and fight them for about 30 s before switching to someone nearby. Same health, baton and bounty as the chaser.
- **Armored cars:** one per 3 riders (players + AI), rounded, minimum 1, staggered from 25 s in. Each one picks a random rider at any position, waits on the road far ahead of them, and lets them catch up into its lane. Then a countdown bar appears above it, and when the bar runs out it slams on the brakes (red lights, BRAKE!). Swerve out of its lane or do a big jump to clear it, or you crash. It does this 3 times, then drives off. Melee can't hurt it. It has 200 HP: 10 minigun bullets destroy it, or a single missile does. Destroying one pays $500. It comes back 10 s after being destroyed, or 15–25 s after leaving.
- **Crashes:** you're back on the bike 0.5 s after going down.
- **Handling:** the faster you go, the less the bike turns, and leaning costs speed. Hard curves need you to back off to ~115 MPH, medium ones to ~125.
- **Crashes:** hitting traffic (same direction or oncoming) or roadside objects throws you off the bike. You're back on after a couple of seconds, with a short invulnerability blink.
- **Offroad** slows you down hard.
- **Prize money** goes to finishers by position and builds up across races in the room (season standings on the results screen).
- AI riders rubber-band to stay near the humans, pick fights, and also crash.

## How it works

- `server.js` – static file server plus a WebSocket server (`/ws`). It owns rooms, the lobby, the race clock, AI riders, hit routing, knockouts/loot and results.
- `shared/game.js` – code shared by server and browser: seeded track generation, deterministic traffic, rider physics, collisions and combat rules. Both sides build the same track and traffic from the race seed, so only rider states go over the wire.
- `public/` – canvas pseudo-3D renderer (segment-projected road, like the 16/32-bit racers), procedurally drawn sprites, WebAudio engine/impact sounds, HUD and lobby UI.

Each client simulates its own bike and sends its state 20×/s. Other riders are interpolated about 100 ms behind. Hits are detected by the attacker and applied by the victim (players) or the server (bots). The client is trusted, which is fine for friends but not cheat-proof.

## Art credits

Rider sprites in `public/assets/biker.png` are from Sega Genesis *Road Rash* (© Electronic Arts), ripped by Kimono. They're used here for a private fan project only. Swap them out before publishing the game anywhere public. Cars, scenery and HUD are drawn in code.
