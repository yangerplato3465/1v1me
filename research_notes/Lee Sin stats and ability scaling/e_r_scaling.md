# Lee Sin E (Tempest / Cripple) and R (Dragon's Rage): live values, patch 26.24 (Dec 2026)

Sources used:
- **CommunityDragon raw game data**, `latest` = client build **16.24.8469498** (internal 16.24 = public patch 26.24). Files: [leesin.bin.json](https://raw.communitydragon.org/latest/game/data/characters/leesin/leesin.bin.json), [content-metadata.json](https://raw.communitydragon.org/latest/content-metadata.json), [lol.stringtable.json](https://raw.communitydragon.org/latest/game/en_us/data/menu/en_us/lol.stringtable.json). This is the most authoritative source because it is the game's own data. Array convention: index 0 is a placeholder for rank 0, so ranks 1–5 (E) and 1–3 (R) are indices 1..n.
- **League of Legends Wiki** [Lee Sin page](https://wiki.leagueoflegends.com/en-us/Lee_Sin). Its "last changed" marker and newest patch-history entry are **V26.21**.
- **Riot patch notes** [26.10](https://leagueoflegends.com/en-us/news/game-updates/league-of-legends-patch-26-10-notes) and [26.21](https://leagueoflegends.com/en-us/news/game-updates/league-of-legends-patch-26-21-notes).

## E1 Tempest: damage, ratio, radius, cast time, cost, cooldown, reveal, recast window

### Takeaway
Tempest deals 35/60/85/110/135 (+90% **total** AD) magic damage in a 450 self-centered radius. It has a 0.25 s cast, costs 50 energy and has a flat 8 s cooldown. It marks and reveals hit enemies for 4 s, and Cripple can be recast for 3 s after a hit. The game data and the wiki agree on every value.

### Cited Findings
- **Base magic damage** `E1Damage` = [10, **35, 60, 85, 110, 135**, 160], so ranks 1–5 are 35/60/85/110/135 — [CDragon leesin.bin.json](https://raw.communitydragon.org/latest/game/data/characters/leesin/leesin.bin.json); matches [Wiki](https://wiki.leagueoflegends.com/en-us/Lee_Sin) "35 / 60 / 85 / 110 / 135 (+ 90% AD)".
- **AD ratio 0.9 of total AD.** The `InitialDamage` calc is `E1Damage + StatByCoefficient(mStat 2 = AD, coefficient 0.9)`, with **no** `mStatFormula`. Q and R use `mStatFormula: 2` (bonus), so E's ratio reads as total AD — [CDragon](https://raw.communitydragon.org/latest/game/data/characters/leesin/leesin.bin.json). The wiki's ability box also says "(+ 90% AD)", not bonus AD — [Wiki](https://wiki.leagueoflegends.com/en-us/Lee_Sin). Wiki patch history for V13.3: "AD ratio increased to 100% total AD from 100% bonus AD" — [Wiki](https://wiki.leagueoflegends.com/en-us/Lee_Sin).
- **Damage type:** magic. The tooltip text reads "deals @InitialDamage@ magic damage and reveals them for @SlowDuration@ seconds" — [CDragon stringtable](https://raw.communitydragon.org/latest/game/en_us/data/menu/en_us/lol.stringtable.json).
- **Radius / cast range** 450 (self-AoE, `mTargetingTypeData: SelfAoe`) — [CDragon](https://raw.communitydragon.org/latest/game/data/characters/leesin/leesin.bin.json); Wiki "Effect radius 450".
- **Cast time** `spellCastTime` 0.25 s (`spellTotalTime` 1.0, `castFrame` 7.5) — [CDragon](https://raw.communitydragon.org/latest/game/data/characters/leesin/leesin.bin.json); Wiki 0.25 s. Tempest fires from wherever Lee is at the end of the cast time — [Wiki](https://wiki.leagueoflegends.com/en-us/Lee_Sin).
- **Cost** 50 energy at all ranks — [CDragon](https://raw.communitydragon.org/latest/game/data/characters/leesin/leesin.bin.json); Wiki 50.
- **Cooldown** a flat 8 s at all ranks (the 8 → 8 array) — [CDragon](https://raw.communitydragon.org/latest/game/data/characters/leesin/leesin.bin.json); Wiki 8. It dropped to 8 from 9 in V25.12 — [Wiki](https://wiki.leagueoflegends.com/en-us/Lee_Sin).
- **Mark/reveal duration** 4 s. The tooltip uses `SlowDuration` = 4 for the reveal. The tooltip's "reveals them" means the hit enemies are revealed, not stealthed units — [CDragon](https://raw.communitydragon.org/latest/game/data/characters/leesin/leesin.bin.json); Wiki "4 seconds". Invisible enemies are not revealed. V26.21 fix: "No longer reveals invisible enemies if they stealth after being hit" — [Riot 26.21](https://leagueoflegends.com/en-us/news/game-updates/league-of-legends-patch-26-21-notes). The reveal is not removed when Cripple is cast — [Wiki](https://wiki.leagueoflegends.com/en-us/Lee_Sin).
- **Recast window** `ReactivateTime` = 3 s, and only if Tempest hit an enemy — [CDragon](https://raw.communitydragon.org/latest/game/data/characters/leesin/leesin.bin.json). Wiki: recast "within the next 3 seconds after a 0.1-second delay" — [Wiki](https://wiki.leagueoflegends.com/en-us/Lee_Sin).
- Tempest is blocked by spell shields. It will not cast if no target is in range (proximity-targeted) — [Wiki](https://wiki.leagueoflegends.com/en-us/Lee_Sin).
- Arena ("cherry") override, **not Summoner's Rift**: `E1Damage` 55/90/125/160/195 with an extra 0.75 coefficient part — [CDragon](https://raw.communitydragon.org/latest/game/data/characters/leesin/leesin.bin.json).

### Inferences
- In a game build: E1 damage = `[35,60,85,110,135][rank-1] + 0.9 * totalAD`, magic damage, in a circle of radius 450 around Lee at the end of a 0.25 s windup. Every champion hit gets a 4 s mark. If anything is hit, E becomes Cripple for 3 s (usable after 0.1 s). The 8 s cooldown probably starts when the recast is used or the window expires, which is the usual pattern for Lee's recasts (not verified).

### Gaps
- The exact rule for when the cooldown starts (after the recast or after E1) was not in the sources I read.
- Riot's 26.10 patch notes were only available as a summary, which described the old value as "100% bonus AD". That conflicts with the wiki's V13.3 entry (total AD since 13.3) and with the game data (no bonus formula flag). I treat **total AD** as correct. The full verbatim official text could not be retrieved because of a quote-length limit.

## E2 Cripple: slow, decay, duration, range, cost

### Takeaway
Cripple costs 25 energy and has no cast time. It slows every enemy marked by Tempest within about 550–575 units by 35/45/55/65/75%, decaying to 0 over 4 s.

### Cited Findings
- **Slow** `SlowAmount` = [25, **35, 45, 55, 65, 75**, 85] — [CDragon](https://raw.communitydragon.org/latest/game/data/characters/leesin/leesin.bin.json); Wiki 35/45/55/65/75%. Changed in V25.12 from 20/35/50/65/80% — [Wiki](https://wiki.leagueoflegends.com/en-us/Lee_Sin).
- **Duration / decay** `SlowDuration` = 4 s. Tooltip: "Slows nearby enemies struck by the shockwave by @SlowAmount@% decaying over @SlowDuration@ seconds" — [CDragon stringtable](https://raw.communitydragon.org/latest/game/en_us/data/menu/en_us/lol.stringtable.json); Wiki "decaying in strength over 4 seconds".
- **Cost** 25 energy — [CDragon](https://raw.communitydragon.org/latest/game/data/characters/leesin/leesin.bin.json); Wiki 25.
- **Cast time:** none per the Wiki — [Wiki](https://wiki.leagueoflegends.com/en-us/Lee_Sin). Note that the bin still lists `spellCastTime` 0.25 for `LeeSinETwo` — [CDragon](https://raw.communitydragon.org/latest/game/data/characters/leesin/leesin.bin.json). Wiki says Cripple can be cast during Safeguard's dash.
- **Range: sources disagree.** Wiki "Effect radius 550" — [Wiki](https://wiki.leagueoflegends.com/en-us/Lee_Sin). The bin's `LeeSinETwo` has castRange/castRadius **575** (self-AoE) — [CDragon](https://raw.communitydragon.org/latest/game/data/characters/leesin/leesin.bin.json). Historical: "Range reduced to 600 from 800" (V1.0.0.154) — [Wiki](https://wiki.leagueoflegends.com/en-us/Lee_Sin).
- **Only marked units are affected.** "A nearby marked enemy is required to cast this ability" — [Wiki](https://wiki.leagueoflegends.com/en-us/Lee_Sin). Since V14.9, Cripple "applies the debuff to Tempest's targets directly" and no longer uses an unblockable targeted missile — [Wiki](https://wiki.leagueoflegends.com/en-us/Lee_Sin).
- A separate bin entry `LeeSinETwoDebuff` has range 1000, radius 710 and cooldown [11,10,9,8,7,6] — [CDragon](https://raw.communitydragon.org/latest/game/data/characters/leesin/leesin.bin.json). It looks like a leftover from the old missile-based debuff that V14.9 removed. Ignore it.
- Arena override: slow 40/50/60/70/80% — [CDragon](https://raw.communitydragon.org/latest/game/data/characters/leesin/leesin.bin.json); Wiki agrees.

### Inferences
- Implementation: on recast, every enemy that is still marked and within about 550 (575 by the bin) of Lee gets a slow of `s0 = [35..75][rank-1]%`. The slow decays to 0 over 4 s; a linear decay `s(t) = s0 * (1 - t/4)` is the natural reading of "decaying over 4 seconds", but the curve shape is not documented. Cripple deals no damage.

### Gaps
- The exact decay curve (linear or stepwise) is not stated in any source.
- The 550 vs 575 range conflict is unresolved. 575 may be 550 plus a buffer or bounding radius, but that is unverified.

## R Dragon's Rage: damage, range, cast time, cooldown, knockback, collision

### Takeaway
Dragon's Rage roots the target champion for a 0.25 s windup, then kicks it. The kick deals 150/350/550 (+200% bonus AD) physical damage and knocks the target back up to 800 units over 0.8 s, airborne for 1 s. Enemies the flying target collides with (160 radius) take the same damage plus 12/15/18% of the kicked target's bonus health and are knocked up for 1 s. Cast range is 375, cooldown 110/85/60, and it costs nothing.

### Cited Findings
- **Base damage** `BaseDamage` = [-50, **150, 350, 550**, …] — [CDragon](https://raw.communitydragon.org/latest/game/data/characters/leesin/leesin.bin.json). **Bonus AD ratio 2.0** (`mStat 2`, `mStatFormula 2` = bonus) — same source. Riot 26.21: Kick Damage "175 / 400 / 625 (+200% bonus AD)" became "150 / 350 / 550 (+200% bonus AD)", and collision base damage dropped the same way — [Riot 26.21](https://leagueoflegends.com/en-us/news/game-updates/league-of-legends-patch-26-21-notes); also [Strafe](https://www.strafe.com/news/read/lol-patch-26-21-nerfs-jinx-and-lee-sin-buffs-sion-and-adds-new-true-damage-skins/). **Pre-26.21 values were 175/400/625.**
- **Collision bonus damage** `PercentHPCarryThrough` = [12, **12, 15, 18**, …], meaning 12/15/18% of the **primary target's bonus health** — [CDragon](https://raw.communitydragon.org/latest/game/data/characters/leesin/leesin.bin.json). Wiki: "Collision Physical Damage: 150 / 350 / 550 (+ 200% bonus AD) (+ 12 / 15 / 18% of primary target's bonus health)" — [Wiki](https://wiki.leagueoflegends.com/en-us/Lee_Sin). Riot's 26.21 notes describe the percentage as "Kicked Champion's Health", unchanged in that patch — [Riot 26.21](https://leagueoflegends.com/en-us/news/game-updates/league-of-legends-patch-26-21-notes). Only collided enemies take the % health part; the primary target does not.
- **Damage type:** physical — [Wiki](https://wiki.leagueoflegends.com/en-us/Lee_Sin).
- **Cast range** 375 (castRange and castRadius) — [CDragon](https://raw.communitydragon.org/latest/game/data/characters/leesin/leesin.bin.json); Wiki "Target range 375". Targets enemy champions only (`mRequiredUnitTags` champion tag) — Wiki "roots the target enemy champion".
- **Cast time** 0.25 s (`spellCastTime`). The windup cannot be cancelled (`mCantCancelWhileWindingUp`) — [CDragon](https://raw.communitydragon.org/latest/game/data/characters/leesin/leesin.bin.json). The target is rooted during the cast time — [Wiki](https://wiki.leagueoflegends.com/en-us/Lee_Sin). If the target becomes untargetable, dies or leaves sight during the cast, R cancels without going on cooldown or spending its cost — [Wiki](https://wiki.leagueoflegends.com/en-us/Lee_Sin).
- **Cooldown** [100, **110, 85, 60**] — [CDragon](https://raw.communitydragon.org/latest/game/data/characters/leesin/leesin.bin.json); Wiki 110/85/60.
- **Cost:** none (`keyCost: Spell_Cost_NoCost`, and no mana array) — [CDragon](https://raw.communitydragon.org/latest/game/data/characters/leesin/leesin.bin.json).
- **Knockback distance** `KickDistance` = 800 — [CDragon](https://raw.communitydragon.org/latest/game/data/characters/leesin/leesin.bin.json). Wiki: "up to 800 units over 0.8 seconds", i.e. about 1000 units/s, with the target "airborne for 1 second". Wiki notes a bug that shortens the 800 by up to the sum of Lee's and the target's gameplay radii, depending on their distance at the end of the cast — [Wiki](https://wiki.leagueoflegends.com/en-us/Lee_Sin). The bin's `missileSpeed` is 1500, which does not match 800 / 0.8 s = 1000 u/s. The 1500 is likely the speed of a hidden collision helper, not the displacement speed (unverified).
- **Direction** is set at the moment of impact, away from Lee; Flash before the cast ends is the only way to redirect it — [Wiki](https://wiki.leagueoflegends.com/en-us/Lee_Sin).
- **Collision:** Wiki lists a collision radius of 160. Collided enemies are knocked up for 1 s (my first wiki read gave 1 s; another read of the description said "briefly knocked up") — [Wiki](https://wiki.leagueoflegends.com/en-us/Lee_Sin). The kicked target "may still collide with other enemies for the remaining airborne duration after they reach their destination". Removing the airborne debuff also removes collision — [Wiki](https://wiki.leagueoflegends.com/en-us/Lee_Sin). The client targeter preview line is 700 long and 40 wide; that is just the indicator — [CDragon](https://raw.communitydragon.org/latest/game/data/characters/leesin/leesin.bin.json).
- **Does the kicked target stop on collision?** No source says it stops. The wiki describes collision as happening along the path and for the rest of the airborne time, which implies the target continues — [Wiki](https://wiki.leagueoflegends.com/en-us/Lee_Sin).
- **Death interaction (new in 26.10):** if the target dies from the kick or mid-flight, its body keeps flying, knocks up and deals damage — [Riot 26.10](https://leagueoflegends.com/en-us/news/game-updates/league-of-legends-patch-26-10-notes); [Wiki](https://wiki.leagueoflegends.com/en-us/Lee_Sin). Zombie-state champions and Yone in Spirit Form are not knocked back.
- V14.10 fix: R no longer repeats its damage every frame against a collided unit that is immune to crowd control. Each collided unit takes damage once — [Wiki](https://wiki.leagueoflegends.com/en-us/Lee_Sin).
- Spell tags: Ultimate, ImmobilizingCC, Damage, KnockBack, AoE — [CDragon](https://raw.communitydragon.org/latest/game/data/characters/leesin/leesin.bin.json).

### Inferences
- Implementation: target an enemy champion within 375, root it for 0.25 s, then deal `[150,350,550][rank-1] + 2.0 * bonusAD` physical damage. Displace the target 800 units directly away from Lee over 0.8 s (about 1000 u/s) and keep it airborne for 1 s. While it is airborne, each other enemy within 160 of it is hit once: the same base damage + 2.0 * Lee's bonus AD + `[0.12,0.15,0.18][rank-1] * kicked target's bonus HP` physical damage, plus a 1 s knock-up. The kicked target does not stop.
- For a 1v1 game with no other enemies, the collision part rarely matters. The core is 375 range, 0.25 s root, damage, and an 800-unit knockback over 0.8 s with 1 s airborne.

### Gaps
- No source gives a knockback speed number; 1000 u/s is derived from 800 units / 0.8 s. The bin's missileSpeed of 1500 is unexplained.
- Whether the 160 collision radius is measured from the target's center or edge-to-edge, and whether minions or monsters collide, is not explicit. The wiki says "Enemies"; the game's affects-flags were not decoded.
- The collision knock-up is given as 1 s on the wiki but described as "briefly" elsewhere on the same page. There is no game-data field for it.

## Patch changes 2024 → 26.24 (E and R only)

### Takeaway
The most recent changes are: R base damage nerfed to 150/350/550 in 26.21, a Tempest reveal bugfix in 26.21, the Tempest ratio cut to 90% AD in 26.10, the R corpse-collision feature added in 26.10, and the Tempest cooldown and Cripple slow reworked in 25.12. Nothing after 26.21 was found, and the 26.24 game data matches the post-26.21 values.

### Cited Findings
- **V26.21:** R base damage 175/400/625 → **150/350/550** (kick and collision), +200% bonus AD and 12/15/18% unchanged. Tempest no longer reveals enemies that go invisible after being hit. (W Safeguard cooldown 7 → 8 s, outside this scope.) — [Riot 26.21](https://leagueoflegends.com/en-us/news/game-updates/league-of-legends-patch-26-21-notes); [Wiki](https://wiki.leagueoflegends.com/en-us/Lee_Sin)
- **V26.10:** Tempest ratio 100% → **90% AD**, base damage unchanged. R: a target that dies to the kick or mid-flight still flies and collides. — [Riot 26.10](https://leagueoflegends.com/en-us/news/game-updates/league-of-legends-patch-26-10-notes); [Wiki](https://wiki.leagueoflegends.com/en-us/Lee_Sin)
- **V25.12:** Tempest cooldown 9 → **8 s**. Cripple slow 20/35/50/65/80% → **35/45/55/65/75%**. — [Wiki](https://wiki.leagueoflegends.com/en-us/Lee_Sin)
- **V14.10:** R no longer repeats damage every frame against collided crowd-control-immune units. — [Wiki](https://wiki.leagueoflegends.com/en-us/Lee_Sin)
- **V14.9:** Cripple applies its debuff directly to Tempest's targets instead of through an unblockable targeted missile; a bug that over-applied the debuff was fixed. — [Wiki](https://wiki.leagueoflegends.com/en-us/Lee_Sin)
- The wiki page's newest entry is V26.21. CDragon `latest` is build 16.24 (patch 26.24), and its values (R 150/350/550, E 0.9 AD, E cooldown 8, slow 35–75) match the post-26.21 state — [CDragon metadata](https://raw.communitydragon.org/latest/content-metadata.json).

### Inferences
- The values above should be current for live 26.24. Older values: R 175/400/625 (before 26.21), Tempest 100% AD (before 26.10), Tempest cooldown 9 s and slow 20–80% (before 25.12).

### Gaps
- I did not read the 26.22–26.24 patch notes directly. The "no changes after 26.21" conclusion rests on the wiki's last-changed marker and on the 26.24 game data matching.
- The wiki entries between V14.11 and V25.11 were not fully read, because the page was cut off mid-history. Some minor E/R entries from 2024–25 may be missing; the core numbers are confirmed by the 26.24 game data either way.
