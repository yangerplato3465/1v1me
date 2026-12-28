# Lee Sin Q (Sonic Wave / Resonating Strike) and W (Safeguard / Iron Will): live values as of patch 26.24 (Dec 2026)

Source notes:
- "Game data" means the CommunityDragon `latest` dump of `characters/leesin/leesin.bin.json`. On 2026-12-28 its `content-metadata.json` reported version `16.24.8469498+branch.releases-16-24` (client 16.24 = marketing patch 26.24). URLs: https://raw.communitydragon.org/latest/game/data/characters/leesin/leesin.bin.json and https://raw.communitydragon.org/latest/content-metadata.json
- Game-data arrays have 7 entries. Index 0 is "rank 0" and index 6 is an unused rank 6, so ranks 1-5 are indices 1-5.
- Wiki = League of Legends Wiki (wiki.leagueoflegends.com), current revision, read 2026-12-28.

## Q1 Sonic Wave: damage, ratio, cost, cooldown, range, missile, cast time, collision, mark

### Takeaway
Q1 is a 0.25 s cast skillshot with 1200 range and speed 1800. It stops on the first enemy hit and deals 60/90/120/150/180 (+90% bonus AD) physical damage. It costs 50 energy and has a 10/9/8/7/6 s cooldown. A hit marks and reveals the target for 3 s, which is the window for Q2.

### Cited Findings
- Damage is 60 / 90 / 120 / 150 / 180 (+90% bonus AD) physical, to the first enemy hit — [Wiki Lee Sin/LoL](https://wiki.leagueoflegends.com/en-us/Lee_Sin/LoL); game data `Q1BaseDamage` = [30,60,90,120,150,180,210] and `Q1ADRatio` = 0.9 with `mStatFormula` 2 (bonus) — [CDragon leesin.bin.json](https://raw.communitydragon.org/latest/game/data/characters/leesin/leesin.bin.json)
- These values come from patch 26.12. Before that the damage was 65/95/125/155/185 (+95% bonus AD) — [Riot Patch 26.12 notes](https://www.leagueoflegends.com/en-us/news/game-updates/league-of-legends-patch-26-12-notes/)
- Cost: 50 energy (game data `mana` = 50) — [CDragon](https://raw.communitydragon.org/latest/game/data/characters/leesin/leesin.bin.json); [Wiki](https://wiki.leagueoflegends.com/en-us/Lee_Sin)
- Cooldown: 10 / 9 / 8 / 7 / 6 s (game data `cooldownTime` = [11,10,9,8,7,6,6], so ranks 1-5 are 10-6). The wiki data template lists `cdstart: on-cast`, meaning the cooldown starts when Q1 is cast — [Wiki Template:Data Lee Sin/Sonic Wave](https://wiki.leagueoflegends.com/en-us/Template:Data_Lee_Sin/Sonic_Wave); [CDragon](https://raw.communitydragon.org/latest/game/data/characters/leesin/leesin.bin.json)
- Cast time is 0.25 s (`spellCastTime` 0.25). Q1 casts from the position Lee Sin had at the start of the cast time — [Wiki template](https://wiki.leagueoflegends.com/en-us/Template:Data_Lee_Sin/Sonic_Wave); [CDragon](https://raw.communitydragon.org/latest/game/data/characters/leesin/leesin.bin.json)
- Range is 1200 (`castRange` 1200). The game data also has `castRangeDisplayOverride` 1100, so the in-game range indicator draws at 1100 — [Wiki template](https://wiki.leagueoflegends.com/en-us/Template:Data_Lee_Sin/Sonic_Wave); [CDragon](https://raw.communitydragon.org/latest/game/data/characters/leesin/leesin.bin.json)
- The wiki lists width 120. Game data gives `mMissileWidth`/`mLineWidth` = 60, which is the half-width (radius), so the two agree. Missile speed is 1800 (`FixedSpeedMovement mSpeed` 1800, `mTracksTarget` false, `mProjectTargetToCastRange` true, so the missile always flies its full range) — [Wiki template](https://wiki.leagueoflegends.com/en-us/Template:Data_Lee_Sin/Sonic_Wave); [CDragon](https://raw.communitydragon.org/latest/game/data/characters/leesin/leesin.bin.json)
- Collision: the missile hits "the first enemy hit". The game data spell tag is `Trait_Ranged_StopsFirstHit`, and the missile behaviours are `CastOnHit` + `DestroyOnMovementComplete`. Spell shields block it and it counts as a projectile — [Wiki Lee Sin/LoL](https://wiki.leagueoflegends.com/en-us/Lee_Sin/LoL); [Wiki template](https://wiki.leagueoflegends.com/en-us/Template:Data_Lee_Sin/Sonic_Wave); [CDragon](https://raw.communitydragon.org/latest/game/data/characters/leesin/leesin.bin.json)
- Mark: lasts 3 s and reveals the target. Game data `ReactivateTime` = 3.0. The wiki lists an "effect radius" of 400, and since patch 14.13 Sonic Wave grants vision in a small radius around its target — [Wiki template](https://wiki.leagueoflegends.com/en-us/Template:Data_Lee_Sin/Sonic_Wave); [Wiki patch history](https://wiki.leagueoflegends.com/en-us/Lee_Sin/LoL); [CDragon](https://raw.communitydragon.org/latest/game/data/characters/leesin/leesin.bin.json)
- Arena (Cherry) cooldown is 8.5 / 7.5 / 6.5 / 5.5 / 4.5. This mode does not apply to Summoner's Rift — [Wiki](https://wiki.leagueoflegends.com/en-us/Lee_Sin)

### Inferences
- The `Trait_Ranged_StopsFirstHit` tag and the "first enemy hit" wording mean minions and jungle monsters block Q1 and can be marked. Q1's `mAffectsTypeFlags` (6154) is identical to the Q2 dash's. The sources do not say this outright, but it matches standard League behaviour.
- For implementation: damage = base[rank] + 0.9 × bonusAD. The projectile is a line 120 wide (radius 60), travels 1200 units at 1800 u/s, and lasts about 0.67 s.

### Gaps
- No source states explicitly whether the 400 "effect radius" is the vision radius around the marked target. It probably is, given the patch 14.13 change.

## Q2 Resonating Strike: dash, damage, missing-health scaling, cost, target rules, cooldown

### Takeaway
Q2 costs 25 energy and can be cast within 3 s of a Q1 hit. Lee Sin dashes at 1350 + 100% of his movement speed to the marked unit, within 1250 range. Damage runs from 60/90/120/150/180 (+90% bonus AD) at full health to double that, 120-360 (+180% bonus AD), based on the target's missing health. Cooldown starts when Q1 is cast, so Q2 has no cooldown of its own.

### Cited Findings
- Minimum damage is 60/90/120/150/180 (+90% bonus AD) and maximum is 120/180/240/300/360 (+180% bonus AD). Damage is "increased by 0% – 100% (based on target's missing health)" — [Wiki Template:Data Lee Sin/Resonating Strike](https://wiki.leagueoflegends.com/en-us/Template:Data_Lee_Sin/Resonating_Strike)
- Game data: `Q2BaseDamage` = [30,60,90,120,150,180,210], `Q2ADRatio` = 0.9 (bonus AD), `Q2MaxMissingHealthMod` = 1.0. The tooltip calculation `EmpoweredDamage` is `RecastDamage` × 2.0 — [CDragon](https://raw.communitydragon.org/latest/game/data/characters/leesin/leesin.bin.json)
- Cost: 25 energy (`mana` 25 on LeeSinQTwo) — [CDragon](https://raw.communitydragon.org/latest/game/data/characters/leesin/leesin.bin.json); [Wiki template](https://wiki.leagueoflegends.com/en-us/Template:Data_Lee_Sin/Resonating_Strike)
- Target range is 1250. Dash speed is 1350 + 100% movement speed (game data `DashSpeed` 1350). Q2 has no cast time. Targeting is "Proximity", and out of range "the ability will not cast" — [Wiki template](https://wiki.leagueoflegends.com/en-us/Template:Data_Lee_Sin/Resonating_Strike); [CDragon](https://raw.communitydragon.org/latest/game/data/characters/leesin/leesin.bin.json)
- Recast window: 3 s, the same as the mark duration (`ReactivateTime` 3.0) — [CDragon](https://raw.communitydragon.org/latest/game/data/characters/leesin/leesin.bin.json); [Wiki](https://wiki.leagueoflegends.com/en-us/Lee_Sin)
- The dash consumes the mark on arrival. Lee Sin tracks the target if it moves. If the target gets too far away or moves more than 2000 units, he dashes to its previous location without consuming the mark — [Wiki](https://wiki.leagueoflegends.com/en-us/Lee_Sin)
- Q2 cannot be cast without a marked target nearby or if the target is untargetable. A blink by the target can negate the damage. Lee Sin may end the dash at the target's last location and appear on top of the target after a short delay — [Wiki template](https://wiki.leagueoflegends.com/en-us/Template:Data_Lee_Sin/Resonating_Strike)
- Spell shields block Q2. Grounded disables it, knockdowns interrupt it, and Flash or death interrupts it. Safeguard, Iron Will and Cripple (E2) can be cast during the dash. Tempest and Dragon's Rage cannot — [Wiki template](https://wiki.leagueoflegends.com/en-us/Template:Data_Lee_Sin/Resonating_Strike)
- Q2 base damage history:
  - Patch 26.12: Q2 minimum changed from 65-185 (+95%) to 60-180 (+90%) — [Riot 26.12 notes](https://www.leagueoflegends.com/en-us/news/game-updates/league-of-legends-patch-26-12-notes/)
  - Patch 26.05: minimum raised from 60-180 to 65-185 — [Wiki patch history](https://wiki.leagueoflegends.com/en-us/Lee_Sin/LoL)
  - Patch 25.19: minimum changed from 55/80/105/130/155 (+115%) to 60-180 (+95%), and maximum from 110-310 (+230%) to 120-360 (+190%) — [Wiki patch history](https://wiki.leagueoflegends.com/en-us/Lee_Sin/LoL)
- Historical: patch 8.15 changed the missing-health scaling to 0-100%. The cap at that time was 100/150/200/250/300 (+200% bonus AD) — [Wiki patch history](https://wiki.leagueoflegends.com/en-us/Lee_Sin/LoL)

### Inferences
- Formula: damage = (base[rank] + 0.9 × bonusAD) × (1 + missingHealthFraction × 1.0). It caps at ×2 when the target is near 0 HP. The "0%-100% based on missing health" wording and the `Q2MaxMissingHealthMod` = 1.0 value suggest linear scaling, but no source spells out the curve.
- Cooldown: the wiki says Q1's cooldown starts on cast and Q2 has no cooldown entry. So the Q cooldown runs during the 3 s window. If Q1 misses, the full cooldown is already running.
- Q2 should accept any marked unit, including minions and monsters, because Q1 can mark them. Its `mAffectsTypeFlags` differ from Q1's (23567 vs 6154), but the dash sub-spell uses 6154.
- The `LeeSinQTwoDash` sub-spell has leftover values (`cooldownTime` [2.5…], `castRange` 800, `missileSpeed` 2200). These look like legacy internal values and do not match the tooltip or wiki, so do not use them.

### Gaps
- No source confirms that the missing-health scaling is linear. That is inferred.
- No primary source (patch note or Riot dev statement) confirms when Q's cooldown starts. Only the wiki's `cdstart: on-cast` field supports it.

## W1 Safeguard: dash targets, speed, shield, duration, cooldown, cost

### Takeaway
W1 costs 50 energy and has a flat 8 s cooldown at every rank (since patch 26.21). Lee Sin dashes up to 700 range at 1350 + 100% movement speed to an allied champion, minion, ward or summoned unit, or casts it on himself. He gets a shield of 60/105/150/195/240 (+80% AP) for 2 s. If the target is an allied champion, the ally gets the same shield. There is no cooldown refund any more.

### Cited Findings
- Shield is 60 / 105 / 150 / 195 / 240 (+80% AP) and lasts 2 s. Game data: `ShieldValue` [15,60,105,150,195,240,285], `ShieldDuration` 2.0, AP coefficient 0.8 — [Wiki template Safeguard](https://wiki.leagueoflegends.com/en-us/Template:Data_Lee_Sin/Safeguard); [CDragon](https://raw.communitydragon.org/latest/game/data/characters/leesin/leesin.bin.json)
- Cooldown is 8 s flat (game data `Cooldown` = 8.0; the legacy field `cooldownTime` still reads 7). The cooldown starts on cast — [Riot Patch 26.21 notes](https://www.leagueoflegends.com/en-us/news/game-updates/league-of-legends-patch-26-21-notes/); [Wiki template](https://wiki.leagueoflegends.com/en-us/Template:Data_Lee_Sin/Safeguard); [CDragon](https://raw.communitydragon.org/latest/game/data/characters/leesin/leesin.bin.json)
- Cost: 50 energy — [CDragon](https://raw.communitydragon.org/latest/game/data/characters/leesin/leesin.bin.json); [Wiki template](https://wiki.leagueoflegends.com/en-us/Template:Data_Lee_Sin/Safeguard)
- Target range is 700. Dash speed is 1350 + 100% movement speed (`DashSpeed` 1350). W1 has no cast time and its targeting type is `TargetOrLocation` — [Wiki template](https://wiki.leagueoflegends.com/en-us/Template:Data_Lee_Sin/Safeguard); [CDragon](https://raw.communitydragon.org/latest/game/data/characters/leesin/leesin.bin.json)
- Valid targets are allied champions, minions, wards and champion-summoned units, but not structures (game data excludes the `structure` tag). With no direct target, W1 searches for a ward within 100 radius. Lee Sin can self-cast to shield himself, except while grounded or rooted — [Wiki template](https://wiki.leagueoflegends.com/en-us/Template:Data_Lee_Sin/Safeguard); [Wiki Lee Sin/LoL](https://wiki.leagueoflegends.com/en-us/Lee_Sin/LoL); [CDragon](https://raw.communitydragon.org/latest/game/data/characters/leesin/leesin.bin.json)
- When he arrives at an allied champion, both Lee Sin and the ally get the shield for 2 s. Since 26.10, targeting a minion or ward also shields Lee Sin. If the dash is interrupted, no shield is granted — [Wiki Lee Sin/LoL](https://wiki.leagueoflegends.com/en-us/Lee_Sin/LoL); [Riot Patch 26.10 notes](https://www.leagueoflegends.com/en-us/news/game-updates/league-of-legends-patch-26-10-notes/)
- Patch 26.10 changes:
  - Shield went from 70/115/160/205/250 to 60/105/150/195/240 (+80% AP)
  - Cooldown became a flat 7 s. It was previously 12 s, halved to 6 s when the dash reached a champion
  - The champion-arrival cooldown reduction was removed
  - Minions and wards now shield Lee Sin
  — [Riot Patch 26.10 notes](https://www.leagueoflegends.com/en-us/news/game-updates/league-of-legends-patch-26-10-notes/)
- Patch 26.21: cooldown raised from 7 s to 8 s — [Riot Patch 26.21 notes](https://www.leagueoflegends.com/en-us/news/game-updates/league-of-legends-patch-26-21-notes/)
- Patch 14.13: base shield went from 50/100/150/200/250 to 70/115/160/205/250 — [Wiki patch history](https://wiki.leagueoflegends.com/en-us/Lee_Sin/LoL)
- Iron Will and Cripple can be cast during the Safeguard dash — [Wiki template](https://wiki.leagueoflegends.com/en-us/Template:Data_Lee_Sin/Safeguard)
- Arena shield is 70/140/210/280/350 (+120% AP in game-data cherry overrides). This mode does not apply to Summoner's Rift — [Wiki](https://wiki.leagueoflegends.com/en-us/Lee_Sin); [CDragon](https://raw.communitydragon.org/latest/game/data/characters/leesin/leesin.bin.json)

### Inferences
- The game data still contains `W1CooldownRecovered` = 0.5. That value is left over from the champion-arrival refund that patch 26.10 removed. Do not implement a refund.
- For a 1v1 game with no allies, minions or wards, W1 will almost always be self-cast. That gives a shield with no movement and still opens the 3 s window for W2.
- The sources do not give a shield duration for self-cast. Use the same 2 s (`ShieldDuration` is a single value).

### Gaps
- No source says what happens to the cooldown if the dash is interrupted.

## W2 Iron Will: omnivamp, duration, cost, recast window

### Takeaway
W2 costs 25 energy, can be cast within 3 s of W1, and grants 10/14/18/22/26% omnivamp for 4 s. Before patch 26.04 the same percentages were split into life steal and spell vamp.

### Cited Findings
- Omnivamp is 10 / 14 / 18 / 22 / 26% for 4 s. W2 costs 25 energy, has no cast time, and targets self — [Wiki Template:Data Lee Sin/Iron Will](https://wiki.leagueoflegends.com/en-us/Template:Data_Lee_Sin/Iron_Will)
- Game data still names the value `LifestealAndSpellVamp` = [6,10,14,18,22,26,30], with `LifestealAndSpellVampTime` = 4.0 and `W1ReactivateTime` = 3.0. The `mana` value on LeeSinWTwo is 25 — [CDragon](https://raw.communitydragon.org/latest/game/data/characters/leesin/leesin.bin.json)
- Recast window: Iron Will can be cast within 3 s after Safeguard — [Wiki template Safeguard](https://wiki.leagueoflegends.com/en-us/Template:Data_Lee_Sin/Safeguard)
- Patch 26.04 replaced the 10-26% life steal and spell vamp with 10-26% omnivamp for 4 s — [Wiki patch history](https://wiki.leagueoflegends.com/en-us/Lee_Sin/LoL). Riot's reason was that Iron Will was the only ability granting both stats, and the change keeps gameplay similar with clearer wording — [Riot Patch 26.4 notes](https://www.leagueoflegends.com/en-au/news/game-updates/league-of-legends-patch-26-4-notes/); [esports.gg summary](https://esports.gg/news/league-of-legends/league-of-legends-patch-26-4-notes)
- Arena values are 15/20/25/30/35% — [Wiki template Iron Will](https://wiki.leagueoflegends.com/en-us/Template:Data_Lee_Sin/Iron_Will)

### Inferences
- For implementation: for 4 s, heal Lee Sin for omnivamp% of all damage he deals, from attacks and abilities. The game data's internal name suggests the engine may still apply this as life steal plus spell vamp at the same percentage.
- W1 and W2 share one cooldown that starts when W1 is cast, so W2 adds no cooldown of its own.

### Gaps
- I could not fully parse the official 26.04 notes (the en-us URL returned 404). The summary sources had odd wording about healing from minions, monsters and champions. The values come from the wiki and the game data.
- No source says whether omnivamp is reduced for AoE damage. Standard League omnivamp is reduced for AoE and pets, but no Lee Sin source confirms it.

## Any patch changes between 2024 and 26.24 (Q and W)

### Takeaway
Q damage went up in 25.19 and 26.05, then down in 26.12. W1 was reworked in 26.10 (flat cooldown, smaller shield, self-shield off minions and wards), then its cooldown rose to 8 s in 26.21. W2 became omnivamp in 26.04.

### Cited Findings
| Patch | Change | Source |
|---|---|---|
| 14.9 (Art & Sustainability Update) | Q2 bonus AD ratio raised from 115% to 200% | [Wiki patch history](https://wiki.leagueoflegends.com/en-us/Lee_Sin/LoL) |
| 14.9 (May 2 hotfix) | Q2 ratio reverted from 200% to 115% | [Wiki patch history](https://wiki.leagueoflegends.com/en-us/Lee_Sin/LoL) |
| 14.13 | Q1 grants vision around its target; W shield raised from 50/100/150/200/250 to 70/115/160/205/250 | [Wiki patch history](https://wiki.leagueoflegends.com/en-us/Lee_Sin/LoL) |
| 25.19 | Q1 changed from 55-155 (+115%) to 60-180 (+95%); Q2 minimum likewise; Q2 maximum from 110-310 (+230%) to 120-360 (+190%) | [Wiki patch history](https://wiki.leagueoflegends.com/en-us/Lee_Sin/LoL) |
| 26.04 | W2 life steal and spell vamp (10-26%) replaced by 10-26% omnivamp | [Wiki patch history](https://wiki.leagueoflegends.com/en-us/Lee_Sin/LoL); [Riot 26.4 notes](https://www.leagueoflegends.com/en-au/news/game-updates/league-of-legends-patch-26-4-notes/) |
| 26.05 | Q1 and Q2 minimum base raised from 60-180 to 65-185 | [Wiki patch history](https://wiki.leagueoflegends.com/en-us/Lee_Sin/LoL) |
| 26.10 | W1 shield from 70-250 to 60-240; cooldown flat 7 s (was 12 s, or 6 s on champions); champion-arrival refund removed; minions and wards shield Lee Sin | [Riot 26.10 notes](https://www.leagueoflegends.com/en-us/news/game-updates/league-of-legends-patch-26-10-notes/) |
| 26.12 | Q1 and Q2 minimum from 65-185 (+95%) to 60-180 (+90%) | [Riot 26.12 notes](https://www.leagueoflegends.com/en-us/news/game-updates/league-of-legends-patch-26-12-notes/) |
| 26.21 | W1 cooldown from 7 s to 8 s | [Riot 26.21 notes](https://www.leagueoflegends.com/en-us/news/game-updates/league-of-legends-patch-26-21-notes/) |

- The CommunityDragon dump for 16.24 (= 26.24) matches every post-26.21 value above, so nothing changed for Q or W in 26.22-26.24 — [CDragon content-metadata](https://raw.communitydragon.org/latest/content-metadata.json); [CDragon leesin.bin.json](https://raw.communitydragon.org/latest/game/data/characters/leesin/leesin.bin.json)

### Inferences
- The wiki, Riot patch notes and 26.24 game data agree on all current numbers. The only differences are presentation: the missile width is a 120 diameter versus a 60 radius, and the legacy `cooldownTime` fields (W1 shows 7, W2 shows 12) sit next to the authoritative `Cooldown` = 8.

### Gaps
- I did not read the wiki patch history for 14.14 through 25.18 in full; the fetched part of the page skipped it. There may be small Q/W changes in that span that are missing above. The current values are confirmed by game data either way.
