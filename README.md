# 1v1me

A 1v1 MOBA-style web game: a three.js 3D client and an authoritative Colyseus server, written in
TypeScript and sharing one simulation.

```bash
npm install
npm run dev     # server on :2568 + client (Vite prints its URL)
npm test        # sim rules, prediction over a fake laggy network, server integration
npm run typecheck
```

The start menu offers these modes:

| Mode | What runs where |
|---|---|
| **Find a duel** | Online 1v1 with whoever else is looking. Open two tabs or browsers to play yourself |
| **Create a room** | A private online 1v1. Choose the **starting level** (1, 3 or 6), create it, then send your friend the **4-digit code** or the link; the waiting room has a button to copy each |
| **Room code + Join** | Type the code a friend sees to join their room. Opening their link joins it at once |
| **Online practice** | You vs the practice bot, with the bot running on the server |
| **Offline practice** | Everything in the browser, no server needed |

Set `VITE_SERVER_URL` to point the client at a server elsewhere (default: this host on
port 2568), and `PORT` to change the server port.

## Controls

These are the default keys. Settings → **Hotkeys** changes them: click a key, then press the new one.

| Input | Action |
|---|---|
| Right-click | Move, or attack an enemy under the cursor. Hold to keep moving toward the cursor |
| A + left-click | Attack-move: attacks the enemy nearest your champion, or walks there attacking whatever comes into range (Settings → "Attack move on cursor" targets near the cursor first) |
| ` (hold) | Target champions only: clicks and attack-moves ignore minions and turrets |
| Q W E R | Cast, per your cast mode (see Settings). Right-click while aiming cancels |
| D F | Summoner spells (Flash and Ignite by default; pick them in champion select). They cast at the cursor at once; Ignite and Exhaust go on the enemy champion under or nearest the cursor |
| 1, or click the potion | Drink a Health Potion (see [Health Potions](#health-potions)) |
| 4 | Place a ward at the cursor (see [Wards](#wards)) |
| Tab (hold) | Scoreboard: how to win, both champions' CS, kills, level, summoner spells, item and potions left |
| S | Stop, and pause auto-attack until your next order |
| Ctrl/Alt + Q W E R, or click **+** | Spend a skill point on that ability. Browsers keep Ctrl+W for closing the tab, so Alt works too; in full screen (Chrome/Edge) Ctrl+W reaches the game |
| **Full screen** button (menu, or bottom-right in game) | Toggle full screen. In Chrome/Edge it also captures the keyboard, so hold Esc to leave |
| Space (or F1) | Center on your champion; hold to keep following it, release to free the camera again |
| Y | Lock or unlock the camera |
| Screen edge, arrow keys, middle-button drag | Pan the free camera |
| Mouse wheel | Zoom in and out (from LoL's default distance down to 60% of it) |
| Esc | Put away an aimed ability; otherwise open the menu: music on or off, and Forfeit (asks first). The match goes on behind it |

### On a phone or tablet

Hold it sideways: upright, it only shows a reminder to turn it, and a match goes on behind that.
A touch screen gets its own controls and HUD, after Wild Rift's; they send the
same orders as the mouse and keyboard, so phones and computers play each other. On a computer with
a touch screen, the first touch brings them up and moving the mouse puts them away. A small phone
next to a name (champion select, scoreboard, over the champion's head) tells who plays by touch.

Android goes full screen and stays sideways when a match starts. An iPhone's browser has no full
screen for games, so there the **Full screen** button explains how to add the game to the Home
Screen (`public/manifest.webmanifest`, icons in `public/icons/`), which opens it without the
browser's bars. Keeping the screen on, and Android's offer to install the game, need https; over a
plain http address on your Wi-Fi they do nothing.

| Touch | Action |
|---|---|
| Left thumb, anywhere in the lower left | The stick: walk that way. It starts where your thumb lands and follows it |
| Big button | Attack: a champion in range first, then the nearest minion. Hold it to keep attacking, also while walking: you stop just for each hit |
| Big button, dragged onto someone | Lock that target. It stays locked until it dies or gets away |
| Helmet, tower | Attack only minions (the weakest in range) or only the turret |
| Ability, tapped | Aims by itself: at the enemy champion where they stand now, else the nearest minion, else where you're heading. It doesn't lead the shot, so aiming by hand is better |
| Ability, dragged | Aim by hand; it goes off when you let go. Slide onto the **✕** to cancel |
| Flash, dashes and blinks, tapped | Go where the stick points |
| Ward, tapped | Into the nearest brush in reach, or ahead of you. Drag to place it yourself |
| The row with **+** | Spend a skill point |

Settings → **Touch controls** has:

- **Move stick**: where your thumb lands, or always in its place.
- **Attack button hits**: champions first, the closest enemy, or the lowest health.
- **Arrange the buttons**: drag each to where you want it, and make them all smaller or bigger
  (80 to 120%). A button can't go on top of another, or so near the **✕** that aiming would cancel.

Some abilities have their own way:

- **Arc Lance** charges while you hold it, and fires where you drag when you let go.
- **Rite of Ascension**: once it is up, tap the ground for each shot (the big button fires at the
  enemy champion). Pushing the stick anew ends it; a stick you were already holding doesn't.
- **Guardian Leap** tapped shields you; within 3 seconds of placing a ward it hops to the ward, and
  so does **Brazier Leap**.
- **Drifting Cut** tapped goes through the enemy nearest where the stick points.

The camera stays on your champion, a little closer in than on a computer. The rules are in
`src/client/touchAim.ts` (who and where a tap or a drag means) and `src/client/touchControls.ts`
(what each finger does); button places and sizes are at the top of `src/client/touchLayout.ts`.

### Graphics

Settings → **Graphics**. Low draws fewer pixels and a plain dark spot under each unit instead of
real shadows, which halves what the graphics chip is asked to draw. Automatic starts on high and
turns to low for the rest of a match that stays under about 42 frames a second
(`src/client/graphics.ts`).

### Camera

The camera works like LoL's (Controls and Hotkeys on the LoL wiki). It starts **free** by
default; Settings → "Camera at start" switches that, like LoL's Default Camera Mode. A
free camera jumps back to your champion when you respawn ("move camera on revive").
Locking or following uses LoL's **Per-Side Offset** by default: the view sits a bit toward
the enemy base (up-right from the blue side, down-left from the red side), so you see
more of the lane ahead. Settings → "Camera lock mode" → Fixed puts your champion dead
center instead. The offset is 17% of the screen height (`SIDE_OFFSET` in
`src/client/camera.ts`); LoL doesn't publish its exact amount.

**Settings** (start page) has LoL's three cast modes, as a default plus per-key overrides,
saved in the browser:

| Mode | Behavior |
|---|---|
| Quick cast (default) | Casts at the cursor the moment the key goes down |
| Quick cast with indicator | Hold to aim, release to cast |
| Normal cast | Press to aim, left-click to cast; press the key again to put it away |

**Hotkeys** in Settings lists every action with its key (`src/client/keys.ts`). A key that is already
taken swaps with the one it replaces, so no action ends up without a key, and "Reset to defaults"
goes back to LoL's. Escape, the arrow keys, Ctrl, Alt, Shift and the browser's F5, F11 and F12
can't be assigned; mouse buttons are fixed. Ctrl/Alt + an ability's key levels it up wherever that
key is. F1 also follows your champion and the numpad's digits work like the ones above the letters,
unless you give them something else. While you pick your starting item, 1 to 4 do only that. Keys
are stored by position on the keyboard (`KeyboardEvent.code`), and the HUD shows the ones you chose.

Settings also has a **Language** picker: English, 繁體中文, 日本語 or 한국어 (all text is in
`src/client/i18n.ts`). It starts in the browser's language when that's one of these.

**Music**: one looping track for the start page and champion select, another, quieter one for
the match (`src/client/music.ts`). Browsers only allow sound after your first click or key
press. The "Music: on" button on the start page and in the Esc menu mutes both, and Settings → "Music volume" sets how loud
they are. If music is off when the page opens, no track is downloaded. The
files in `public/music` are "Danger in the Forest" (menu) and "Elfin Forest" (battle) from
ithappy studios' Mystic Realm Music Pack, whose license allows use in games without credit but
not passing the tracks on by themselves. Both are leveled to -16 LUFS, with the battle track's
swells evened out, and saved as 128 kbps AAC.

**Combat sounds**: every champion's attacks and abilities play recorded sounds from
`public/sfx/combat`. Which one, how loud, how deep and how long is one table, `CHAMPION_SOUNDS` in
`src/client/combatSfx.ts`; minions and turrets are silent on purpose. They play when the game says
so: attacks as the blow lands or the missile leaves, and what comes later (a leap's landing, a
delayed blast, Final Gale's cuts) when it does. Charging sounds stop when the cast ends or is
broken. Sounds further than 1000 from your champion get quieter, and past 2600 are silent
(`src/client/soundBank.ts`). The "Sound effects volume" slider in Settings and in the Esc menu sets
how loud they, the summoner spells and the menu sounds are, down to off (`src/client/audioOut.ts`). They come from [RPG Essentials SFX](https://leohpaz.itch.io/rpg-essentials-sfx-free)
by Leohpaz: free to use in projects, commercial ones too, credit appreciated but not required; the
pack itself may not be sold or passed on. Each clip is trimmed so it starts at once, and leveled
(loudest 0.2 s at -14 LUFS, peaks under -1.5 dB):

| File | In the pack | File | In the pack |
|---|---|---|---|
| `absorb` | 39_Absorb_04 | `guard` | 17_Def_buff_01, first pulse |
| `bite` | 08_Bite_04 | `hit` | 61_Hit_03 |
| `block` | 39_Block_03 | `ice` | 13_Ice_explosion_01 |
| `charge` | 45_Charge_05 | `jump` | 30_Jump_03 |
| `claw` | 03_Claw_03 | `power-up` | 16_Atk_buff_04 |
| `cut` | 77_flesh_02 | `punch` | 15_Impact_flesh_02 |
| `debuff` | 21_Debuff_01 | `rise` | 48_Speed_up_02 |
| `earth-rumble` | 30_Earth_02, first half | `shimmer` | 44_Sleep_01 |
| `earth-crash` | 30_Earth_02, second half | `slash` | 22_Slash_04 |
| `encounter` | 55_Encounter_02 | `swing` | 56_Attack_03 |
| `equip` | 070_Equip_10 | `teleport` | 88_Teleport_02 |
| `evade` | 35_Miss_Evade_02 | `thunder` | 18_Thunder_02 |
| `fire` | 04_Fire_explosion_04_medium | `wind` | 25_Wind_01 |

## Matchmaking and champion select

Every mode goes the same way, like LoL's blind pick:

1. **Match.** "Find a duel" waits for an opponent (and "Create a room" for your friend),
   showing how long you've waited. Practice modes match you with the bot at once, after you choose
   the starting level.
2. **Champion select**, 60 seconds (`src/net/champSelect.ts`). Both players pick at the
   same time, and neither sees the other's champion until the loading screen, only whether
   they have locked in. Click a champion to select it, set your summoner spells (D and F)
   and press LOCK IN. The **Random** tile hovers another random champion each time you press it,
   as in LoL; you still lock in yourself. When time runs out, whatever you selected locks in; if you selected
   nothing, you get a random champion. If someone leaves, the other goes back to waiting.
   In practice (offline or online) you also choose the bot's champion: its card shows it
   openly, with a **Practice opponent** row of portraits under it, until the loading screen.
   Your last choice is remembered (the Wayfinder by default).
3. **Loading screen**, 5 seconds after both lock in. It reveals both picks, then the fight
   starts and the minion waves march.

The server runs the timer and decides the picks, so nobody can stall or change a locked
champion. Offline practice runs the same `ChampSelect` in the browser. The screen
(`src/client/champSelectScreen.ts`, `champSelect.css`) copies the LoL client's look: navy
and hextech gold, a live 3D "splash" of your pick (`src/client/three/showcase.ts` renders
it, and the portraits, from the champions' Blender models), a shrinking timer bar, a
glowing card while picking, a burst and chime on LOCK IN, and tall cards with a VS on the
loading screen. The sounds are synthesized (`src/client/sfx.ts`).

## How online play works

- **Room codes.** "Create a room" asks the server for a private room; `server/DuelRoom.ts`
  gives it a free random code from 1000 to 9999 and uses it as the room's id, so "Join"
  is Colyseus's `joinById(code)`. Private rooms stay out of "Find a duel" matchmaking.
  A room holds two players, so a third can't join. A code is freed when its room closes
  (both players gone), and no two open rooms share one. The minion waves start when the
  match does, after champion select. The link (`src/client/roomLink.ts`) is the page's own
  address with `?room=` and the code; it only works for a friend who can open that address, so not
  if you're on `localhost`. A wrong, full or closed code shows an error on the start page. The
  code entry takes digits only.

- **The server is authoritative.** `src/net/authority.ts` owns the only real `World`;
  `server/DuelRoom.ts` steps it at 30 Hz with Colyseus's fixed timestep. Clients send
  numbered commands (move, attack, cast…). The server validates each one and applies it
  to that client's own unit; a client never picks which unit it controls.
- **Snapshots.** Every tick each client gets a snapshot: the units, projectiles and events of that
  tick that its side can see (see "Brush and fog of war"), plus a private part with its own current order and the last command the server
  applied (and on which tick). These are plain messages, not Colyseus Schema state.
- **Prediction (your champion).** `src/client/prediction.ts` applies your commands to a
  local World immediately. On each snapshot it resets your champion to the server's
  state and replays the commands the server hasn't seen yet, at the ticks they originally
  ran on (using the measured client→server tick offset). Any remaining mismatch is
  blended out over ~60 ms; big ones, like respawns, snap. Only your own champion is
  predicted. Projectiles, damage and the opponent always come from the server.
- **Interpolation (everything else).** Other units and projectiles are drawn a little behind the
  newest snapshot, and events play when the drawing catches up. How far behind adapts to the
  connection (`src/client/smoothing.ts`): 2 ticks (~66 ms) when snapshots arrive evenly, up to 6
  (200 ms) when they don't, so the enemy doesn't freeze and jump.
- **Compression.** Snapshots are ~5 KB, 30 a second. The server compresses them as one stream
  (`server/app.ts`, WebSocket's permessage-deflate), which makes them about 15 times smaller, so each fits
  in one packet. Over a WebSocket a lost packet holds up everything behind it, so fewer packets
  also means fewer stalls.
- **Comparing.** Add `?predict=0` to the URL to turn prediction off. Simulate lag with
  `COLYSEUS_LATENCY=150 npm run dev:server` (round trip in ms). The top-right HUD shows
  the measured round trip: the time from sending a command to a snapshot that includes it, so it
  counts the wait for the server's next tick too (up to 33 ms).
- **Your missiles.** Your attacks and skillshots are drawn locally the moment the
  prediction releases them (`src/client/cosmetic.ts`); the server's copies of them are
  hidden. Whether they hit is still decided by the server, so damage numbers arrive
  about a round trip after the visual impact.
- **Losing the connection.** You have 30 seconds to come back, and the match goes on meanwhile;
  after that the other player wins. The page reconnects by itself, also after a reload or a phone
  putting it away, and both players see what is going on. A match against the bot waits for you
  instead, and someone alone in a private room keeps it for 5 minutes, enough to send the code from
  another app. The server notices a dead connection within about 4 seconds (`server/app.ts`); the
  rules are in `src/net/authority.ts` (`HoldTiming`), the page's side in `src/client/online.ts` and
  `src/client/rejoin.ts`.
- **Loading.** The bars on the loading screen show what each page has really loaded
  (`src/client/loadMatch.ts`): both champions' models, the turret's, and the canvases to draw on. The
  match starts once both are at 100%, after 5 seconds at the earliest, or without the slower player
  after 30 more (`src/net/champSelect.ts`). Downloads that fail are tried three times. If it still
  can't start, the page says so, and its Reload button leads back into the match.
- **Updating.** Update page and server together. While only one of them is new, each ignores what
  it doesn't know of the other, so nobody is thrown out.
- **Not yet:** rematches.

## The lane

The map is a single mid lane running diagonally from the blue base (bottom left) to the red base (top right),
walled in by jungle, with the river across the middle and, where it ends, an alcove in the outer wall
(see [The alcove, river and turrets](#the-alcove-river-and-turrets)). Each side has a fountain, one
outer turret, and minion waves. The rules follow LoL (minute-0 numbers from the LoL wiki):

- **Waves.** The first wave leaves at 0:10 (LoL: 0:30, shortened so practice starts
  sooner; `WAVES.firstAt`), then one every 30 s (25 s from 14:00, 20 s
  from 30:00). A wave walks out of the base single file, one minion every 0.792 s: 3
  melee, then the siege minion, then 3 casters. Siege minions join wave 3 and every 3rd
  wave after (every 2nd from 14:00, every wave from 25:00). From 14:00 a wave with a siege
  minion has one melee fewer, and from 30:00 every wave has one caster fewer. In a duel,
  waves start once both players are in.
- **Minions.** Melee 465 HP / 11 AD / 110 range, caster 284 / 21 / 550, siege 835 /
  37.5 / 300, all moving at 350. They deal **60% damage to champions** and to turrets
  (siege 84% to turrets). Against other minions they add bonus damage of 2% (melee), 3.5%
  (caster) or 5% (siege) of the target's current health.
- **Minion aggro.** Minions notice targets within 500 units and re-check every 0.25 s,
  between attacks, in LoL's order:
  1. an enemy champion attacking an allied champion within 1000 of the minion
  2. an enemy minion attacking an allied champion
  3. an enemy minion attacking an allied minion
  4. an enemy turret attacking an allied minion
  5. the closest enemy minion
  6. the closest enemy champion
  7. the closest enemy turret

  A minion only switches to something more urgent than its current target. Only basic
  attacks and unit-targeted abilities on a champion draw minions; skillshots don't. As of
  patch 26.10, hitting minions doesn't draw them either. A champion stays a priority for 2
  s after their last hit on an allied champion, then the minions go back to the wave. LoL
  says only "a short time", so 2 s is an estimate. Calls for help are ignored while a
  minion is hitting a turret.
- **Turret.** 9000 HP, 182 damage per shot at 0.83 shots/s, with 750 range from its center.
  It keeps a target until the target dies or leaves range. New targets go by type: siege,
  then melee, then caster minions, then champions. If it isn't already shooting a
  champion, an enemy champion damaging an allied champion within 1400 pulls it onto that
  champion; for turrets any damage counts, skillshots included. Its shots take 45% of a
  melee minion's max health, 70% of a caster's and 14% of a siege minion's. Each shot
  that hits a champion makes later shots stronger (+50% each, up to +150%). This wears off
  5 s after its last champion shot, and switching targets doesn't reset it. Only basic
  attacks damage it, and melee champions deal 20% more. Skillshots fly past it, and units
  walk around it. It has 60 armor and magic resist, and its shots ignore 30% of armor (see
  "Armor and magic resist").
- **Last hits.** Gold goes to whoever lands the killing blow (20 / 14 / 50 per minion, 300
  per champion, 50 per turret). Hold Tab to see both champions' CS; the end screen shows gold. There is no shop; gold only keeps score.
- **Fountain.** Standing in your own fountain heals 10% of max health and mana per second.
- **Winning.** The first of three conditions ends the match:
  - **First blood:** the first champion to die loses, to anything (champion, minion or turret).
  - **First turret:** the side whose turret falls first loses.
  - **First to 50 CS** (`CS_TO_WIN`): the first champion to last-hit 50 minions wins.

  Forfeiting (Esc menu) or leaving a match in progress loses it: the other player gets Victory. (Leaving
  during champion select just sends the other player back to waiting.) Once two players
  are in champion select the room is locked, so matchmaking never puts a stranger into it.

  The HUD lists the conditions and shows both CS counts. When one is met, the game
  freezes: no more time passes, waves stop and the bot stops. A Victory or Defeat screen
  says why and shows K/D, CS and gold. "Back to menu" (or Enter) reloads the page, which
  ends the game and closes any server connection. The usual LoL 1v1 rules use 100 CS;
  this uses 50 to keep matches short.
- **Ability rules on the lane.** Wayfinder's Rune Orb passes through minions (it only hits
  champions) and Skyline Barrage deals 150 to minions (rank 1), like Ezreal's W and R. Shadeblade's
  W cooldown refund and his death mark only count champions.
- **What you see.** Enemy turret range appears as a red ring when you get close, and
  turns bright while the turret is shooting you. A beam shows what each turret is
  targeting. Damage numbers only appear for damage you deal or take.
- **Sources.** These numbers are from the official LoL wiki pages for minions, the three
  minion types and turrets, plus coverage of patch 26.10.
- **Not modeled yet:** minion upgrades every 90 s (the wiki gives only start and end
  values), turret damage growth, plating gold, the 80% damage reduction when no enemy minions
  are near, the first wave ignoring champions, minions aggroing
  on a champion who blocks their path, unit collision between champions and minions
  (champions walk through them), experience and levels, inner turrets, inhibitor and
  nexus, recall, and the fountain laser.

### The alcove, river and turrets

**Alcove**: a pocket in the outer (lower right) wall across from the river, after the one in bot
lane on Summoner's Rift. It is 1040 wide at the mouth, 440 deep and centered between the two bases,
so neither side is closer to it. Riot doesn't publish the size of theirs; these numbers are a guess
at the feel. The shape is `ALCOVE_WALL` in `src/sim/terrain.ts`, which the server, offline play and
the client's prediction all use: `clampToWorld` keeps everything out of the walls (blinks, dashes
and knockbacks land at the nearest open spot), and `nextStop` walks units around the corners of its
mouth. Its wall also blocks sight, so from the lane you only see into it through the mouth. Trees
that would cover its floor from the camera are left out.

**River**: `src/client/three/river.ts`. The bed (sand, mud, stones) is painted on the floor, and the
water is one flat sheet over it with a shader: depth from the banks in, light patterns drifting over
the bed, streaks of current, foam along the edge, and rings around whoever wades through. It takes
the scene's sun and shadows. The patterns are a small texture made once at the start, which keeps
the shader cheap. Water, reeds and lily pads are only for looks and don't slow anyone.

**Models** are compressed for the web: after exporting one from Blender, run `npm run models`
(`tools/models/compress.mjs`), which makes it about a third of the size and looks the same. It skips
the ones already done.

**Turrets**: `art/turret.blend` (exported to `public/models/turret.glb`), built by
`tools/blender/turret.py`: a masonry tower with buttresses and team banners, under a crown whose
claws hold a floating crystal. The crystal and the shards around it speed up and brighten before
each shot. A destroyed turret sinks into the ground and leaves its plinth with the rubble on it.

## Input feel

Things LoL does that make its controls feel responsive, from Riot's "The Art of Spell
Casting" tech blog (parts 1 and 2), Riot's patch 8.9 notes on input buffering, and the
LoL wiki's Basic attack and Cast time pages:

- **Postponed spells (input buffering).** A spell pressed while another is still casting
  (or during a dash), or in the last moments of its own cooldown, is held and goes off
  the moment it can. A newer press replaces it (Riot's example: E, W, Q casts E then Q),
  and a move, attack or stop clears it. Riot gives no exact window; queued spells last
  0.4 s here (`SPELL_BUFFER_SECONDS` in `src/sim/world.ts`).
- **Move-to-cast.** A unit-targeted ability (Final Mark) clicked on an enemy champion out
  of range walks you into range and then casts. Ground-targeted abilities clamp to max
  range, as LoL's do by default.
- **Auto attack.** LoL's default setting: an idle champion attacks the nearest enemy that
  comes into its attack range, without chasing it out. Stop (S) pauses it until your
  next order. Settings → "Auto attack" turns it off.
- **Attack-move targeting.** A-click scans for the enemy nearest your *champion* (LoL's
  default), or first near the cursor with "Attack move on cursor". Clicking directly on
  an enemy always attacks it.
- **Already in place:** the one-tick grace at the end of an attack windup, walking into
  range on an attack order, casts that root you but keep your move order for afterwards,
  and prediction of all of the above online.

## Levels and abilities

From the official LoL wiki (Experience, Champion ability and Champion statistic pages):

- **Start.** On the lane, both champions start at **level 1** with **1 skill point** and
  nothing learned (`START_LEVEL`). Against the bot, or in a room you create, you can choose level
  **3 or 6** for both instead (`START_LEVELS`), with as many skill points; "Find a duel" always starts at 1. Abilities can't be cast until they have a rank. The bot
  opens with Q (Ember Warden with E), then learns its other two basic abilities at levels 2 and 3.
- **Skill points.** One per level. A basic ability's next rank unlocks at every odd level
  (rank 2 at 3, rank 3 at 5, rank 4 at 7, rank 5 at 9; max 5). The ultimate can be
  learned at **6**, then ranked up at 11 and 16 (max 3). Points can be spent while dead.
  The HUD shows "+" over each ability that can take a point, rank pips under each slot,
  and your level with an experience ring.
- **Experience.** LoL's table: 280 to reach level 2, then 100 more per level (18,360 total
  for level 18, the cap). A minion's experience (melee 62, caster 31, siege 75) goes to
  enemy champions within 1500 of where it died, whoever killed it. When two share it,
  each gets 65%. A champion kill pays by the victim's level (42 at 1, up to 990 at 18) to
  the killer and to enemy champions within 1600. It pays 20% less per level the receiver
  is above the victim beyond the first (never below 40%), and 20% more per level below.
  Turrets give none.
- **Stat growth.** LoL's curve: `stat = base + g × (n − 1) × (0.7025 + 0.0175 × (n − 1))`,
  for health, mana, both regens and attack damage. Attack speed grows the same way as a
  bonus percentage. Health and mana gained on a level-up are added to the current amounts too.
- **Regeneration.** Champions regenerate health and mana (or energy) all the time while
  alive, from their LoL base stats: Wayfinder (Ezreal) 4 health and 8.5 mana per 5 s
  (+0.65 and +1 growth), Shadeblade (Zed) 7 health per 5 s (+0.65) and 50 energy per 5 s.
  As in LoL, it lands in 0.5-second ticks (`REGEN_TICK_SECONDS`) and stops at the max.
  The HUD shows health and mana bars with "current / max" and the regeneration per second
  at the right end, like LoL's; the fountain heals on top of it.
- **Starting item.** See [Starting items](#starting-items): the one item you pick at the
  start is the only bonus on top of a champion's LoL base stats.
- **Ranks.** Every number that changes by rank on the wiki uses the current rank: damage,
  cooldowns, costs, Shadeblade's slows, energy refund and stored damage. Arcane Bolt
  scales with total attack damage (130%), and Final Mark's detonation adds 100% of it.
- **Uncertain.** The wiki gives champion-kill experience only at level 1 (42) and 18
  (990); the levels between use the commonly cited table. Prey on the Weak's 5% / 7.5% /
  10% steps are assumed to come at levels 1 / 7 / 17. Minion level-ups and the minion
  catch-up experience bonus aren't modeled.
- **Tests and sandboxes.** `World.addUnit` without a `progression` gives a level-1
  champion with every ability at rank 1, which the ability tests rely on.

## Starting items

A match opens with a pick of one starting item, from Howling Abyss's (ARAM's) **Guardian's items**.
The numbers are LoL patch 26.24's, unchanged since 14.12; see `research_notes/ARAM starting items/`.
The game is already running behind the picker. Click a card or press 1–4, and the card your champion
suggests is marked. You can own one, and it can't be swapped; in ARAM they cost 950 of the 1400
starting gold.

| Item | Stats | Passive |
|---|---|---|
| Guardian's Blade | +30 AD, +150 health, +15 ability haste | none |
| Guardian's Hammer | +25 AD, +150 health, +5% life steal | none |
| Guardian's Orb | +50 AP, +150 health | Recovery: 10 mana per 5 s; champions without mana get 15 health per 5 s instead |
| Guardian's Horn | +150 health | Recovery: 20 health per 5 s. Undaunted: blocks 15 damage from each champion attack or ability, before armor and magic resist (not from true damage, so not from Ignite) |

- **Health** is added to current health as well as max, as buying it in LoL would.
- **Ability haste** shortens cooldowns, LoL's way: cooldown × 100 / (100 + haste).
- **Life steal** heals for a share of basic attack damage.
- **Recovery** is added to health or mana regeneration. Flow, energy and Fury aren't mana, so Exiled
  Blade, Veiled Fist and Crescent Maw get the Orb's health instead.
- **Undaunted** only blocks damage from enemy champions, not from minions or turrets.
- **Bonus AD** (for "bonus AD" ratios) is level growth plus the item's AD. Ability power comes
  only from the item, so a mage without the Orb has 0 AP.
- The practice bot buys its champion's suggested item: the Blade for Wayfinder and Crescent Maw,
  the Hammer for Exiled Blade, Veiled Fist and Ember Warden, and the Orb for Arcane Ascendant.

## Health Potions

Every champion starts with **two** (`POTION` in `src/sim/defs.ts`), with LoL's numbers from its wiki (patch 26.24):

- **120 health over 15 s**, 4 every half second. Grievous Wounds cuts it.
- It can't be drunk at full health. While one runs, another can be queued behind it (after 1 s), and that one
  heals once the first is done, even at full health.
- It isn't an order: it works while attacking, casting, stunned or mid-dash, and keeps what you were doing.
- Dying ends it. There is no shop, so two is all you get. The practice bot has two as well, and drinks below 65% health.
- The slot right of the summoner spells shows how many are left, and the seconds still to heal while one runs.

## Wards

LoL's Stealth Ward trinket (`WARDING` and `WARD` in `src/sim/defs.ts`; numbers from its wiki, patch 26.03).
It sees **900** around it for its side, and standing in brush it shows you everything in that patch
(see "Brush and fog of war"):

- **Two charges**, 2 s apart. A charge comes back every 210 s at level 1, down to 90 s at 18, and a ward stands
  90 s, up to 120 s; both go by the two champions' average level. The wiki doesn't say how many LoL starts you with; here it is both.
- It goes to the cursor, up to **625** away; aimed further, it goes as far that way as it reaches (LoL's "clamp
  cast target" option). It is kept on walkable ground, and off turrets.
- It isn't an order: it works while walking, attacking, casting or mid-dash, but not while stunned or airborne.
- **Ward hop**: Veiled Fist's W and Ember Warden's Q go to a ward near the cursor and land right on it. Pressing 4
  and then the leap at once works wherever the cursor is, even far off or over the trees. With the cursor right on one of your wards that is
  too far away, they walk up to it first.
- **The enemy sees it for 2 s** after it is placed, and again for 2 s when someone leaps to it. The rest of the time
  the server doesn't even send it to them. Yours turn see-through while hidden. With no sweeper or control ward, that is their only chance at it.
- It takes three basic attacks from a champion, whatever their damage, and pays 10 gold. Abilities pass it by,
  and minions, turrets, attack-moves and auto-attack ignore it. The practice bot attacks none,
  and places one only in brush you just went into.
- The slot after the potion shows the charges, or the seconds until the next.

## Brush and fog of war

LoL's rules, from its wiki's pages on Brush and Sight. The numbers are `SIGHT` in `src/sim/defs.ts`, and
the rules are `src/sim/sight.ts`.

**Fog.** You see what anyone on your side sees: champions and turrets **1350** around them, minions **1200**, wards
**900**, your base always. Enemies anywhere else aren't drawn, can't be clicked and can't be targeted, and the
ground there is dark. Turrets always show, and so does a champion's death.

**Brush.** Four patches along the lane's upper-left wall, laid out like the ones on that side of the Howling Abyss
bridge: a pair in the middle, here on either side of the river, and one toward each outer turret, just past its
reach (`BRUSHES` in `src/sim/terrain.ts`). The bridge has a fifth on its other side, where this lane has the alcove.

- From outside you can't see who is in a patch, however close. From inside you see that whole patch, and out of it.
- Any sight inside will do: your champion, a minion or a **ward**. Grass you can see into turns see-through.
- Minions and turrets don't attack who they can't see.
- **Losing sight** of someone stops an attack or spell on them that is still winding up, and you walk on to where you
  last saw them. A missile already in the air still lands, and skillshots hit whoever is there, seen or not.
- **Giving yourself away.** Out of the enemy's sight, a basic attack or a spell aimed at someone shows you, and 300
  around you, to them for 2 s. Skillshots don't. An idle champion attacks by itself in brush too, as in LoL: S holds it.

Some abilities see: Echo Strike's and Thunder Stomp's marks and Ignite show their target, Phase Step's bolt finds an unseen
enemy and shows it for 1 s, Squall Wall sees 450 around it, Skyline Barrage 650 around itself as it flies, and Eye of
Ruin and Rite of Ascension where they land. After his first artillery shot, an Arcane Ascendant shows himself to an enemy
champion in its range.

The server sends each player only what their side sees (`src/sim/knowledge.ts`): no positions, missiles, casts or
sounds from the dark. The scoreboard keeps the enemy's level and items as you last saw them, while CS and kills
stay live. LoL's wiki doesn't say how long a blast lights up the ground ("briefly", 1 s here) or what
missiles in flight do when their target disappears.

It is drawn by `src/client/three/sightFog.ts` (a small picture of the map from above, light where you see, that every
piece of scenery looks itself up in) and `src/client/three/brush.ts` (the grass, which sways and parts around whoever walks in it).

## Armor and magic resist

League's rules and live values (patch 26.24); sources are in `reports/Armor and magic resist.md`.
Every attack and ability deals one damage type. Armor reduces **physical** damage, magic resist
reduces **magic** damage, and nothing reduces **true** damage (Ignite). What gets through is
`100 / (100 + resist)`, so 100 armor halves physical damage and each point is worth 1% more
effective health.

| | Armor | per level | at 6 | at 18 | Magic resist | per level | at 6 | at 18 |
|---|---|---|---|---|---|---|---|---|
| Wayfinder (Ezreal) | 24 | +4.2 | 41 | 95 | 33 | +1.1 | 37 | 52 |
| Exiled Blade (Yasuo) | 32 | +4.6 | 50 | 110 | 32 | +2.05 | 40 | 67 |
| Arcane Ascendant (Xerath) | 22 | +4.7 | 41 | 102 | 30 | +1.3 | 35 | 52 |
| Veiled Fist (Lee Sin) | 36 | +4.5 | 54 | 113 | 32 | +2.05 | 40 | 67 |
| Crescent Maw (Renekton) | 35 | +5.2 | 56 | 123 | 28 | +2.05 | 36 | 63 |
| Ember Warden (Jax) | 36 | +4.2 | 53 | 107 | 32 | +2.05 | 40 | 67 |
| Shadeblade (Zed) | 32 | +4.7 | 51 | 112 | 29 | +2.05 | 37 | 64 |
| Minions | 0 | | | | 0 | | | |
| Outer turret | 60 | | | | 60 | | | |

- **Growth** follows the same curve as every other stat, so later levels give more.
- **Damage types.** Basic attacks, minions and turrets: physical. Wayfinder: Q physical, the
  rest magic. Exiled Blade: E magic, the rest physical. Arcane Ascendant: all magic. Veiled
  Fist: E magic, the rest physical. Crescent Maw: R magic, the rest physical. Ember Warden: Q
  physical, the rest magic. Shadeblade: his passive is magic, the rest physical.
- **Order.** Exhaust, then Undaunted's block, then armor or magic resist. Life steal, omnivamp
  and shields work with what is left. Final Mark stores damage as it was before resistances, and
  its detonation is then reduced by armor.
- **Turret.** Falling to 90%, 75%, 55% and 30% health each adds 30 armor and magic resist for
  20 s (Bulwark). From 11:00 it loses 15 of each per minute, down to 0 at 15:00.
- **Changing them mid-fight.** Tearing Rush with Fury strips 25–35% of the target's armor for 4 s;
  Everburning adds armor and magic resist for 8 s.
- **Where you see it.** Your armor and magic resist, as they are right now, are left of your level. Damage numbers show
  what is left after them. The damage numbers in this README are before them.
- **Left out.** Armor and magic penetration for champions, and armor items: no champion here has any. Final Gale's 60% bonus-armor penetration only affects critical strikes,
  which don't exist here.

## Summoner spells

Two per champion, on **D** and **F** (Flash + Ignite by default). Settings → "Summoner
spells" picks them; the two keys always hold different spells. Numbers are from each
spell's LoL wiki page (Summoner's Rift), and the ones that grow do so with your champion's
level, as in LoL:

| Spell | Cooldown | Effect |
|---|---|---|
| Flash | 300 s | Blink up to 400 toward the cursor (the full 400 if aimed farther). No cast time |
| Ignite | 180 s | 600 range, enemy champions only. **70 + 20 per level to 150 at level 5, then +25 per level** (175 at 6, 300 at 11, 475 at 18) true damage over 5 s, in 5 one-second ticks. 40% Grievous Wounds for 5 s |
| Exhaust | 240 s | 650 range, enemy champions only. 40% slow and 35% less damage dealt (not true damage) for 3 s |
| Heal | 240 s | Restores **80 + 14 per level** after the first (80 to 318), plus 30% move speed for 1 s |
| Barrier | 180 s | Shield of **100 to 460 by level** (linear) for 2.5 s |

- **How they cast.** They go off at once and aren't orders: they work during a cast time
  or an attack and keep whatever you were doing, like LoL (where Flash is used mid-cast).
  They don't work mid-dash (Final Mark). Ignite and Exhaust use LoL's center-to-center
  range; aimed at a champion out of range, you walk up to it and cast on arrival.
- **Effects.** Ignite's kill counts as yours (first blood). Grievous Wounds cuts healing
  and health regeneration, Heal included (Heal doesn't cleanse it). Exhaust doesn't
  reduce Ignite. A shield soaks damage before health, and shows as a white stretch on
  health bars (the bar shrinks to fit it past full health, like LoL's). Burning,
  exhausted and shielded champions get a colored ring.
- **Sounds.** Each spell has a recorded sound in `public/sfx`, named after its id (`flash.m4a`, …), and
  `src/client/spellSfx.ts` plays it once per cast, yours or the enemy's. Yours plays as you press the
  key, also online. Casts further than 1000 from your champion get quieter, and past 2600 are silent.
  The files are leveled alike (loudest 0.4 s at -14 LUFS) and saved as AAC, like the music.
- **HUD.** D and F sit right of R, each with the spell's icon from champion select in the spell's
  color; the icon dims under the seconds left while it's on cooldown.
- **The bot** takes Flash + Heal (Ezreal's usual pair): it heals when low with you close,
  flashes away when about to die, and would Ignite a foe it can burn down or Exhaust a
  foe that is winning, if given those.
- **Simplified.** Heal only heals yourself (LoL also heals an ally near the cursor; a 1v1
  has none), and its "recently healed" halving doesn't apply, since its cooldown is
  longer. There's no summoner spell haste. The wiki doesn't give the exact Ignite tick
  timing for the first tick; this uses one tick per second starting 1 s after the cast.
  The wiki's Barrier page lists both 100–460 and 100–502 (to level 20); 460 at 18 matches both.

## Champion: Wayfinder

The playable champion mirrors **Ezreal's kit** (mechanics and rank-1 numbers from
the LoL wiki: Ezreal's 60 base AD). Names and visuals are original, since
Riot's names and art are theirs.

| Key | Ability | What it does |
|---|---|---|
| Passive | Spell Momentum | Each enemy hit by an ability: +10% attack speed for 6 s, up to 5 stacks |
| Q | Arcane Bolt | 1200-range skillshot, 98 damage. On hit, all cooldowns −1.5 s |
| W | Rune Orb | Wide skillshot that marks the first enemy for 4 s. Your next attack or ability on it detonates for 80; an ability detonation refunds 60 mana plus its cost |
| E | Phase Step | Blink up to 475, then a homing bolt (80) at the nearest enemy within 750, preferring marked ones |
| R | Skyline Barrage | 1 s rooted cast, then a map-wide, 320-wide barrage that pierces, 350 (+110% bonus AD, +120% AP) to each champion hit (150 to minions) |

Prediction covers the blink and your casts. Hits, marks, cooldown refunds, mana refunds
and passive stacks come from the server.

The model is `art/wayfinder.blend` (exported to `public/models/wayfinder.glb`), built by
`tools/blender/wayfinder.py`: a young explorer with spiky blond hair in a teal, gold-trimmed tunic, with
a leather harness and glowing amulet, a studded pauldron and gold gauntlet on his left arm and a
layered bracer on his right. His cape and cowl take the team color.

## Champion: Exiled Blade

A melee skirmisher whose kit mirrors **Yasuo's** (rank-1 numbers from LoL's live game data and wiki, patch 26.24; Yasuo's 60
base AD; see `reports/Yasuo stats and ability scaling.md`). Yasuo's doubled critical strike chance, reduced crit damage and R's
armor penetration (crits only) are left out, since there are no crits yet. His resource is **Flow** (0–100), which fills as he moves, so his abilities
cost nothing.

| Key | Ability | What it does |
|---|---|---|
| Passive | Wanderer's Resolve | Flow fills by 1 per 59 units moved (52.5 from level 7, 46 from 13). At full Flow, the next damage from an enemy champion spends it on a 125–600 shield (on the stat growth curve) for 1 s |
| Q | Gale Thrust | 0.35 s thrust, 450 long and 80 wide: 100 to each enemy. A hit gives a stack for 6 s; at 2 stacks the next cast throws a 1150-range whirlwind that pierces and knocks up for 0.9 s. Bonus attack speed shortens its 4 s cooldown (to 1.33 s at 111% bonus) and its cast time (to 0.175 s, or 0.28 s for the whirlwind). Cast during Drifting Cut: a 215-radius circle where the dash ends (which knocks up with 2 stacks) |
| W | Squall Wall | A 320-wide wall 300 in front of him for 4 s (25 s cooldown) that destroys enemy missiles (not turret shots) |
| E | Drifting Cut | Dash 475 through a targeted enemy minion or champion: 74, +25% per recent dash (up to +100% at 4 stacks, 5 s). The same enemy can't be targeted again for 10 s. 0.5 s cooldown |
| R | Final Gale | Blink behind an airborne enemy champion within 1400 (or beside it, to stay out of an enemy turret's range) and hold it in the air for 2 s (LoL: 1 s) while cutting it three times. Neither can act until they land, which deals 200 (+150% bonus AD); if either dies first, there is no damage. Fills Flow. 70 s cooldown |

Airborne units can't move, attack, cast or Flash; whatever they were doing is interrupted.
E's 475 dash distance is the commonly cited figure; LoL's data doesn't state it.

The model is `art/exiledblade.blend` (exported to `public/models/exiledblade.glb`): a wandering
swordsman in a wide straw hat, a layered blue coat, one lacquered shoulder guard and a long
scarf (the team color). The katana is carried drawn, with its empty scabbard at the left hip.
The script builds the body, the cloth motion and every clip.

## Champion: Arcane Ascendant

A long-range artillery mage whose kit mirrors **Xerath's** (rank-1 numbers from LoL's live game data and wiki, patch 26.24; see
`reports/Xerath stats and ability scaling.md`). Champions have no ability power of their own: his comes from Guardian's Orb (50 AP), the item he
suggests. 575 HP (+106), 400 mana (+22), 525 attack range, 340 move speed.

| Key | Ability | What it does |
|---|---|---|
| Passive | Mana Torrent | Every 16 s his next attack restores 30–195 mana by level, double against champions. Kills take 3.5 s off. It waits instead of firing at full mana |
| Q | Arc Lance | Hold to charge (up to 3 s): the beam grows from 700 to 1450 over 1.5 s while he slows himself by up to 40% and can't attack or cast. Release: rooted 0.53 s, then a 145-wide beam hits everything in the line for 70 (+90% AP). Held too long it fizzles and refunds half its 80 mana. 9 s cooldown, from the release |
| W | Eye of Ruin | Within 1000: after 0.25 s, a 275-radius blast lands 0.5 s later for 50 (+65% AP) and slows 25% for 2.5 s. The 125-radius center deals ×1.667 and slows 60% (decaying to 25%). 14 s cooldown |
| E | Static Orb | 1125 range, 1400 speed, 120 wide: 70 (+45% AP) to the first enemy hit, stunned 0.75 s plus 0.17 s per 100 units flown (up to 2.25 s). 13 s cooldown |
| R | Rite of Ascension | Channel up to 10 s with 4 shots (5/6 at ranks 2/3), each anywhere within 5000: he turns to the target and a bolt flies from him in a high arc, landing 0.63 s later for 170 (+45% AP). It hits whoever's center is within 200 of where it lands. Each shot that hits a champion adds 20 (+5% AP) to the later ones. Rooted for the first 1.25 s; moving after that ends it. Ending it without firing refunds half of its 130 s cooldown |

Q starts charging on key down in every cast mode and fires on key up (in Normal mode, on a click or a
second press). During R each press of R (or a left click) fires a shot at the cursor. Stuns stop
everything, like knock-ups, and break a charge (half the mana back) or a channel. W's radii are the
wiki's 275/125, measured to the target's center. The exact
stun-by-distance curve isn't published; 0.17 s per 100 units is from the game data's tooltip value.

The model is `art/ascendant.blend` (exported to `public/models/ascendant.glb`): a legless body of blue
energy held together by dark stone plates edged in gold, with a five-bladed crown and a halo behind
it, horned pauldrons, rune-lit bracers with two shards circling each, and a twisting tail of light.
The four cloth panels of the skirt take the team color.

## Champion: Veiled Fist

A melee fighter whose kit mirrors **Lee Sin's** (rank-1 numbers from LoL's live game data and wiki, patch 26.24; see
`reports/Lee Sin stats and ability scaling.md`). Lee Sin's 66 base AD; 645 HP (+108), 200 energy
(50 per 5 s), 125 range, 345 move speed. Each ability has a second part: press it again within a few seconds.

| Key | Ability | What it does |
|---|---|---|
| Passive | Momentum | After any ability (or second part), his next 2 attacks within 3 s get +40% attack speed and restore 20 then 10 energy (30/15 from level 7, 40/20 from 13) |
| Q | Echo Strike | 1200 range, 1800 speed, 120 wide: 60 (+90% bonus AD) to the first enemy hit (minions block it), marking it for 3 s. **Again:** dash to the mark (within 1250, at 1350 + move speed) for the same damage, up to double against a target missing all its health. 50 + 25 energy; the 10 s cooldown starts with the throw |
| W | Guardian Leap | Dash up to 700 to an allied minion, [ward](#wards) or champion under the cursor, or with none there, stay put: a 60 shield for 2 s. **Again** within 3 s: 10% omnivamp (heals for a share of all damage dealt) for 4 s. 50 + 25 energy, 8 s cooldown |
| E | Thunder Stomp | After 0.25 s, 35 (+90% AD) to every enemy within 450, marking them for 4 s. **Again** within 3 s (if it hit): marked enemies within 575 are slowed 35%, fading to nothing over 4 s. 50 + 25 energy, 8 s cooldown |
| R | Serpent Kick | An enemy champion within 375 is rooted for the 0.25 s wind-up, then takes 150 (+200% bonus AD) and flies 800 away over 0.8 s, airborne for 1 s. Enemies it crashes into (within 160) take the same damage and are knocked up for 1 s. 110 s cooldown; no cooldown if the target got away during the wind-up |

**Cooldowns, as in LoL.** Each cooldown starts with the first cast and runs on underneath. While the second part
is open, its key shows that part's own icon in a gold frame, with a bar for the time left to use it (3 s) and no
cooldown; used or lapsed, the first icon returns with whatever is left of the cooldown. The second icon is dimmed
while it can't be used: the mark is out of reach, or nothing marked by Thunder Stomp is near (pressing it then
does nothing, so it isn't wasted). Echo Strike's dash is lost if its target dies. Thunder Stomp's second part
opens 0.1 s after it hits.

In every cast mode a second part goes off at once (there's nothing to aim). The collision bonus of
12% of the kicked target's bonus health is left out.
Q2's missing-health curve and Cripple's fade aren't published; both are linear here.

The model is `art/veiledfist.blend` (exported to `public/models/veiledfist.glb`), built by
`tools/blender/veiledfist.py`: a scarred, bare-chested monk with a topknot and shaved sides, a string of
wooden prayer beads, bandaged forearms with gold knuckle bars, a gold-trimmed sash with a medallion and
rope tassels, baggy trousers and soft wrapped boots. His Dash plays during the leaps, and his blindfold
takes the team color.

## Champion: Crescent Maw

A crocodile warlord whose kit mirrors **Renekton's** (rank-1 numbers from LoL's live game data and wiki, patch 26.24; see
`reports/Renekton stats and ability scaling.md`). Renekton's 69 base AD (+4.15); 660 HP (+111), 125 range, 345 move
speed, and a bigger body than most (80 radius, not 65). His resource is **Fury** (0–100): it starts empty, his abilities
cost nothing, and with 50 or more the next Q, W or second E spends 50 on a stronger version. The mark on the bar is at 50.

| Key | Ability | What it does |
|---|---|---|
| Passive | Rising Wrath | Each attack gives 5 Fury (not on structures). All Fury gains are 50% higher below half health. After 12 s without fighting it drains 4 a second |
| Q | Crescent Reap | At once, 60 (+100% bonus AD) to everyone within 400, healing 2 (+2%) per enemy or 12 (+17% bonus AD) per champion, up to 50. 2.5 Fury per enemy, 10 per champion, up to 30. **With Fury:** 90 (+140%), triple healing, cap 200. 7 s cooldown |
| W | Savage Rend | His next attack within 7 s reaches 50 further and strikes twice for 5 (+75% AD) each, stunning 0.75 s. **With Fury:** three strikes, breaks shields first, stuns 1.5 s. He stands still for 0.525 s while striking. 16 s cooldown, from the strike |
| E | Tearing Rush | Dash 450, cutting everyone on the way for 40 (+90% bonus AD). Hitting someone allows a **second dash** within 4 s. **With Fury** that one deals 70 (+135%) and takes 25% of their armor for 4 s. 16 s cooldown |
| R | Sunken Tyrant | For 15 s: +300 health, +25 attack range, Q reaches 480, 20 Fury at once and 5 a second, and 30 (+5% bonus AD, +5% AP) magic damage every 0.5 s to enemies within 375. 120 s cooldown |

Q and W can be used during a Tearing Rush. The dash speed is the game data's 750 (the wiki says 760), plus his move speed.

The model is `art/crescentmaw.blend` (exported to `public/models/crescentmaw.glb`), built by
`tools/blender/crescentmaw.py`: a scaled crocodile in a bronze crested helm, collar and pauldrons set with green
stones, with a double-ended crescent blade and a tail that sways on its own. His sash and front cloth take the team color.

## Champion: Ember Warden

A hooded fighter with a burning brazier on a staff, whose kit mirrors **Jax's** (rank-1 numbers from LoL's live game data
and wiki, patch 26.24; see `reports/Jax stats and ability scaling.md`). Jax's 68 base AD (+4.25); 650 HP (+103),
339 mana (+52), 125 range, 350 move speed.

| Key | Ability | What it does |
|---|---|---|
| Passive | Rising Tempo | Each attack: +5% attack speed (12.5% from level 16) for 2.5 s, up to 8 stacks, which then fall off one every 0.25 s |
| Q | Brazier Leap | Leap to any minion, [ward](#wards) or champion within 700, friend or enemy. An enemy takes 65 (+100% bonus AD), and he goes on attacking a champion. W, E and R work in mid-air. 50 mana, 8 s cooldown |
| W | Kindled Strike | His next attack or Brazier Leap within 10 s deals 50 (+60% AP) more magic damage (half to structures). The attack comes at once, reaches 50 further and can't be cancelled. 30 mana, 7 s cooldown, from the hit |
| E | Ashen Guard | For 2 s he dodges every basic attack (not turrets') and takes 25% less from champions' area abilities. Then, or **pressed again** after 1 s, everyone within 375 takes 40 (+70% AP, +4% of their max health) and is stunned 1 s; each attack dodged adds 20%, up to double. 50 mana, 17 s cooldown, from the strike |
| R | Everburning | Passive: every third attack in a row deals 75 (+60% AP) more magic damage. Active: after 0.25 s, 100 (+100% AP) within 375. If it hits a champion he gains 45 (+40% bonus AD) armor and 60% of that as magic resist for 8 s, and meanwhile every second attack hits harder. 100 mana, 110 s cooldown |

E also dodges Arcane Bolt, which acts like an attack, as Counter Strike dodges Ezreal's Q. The leap's speed isn't
published; 1400 is an estimate. Jax's fishing joke in the river is left out.

The model is `art/emberwarden.blend` (exported to `public/models/emberwarden.glb`), built by
`tools/blender/emberwarden.py`: a wanderer in a deep hood with seven glowing eyes, a torn scarf and robe, one heavy
pauldron, wrapped arms and boots, and a caged fire on a long staff, which burns upward however he swings it. His tattered
cape takes the team color.

**In both models**, extra clips cover what the others don't have: `Spin` (Crescent Reap, and the strike that ends
Ashen Guard), `Rend` (Savage Rend's flurry) and `Guard` (the staff wheeling through Ashen Guard). Their
effects are in `src/client/three/brawl.ts`. Prediction covers the dashes, leaps, stances and swings; damage, healing,
Fury, dodges and stuns come from the server.

## Champion: Shadeblade

A melee assassin whose kit mirrors **Zed's** (rank-1 numbers from the LoL wiki, which grow with rank and level;
Zed's 63 base AD). It uses **energy** (200, +10/s) instead of mana.

| Key | Ability | What it does |
|---|---|---|
| Passive | Prey on the Weak | Attacks on a target under 50% health add 5% of its max health; once per 10 s per target |
| Q | Night Star | 925-range shuriken that pierces: 80 to the first enemy, 48 to the rest |
| W | Echo Shadow | A shadow dashes up to 650 away and copies Q and E for 5.25 s. Recast: swap places with it (once). Hitting an enemy with both his and a shadow's copy of one ability refunds 30 energy |
| E | Umbral Slash | Instant slash, 315 around him and 290 around each shadow; 70 to each enemy once. Shadow hits slow 20% (30% if hit twice) for 1.5 s; each champion hit by his own slash takes 3 s off W |
| R | Final Mark | Target an enemy within 625: untargetable, 0.6 s later dash just behind them. The mark detonates after 3 s for 100% of his AD plus 25% of the damage he dealt meanwhile. A shadow stays at the start; recast swaps back to it |

He isn't in champion select any more. Prediction covers his shadow placement, swaps and the
R dash; slows, the mark, refunds and damage come from the server.

## Practice bot

`src/sim/bot.ts` plays any champion, deciding about 8 times a second through the same
commands a player sends:

- **Laning.** It last-hits minions it can kill in one attack, otherwise pushes the lowest
  minion in reach, and otherwise waits behind its wave. It trades when you come close and
  aren't under your turret. It leaves enemy turret range when the turret targets it or has
  none of its minions to shoot instead, and it doesn't dive you under your turret.
- **Auto-attacks.** Ranged, it orb-walks: attacks when its timer is up, repositions to
  about 90% of its range during the backswing, and never cancels its own windup. Melee, it
  chases and swings.
- **Abilities, by kind.** Skillshots are aimed with lead on your movement plus some random
  error. A global ult is saved to finish you. It blinks away when low and you're close, or
  in to finish. Shadow champions set up the shadow before Q/E so the copies join in, slash
  when you're in reach, death-mark when you're low or the combo is ready, and swap to
  escape or chase. As Exiled Blade it thrusts (and throws the whirlwind at range), dashes in
  through you when Q is ready or you're hurt, raises the wind wall against a skillshot
  about to hit it, and ults you while you're airborne. As Arcane Ascendant it charges Q
  just long enough to reach you, leads W's delayed blast and the stun orb, and calls down
  its ult from 700–3000 away when you're below 60% health, standing still to fire every shot.
  As Veiled Fist it throws Echo Strike and dashes in on the mark (when you're out of reach,
  hurt, or the mark is about to fade), stomps when you're close and cripples you as you run,
  shields itself in trades, and kicks you when the kick would kill or you're below 45%.
  As Crescent Maw it builds Fury on the wave, cuts in when a fight is on, readies Savage Rend as it
  gets in reach, and dashes back through you to stay close or strip your armor. As Ember Warden it
  raises its guard before leaping in, and lets the strike go before you slip out of it.
- **Sight.** It knows no more than its side sees. When you get out of sight it goes back to its wave,
  and when you step into brush within its reach it puts a ward in there.
- **Dodging.** It sidesteps your skillshots (from your cast or the missile) after
  a 0.25 s reaction, but only tries 60% of the time, and blinks if walking is too slow.

Tune it with `BotOptions` (reaction, dodge chance, aim error, lead). It plays whichever
champion you choose for it in champion select.

## Tuning the feel

- **Attack windup.** Each auto-attack spends `windupPct` of its period winding up (LoL's
  formula with the default windup modifier of 1). Moving during the windup cancels the
  attack and refunds it, except in the last game tick (LoL's grace period), when the
  attack is committed. Moving after it (the backswing) keeps the hit, which is how
  orb-walking works. The HUD bar shows which phase you're in.
- **Range and hitboxes.** Champions have LoL's 65-unit gameplay radius (Crescent Maw 80), and attack range
  is edge to edge, so 550 range reaches 680 between centers. Spells follow LoL's rules
  instead: circles (Crescent Reap, Eye of Ruin…) hit whoever's *center* is inside, targeted
  spells reach to the target's center, and a missile's width counts to the body's edge while
  its range only counts to the center. Only Gale Thrust and Arc Lance are square-ended lanes
  that hit any body they touch. `ranges.test.ts` checks every spell just inside and outside.
- **Melee attacks step in.** LoL's 125 and 175 melee ranges are edge to edge, so at full
  range the two stand about 255–305 apart, further than any weapon here is long. The model
  steps across what is missing as it swings, so the weapon is in the target as the hit lands,
  then steps back (`three/lunge.ts`). It is drawing only: position, range and hitbox don't
  move. A model's `reach` in `gltfChampion.ts` must match its Attack clip at the release.
- **Effects end where the hit does.** The camera looks down at a slant, so anything drawn at
  height h appears about 2/3 h further up the screen than the floor it hits. Blades, beams
  and thrusts that hit an area are therefore drawn low (`LOW`), with their outer edge on the
  hit circle, and `hitRing` marks the exact reach.
- **Skillshots in 3D.** Missiles fly at knee height (`MISSILE_HEIGHT`) and cast a shadow
  on the floor that is as wide as they hit, so you can dodge the shadow. Hitboxes are
  plain circles on the ground, the same from every side, as in LoL.
- **Abilities.** Champions have Q/W/E/R slots holding data-driven abilities: `skillshot`
  (stops at the first enemy or pierces, with on-hit effects such as cooldown refunds and
  marks), `blink` (with an optional homing bolt), `shadow` (a placeable copy that mimics
  chosen abilities and can be swapped with), `area` (instant circle around the caster and
  its shadows) and `deathMark` (unit-targeted dash and delayed detonation). Casts root
  the caster for their cast time; abilities with no cast time are instant. Statuses cover
  marks, attack-speed stacks, slows and untargetability. As in LoL, only your own aim
  indicators are drawn; enemy casts show no indicator, so you dodge the missile itself.
- **Camera.** A perspective camera like LoL's: it looks down at 56° through a 40° lens
  (`PITCH`, `FOV` in `src/client/camera.ts`). The sim's lane runs straight along x; the
  camera is turned 45° (`VIEW_ROTATION`) so it reads diagonally like LoL's mid lane. Clicks
  are rays from the camera onto the floor. The mouse wheel zooms.
- **Clicking on units.** Picked like in LoL (`src/client/picking.ts`): first the body you point
  at, head included; if the cursor is on nobody's body, the invisible zone around each unit
  counts, and the nearest body wins. The zones are LoL's selection radius and height for each
  unit's original (`CLICK_ZONES`), so a minion can be clicked within 115 units of its center
  though its body only reaches about 45. A new champion should get an entry there. Clicks are
  tested where a unit is drawn, which online trails its newest known position by about 70 ms.
- **Mouse cursors.** Our own drawings with LoL's meanings (`src/client/cursors.ts`): an arrowhead,
  with a blue gem over an ally and a red one while "target champions only" is held; a red sword
  over an enemy, silver with a small sight when only champions count; a round sight while
  aiming, ringed in red over an enemy.
- **Size and framing.** Ranges are LoL's own numbers, so they only look right if the camera
  and the models are LoL-sized too. The camera sits 2250 units from what it looks at (1000
  fully zoomed in), LoL's own limits, so about 1640 world units fit the screen height
  (`VIEW_HEIGHT_UNITS` in `src/client/camera.ts`). Each champion's height is set by measuring
  LoL's model of the original against ours from the game's camera angle: 190 for Wayfinder, 230
  to 265 for most others, 285 for Crescent Maw (`CHAMPION_HEIGHT` in `src/client/theme.ts`).
  A new champion should get an entry there. Minions are short and stocky, about 80 tall, and
  turrets about 450. Health bars and names stay the same pixel size at any window size or zoom.

All numbers are in [`src/sim/defs.ts`](src/sim/defs.ts).

## Layout

```
src/sim/      pure game rules (no DOM/Pixi), shared by server and client
  world.ts    units, orders, attacks, abilities, projectiles, fixed-step update
  defs.ts     champions, minions, turret and abilities; map layout, wave timing, tick rate
  lane.ts     turrets, minion waves and LoL's minion/turret targeting rules
  sight.ts    who sees what: fog of war and brush; knowledge.ts is the match as one side sees it
  bot.ts      practice bot: plays any champion through normal commands (see below)
src/net/      wire protocol (messages, snapshots, validation) and the Authority (server game logic)
src/client/   rendering, camera, input, HUD
  renderer.ts the 3D scene (three.js) plus a Pixi overlay for health bars and combat text
  camera.ts   LoL-style perspective camera: follow, free pan, per-side offset, zoom
  picking.ts  which unit the cursor is on
  controls.ts mouse and keyboard; touchControls.ts is the same by touch, with touchAim.ts for its
              aiming rules, touchHud.ts for what is on the screen and touchMode.ts to tell which it is
  cursors.ts  the match's mouse cursors, drawn as SVG
  overlay.ts  health bars and labels pinned above 3D models
  three/      map, unit models, missiles, and the floor painter for rings and aim indicators
  hud.ts      the HUD (Pixi, drawn on a transparent canvas over the 3D one); slotState.ts is what an
              ability's button shows, for it and the touch HUD; notices.ts the text over the match
  abilityIcons.ts  every ability's icon as an SVG scene, with a second one for second parts
  scoreboard.ts    the Tab scoreboard
  touchLayout.ts   where the touch buttons go; touchEditor.ts is the screen for arranging them
  graphics.ts      high and low graphics, and when to turn them down
  loadMatch.ts     what has to be loaded before a match can start
  phone.ts         what is special about phones; fullscreen.ts is full screen and holding it sideways
  session.ts  where state comes from: OfflineSession (local World) or OnlineSession (server)
  prediction.ts  client-side prediction and reconciliation for your own champion
server/       Colyseus server and the DuelRoom
```

## Next steps

1. Levels and items, so attack speed and damage can reach mid-game values.
2. A rematch button on the end screen.
3. Items beyond the starting one, including armor, magic resist and penetration.
