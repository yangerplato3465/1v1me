# Xerath E (Shocking Orb) and R (Rite of the Arcane): exact values and mechanics (live as of patch 26.24, Dec 2026)

## E Shocking Orb: per-rank values and mechanics

### Takeaway
70/100/130/160/190 (+45% AP) magic damage to the first enemy hit. It stuns for 0.75 s to 2.25 s depending on how far the orb travelled. Cost is 60–80 mana, cooldown 13–11 s, range 1125, speed 1400, width 120 (radius 60), cast time 0.25 s. No changes since 25.07.

### Cited Findings
- Mana cost: 60 / 65 / 70 / 75 / 80. Cooldown: 13 / 12.5 / 12 / 11.5 / 11 s. Cast time: 0.25 s. Range: 1125. Width: 120. Speed: 1400. — [LoL Wiki: Xerath](https://wiki.leagueoflegends.com/en-us/Xerath)
- Damage: 70 / 100 / 130 / 160 / 190 (+45% AP) magic damage to the **first enemy hit**, which is also stunned. — [LoL Wiki](https://wiki.leagueoflegends.com/en-us/Xerath)
- Stun: 0.75 s minimum to 2.25 s maximum, scaling with how far the orb travelled. — [LoL Wiki](https://wiki.leagueoflegends.com/en-us/Xerath)
- Game data (index 0 is an unused rank-0 slot, so ranks 1–5 are indices 1–5):
  - BaseDamage 70/100/130/160/190; Range 1125; MinStunDuration 0.75; MaxStunDuration 2.25.
  - A stun-scaling value of 0.17 is named "StunScaling_RoughAverageWillBeThisNumber_Every100RangeForTheAdditionalStun". That means roughly +0.17 s of stun per 100 units travelled.
  - Child missile XerathMageSpearMissile: speed 1400, missile width 60 (radius). Cast time 0.25.
  - Cooldown array 13.5/**13/12.5/12/11.5/11**; mana 60/65/70/75/80 (in rank slots).
  - — [CommunityDragon xerath.bin.json](https://raw.communitydragon.org/latest/game/data/characters/xerath/xerath.bin.json)
- The orb fires from wherever Xerath is at the end of the cast time. Spell shields and projectile-blocking effects (for example Yasuo's Wind Wall) block it. — [LoL Wiki](https://wiki.leagueoflegends.com/en-us/Xerath)
- V14.9: E's selection radius raised to 120 from 88.9, and an old ammo-system bug was fixed. — [LoL Wiki patch history](https://wiki.leagueoflegends.com/en-us/Xerath/Patch_history)
- Arena mode only: stun 1.25–2.5 s and cooldown 11–9 s. Not relevant to Summoner's Rift values. — [LoL Wiki](https://wiki.leagueoflegends.com/en-us/Xerath)

### Inferences
- The wiki's "width 120" is the full width, which matches CommunityDragon's missile width of 60 as a radius. Use a hit radius of 60, plus the target's hitbox.
- Implementation suggestion for the stun: `stun = clamp(0.75 + (distanceTravelled/1125)*1.5, 0.75, 2.25)`, a linear interpolation giving about 0.133 s per 100 units.
  - The data name says the rough average is 0.17 s per 100 units. The real curve may reach the 2.25 s cap a little before maximum range.
  - Either form is a faithful approximation. I found no exact official formula.
- The orb hits the first enemy unit in its path, minions included ("first enemy hit"), not only champions. In a 1v1 game this means the first enemy unit or champion.

### Gaps
- No source gives the exact distance-to-stun curve, for example whether it is linear and from what minimum distance it starts. The wiki says outright that it doesn't specify this.
- One source is unclear on whether neutral monsters stop the orb. The general wiki line, "first enemy hit", implies any enemy unit.

## R Rite of the Arcane: per-rank values and mechanics

### Takeaway
- Cooldown 130/115/100 s, mana cost 100, cast range 5000, up to 10 s channel.
- 4/5/6 recasts, each dealing 170/220/270 (+45% AP) magic damage in a 200-radius circle. Each missile lands 0.627 s after its recast, and recasts are at least ~0.6 s apart.
- Arcane Perfection: each recast that hits a champion adds +20/25/30 (+5% AP) damage to later missiles.
- If the channel ends with no shots fired, half the cooldown is refunded.

### Cited Findings
- Mana cost: 100. Cooldown: 130 / 115 / 100 s. No cast time. Target range: 5000. Impact radius: 200. Channel: up to 10 s. — [LoL Wiki](https://wiki.leagueoflegends.com/en-us/Xerath)
- Recasts: 4 / 5 / 6. The first recast is available 0.5 s after the channel starts. Missile delay (cast to impact) is 0.627 s. Static cooldown between recasts is 0.627 s. — [LoL Wiki](https://wiki.leagueoflegends.com/en-us/Xerath)
- Damage per missile: 170 / 220 / 270 (+45% AP) magic. Total if all missiles land: 680 / 1100 / 1620 (+180 / 225 / 270% AP), not counting stacks. — [LoL Wiki](https://wiki.leagueoflegends.com/en-us/Xerath)
- Game data for XerathLocusOfPower2, ranks 1–3:
  - BaseDamage 170/220/270; NumberOfShots 4/5/6; RampBaseDamage 20/25/30; AoESize 200; Duration 10.
  - CDPerShot 0.6; FailCastRefund 0.5; cooldown 130/115/100; mana 100; cast range 5000.
  - XerathLocusPulse missile uses fixed-time movement with a travel time of 0.6 s.
  - — [CommunityDragon](https://raw.communitydragon.org/latest/game/data/characters/xerath/xerath.bin.json)
  - The wiki's 0.627 s and CommunityDragon's 0.6 s differ slightly, probably because of frame or tick rounding. Either is fine to use.
- **Arcane Perfection:**
  - A recast whose missile hits at least one enemy champion grants a stack. Each stack adds 20/25/30 (+5% AP) damage.
  - Stacks only boost later recasts.
  - Effective maximum is 3/4/5 stacks, since the first missile can never be boosted.
  - — [LoL Wiki](https://wiki.leagueoflegends.com/en-us/Xerath)
  - Added in V13.14 with "up to 4/5/6 stacks". V13.15 fixed the buff so it applies to the last recast. — [LoL Wiki patch history](https://wiki.leagueoflegends.com/en-us/Xerath/Patch_history)
- **Targeting:** recasts are auto-targeted or placed at a location. A target out of range is clamped to 5000. Each missile grants brief sight of its impact area. Xerath turns to face each recast target. — [LoL Wiki](https://wiki.leagueoflegends.com/en-us/Xerath)
- **Channel restrictions:**
  - Xerath cannot move for the first 1.25 s. After that, a move order interrupts (ends) the channel. Teleport and Recall behave the same way.
  - Items and most summoner spells stay usable.
  - Death or channel-interrupting crowd control ends the channel.
  - The channel ends after 10 s or once all shots are used.
  - — [LoL Wiki](https://wiki.leagueoflegends.com/en-us/Xerath)
- **Cancel and refund:** if the channel ends with **no** recasts, half the cooldown is refunded (FailCastRefund 0.5). I found no refund for partially used shots. — [LoL Wiki](https://wiki.leagueoflegends.com/en-us/Xerath); [CommunityDragon](https://raw.communitydragon.org/latest/game/data/characters/xerath/xerath.bin.json)
- **Reveal:**
  - After the first missile, Xerath is revealed while enemy champions are within range.
  - If no champions are nearby, a missile landing near an enemy (175/200/225 units) reveals him briefly.
  - The range indicator expands over 1 s, and his field of view widens while channelling.
  - — [LoL Wiki](https://wiki.leagueoflegends.com/en-us/Xerath)
- Missiles do not slow on hit. No source lists a slow; the ability is damage and vision only. — [LoL Wiki](https://wiki.leagueoflegends.com/en-us/Xerath)

### Inferences
- Xerath cannot auto-attack during the channel. Moving or attacking after 1.25 s ends the channel, and before that movement is disabled.
- Implementation plan:
  - Press R: Xerath roots in place and the channel starts, lasting up to 10 s.
  - From 0.5 s on, each R press or click fires one shot. Shots are capped at 5000 range and spaced at least 0.6 s apart.
  - A 200-radius warning circle appears and deals damage 0.6 s later.
  - When a shot hits a champion, add 1 stack for later shots.
  - The channel ends when shots run out, time is up, Xerath is stunned or dies, or the player moves after 1.25 s.
  - If 0 shots were fired, refund 50% of the cooldown.

### Gaps
- I found no source on whether the ground indicator for incoming missiles is visible to enemies, or how long it shows. In-game, enemies see the circle for the full 0.6 s delay. This comes from general game knowledge and is not sourced.
- The two sources disagree on the exact time between recasts (0.6 vs 0.627 s), as noted above.

## Recent patch changes to E and R (2024–2026)

### Takeaway
The only change to E or R from 2024 through 26.24 was patch 25.07, which reduced damage on both and raised R's AP ratio. Patches 25.08 and 26.17 changed only Xerath's passive, Q and base health.

### Cited Findings
- **25.07** (Apr 1, 2025):
  - E base damage reduced to 70/100/130/160/190 from 80/110/140/170/200. Its AP ratio stays at 45%.
  - R damage per missile reduced to 170/220/270 from 180/230/280, and its AP ratio raised to 45% from 40%.
  - — [LoL Wiki patch history](https://wiki.leagueoflegends.com/en-us/Xerath/Patch_history); [riftpatchnotes](https://www.riftpatchnotes.com/lol/champion/xerath); [Tacter 25.07 notes](https://www.tacter.com/lol/guides/lol-patch-2507-notes-12686471)
- **25.08:** passive and Q buffs; no changes to E or R. **26.17** (Aug 2026): base health 596 to 575, Q damage 75–235 to 70–230; no changes to E or R. No Xerath changes up to 26.24. — [riftpatchnotes](https://www.riftpatchnotes.com/lol/champion/xerath)
- **Earlier context:** V13.14 changed R's shot count from 3/4/5 to 4/5/6, set damage to 180/230/280 and AP to 40% (from 45%), and added Arcane Perfection. — [LoL Wiki patch history](https://wiki.leagueoflegends.com/en-us/Xerath/Patch_history)

### Inferences
- The values in the sections above are the live values for patch 26.24.

### Gaps
- I did not read Riot's official 25.07 page directly; only a partial snippet came up. The 25.07 numbers are confirmed through the wiki, riftpatchnotes and Tacter, and the current values match CommunityDragon's live data.
