# Yasuo — Base Stats and Passive (Way of the Wanderer), live as of Dec 2026 (patch 16.24 / wiki "V26.x")

Primary sources used:
- CommunityDragon raw game bin (latest = live 16.24): https://raw.communitydragon.org/latest/game/data/characters/yasuo/yasuo.bin.json
- CommunityDragon en_us stringtable (tooltips): https://raw.communitydragon.org/latest/game/en_us/data/menu/en_us/lol.stringtable.json
- Data Dragon 16.24.1: https://ddragon.leagueoflegends.com/cdn/16.24.1/data/en_US/champion/Yasuo.json
- LoL Wiki: https://wiki.leagueoflegends.com/en-us/Yasuo , https://wiki.leagueoflegends.com/en-us/Yasuo/LoL , https://wiki.leagueoflegends.com/en-us/Yasuo/Patch_history , https://wiki.leagueoflegends.com/en-us/Template:Data_Yasuo/Way_of_the_Wanderer , https://wiki.leagueoflegends.com/en-us/Critical_strike

## Basic attack range, radius, move speed

### Takeaway
Attack range is **175** (unchanged in all 2023–2026 patches). Gameplay radius 65, selection radius 120, pathfinding collision radius 32, base move speed **345**.

### Cited Findings
- `attackRangeModifiable` = 175.0; `baseMoveSpeedModifiable` = 345.0; `selectionRadius` = 120.0; `pathfindingCollisionRadius` = 32.0; `acquisitionRange` = 400.0 — [CDragon bin](https://raw.communitydragon.org/latest/game/data/characters/yasuo/yasuo.bin.json)
- DDragon 16.24.1: attackrange 175, movespeed 345 — [DDragon](https://ddragon.leagueoflegends.com/cdn/16.24.1/data/en_US/champion/Yasuo.json)
- Wiki infobox: attack range 175, gameplay radius 65, selection radius 120, MS 345 — [Wiki](https://wiki.leagueoflegends.com/en-us/Yasuo)
- Selection radius raised to 120 from 75 in V14.9 (cosmetic/clickbox, not attack range); no attack range changes since V13.7 — [Patch history](https://wiki.leagueoflegends.com/en-us/Yasuo/Patch_history)

### Inferences
- Melee range in LoL is measured edge-to-edge (range + both gameplay radii). For a simple center-to-center game, effective reach is about 175 + 65 + target radius (about 65), roughly 305 units center-to-center vs another standard champion.

### Gaps
- Gameplay radius 65 is a wiki value (the default champion value); the bin doesn't list an explicit override, which is consistent with the 65 default.

## Base stats and per-level growth

### Takeaway
HP 590 (+110), HP5 6.5 (+0.9), AD 60 (+2.5), Armor 32 (+4.6), MR 32 (+2.05), AS 0.697, AS ratio 0.67, bonus AS +3.5%/lvl, windup 22%, Flow resource max 100 (no regen), base crit damage 200% times 0.95 for Yasuo = 190%.

### Cited Findings
- Bin values: baseHP 590, hpPerLevel 110; baseStaticHPRegen 1.3 per second (= 6.5 per 5 s), hpRegenPerLevel 0.18/s (= 0.9 per 5 s); baseDamage 60, damagePerLevel 2.5; baseArmor 32, armorPerLevel 4.6; baseMR 32, mrPerLevel 2.05; attackSpeed 0.697; attackSpeedRatio 0.67; attackSpeedPerLevel 3.5 (%); critDamageMultiplier 2.0; basicAttack mAttackDelayCastOffsetPercent −0.08 (windup = 0.30 − 0.08 = 22%); primaryAbilityResource arType 11 (Flow), arIncrements 100, arMaxSegments 10 — [CDragon bin](https://raw.communitydragon.org/latest/game/data/characters/yasuo/yasuo.bin.json)
- DDragon: hp 590/110, mp 100, hpregen 6.5/0.9, armor 32/4.6, spellblock 32/2.05, attackdamage 60, attackspeed 0.697, attackspeedperlevel 3.5 (note: DDragon shows attackdamageperlevel 0, which is a known DDragon data error; the bin says 2.5) — [DDragon](https://ddragon.leagueoflegends.com/cdn/16.24.1/data/en_US/champion/Yasuo.json)
- Wiki infobox matches: windup 22%, AS ratio 0.67, crit damage "200% (×0.95)" — [Wiki](https://wiki.leagueoflegends.com/en-us/Yasuo)
- Recent base-stat changes: V25.14 AD growth 3 → 2.5; V14.15 base armor 30 → 32; V13.10 hotfix HP growth 101 → 110. No base HP, HP regen, AS, or range changes since V13.7 — [Patch history](https://wiki.leagueoflegends.com/en-us/Yasuo/Patch_history)
- Global base crit damage went back to 200% (from 175%) in V26.01 — [Critical strike wiki](https://wiki.leagueoflegends.com/en-us/Critical_strike)

### Inferences
- Standard LoL growth formula applies to per-level stats: stat(L) = base + growth × (L−1) × (0.7025 + 0.0175 × (L−1)). Bonus AS uses the same curve: AS(L) = 0.697 × (1 + 0.035 × that factor + bonusAS) with bonus AS scaled by the 0.67 ratio, i.e. total AS = 0.697 + 0.67 × bonusAS%.
- Level 18 values: HP 2460, AD 102.5, Armor 110.2, MR 66.85, HP5 21.8.

### Gaps
- None material.

## Passive — Way of the Wanderer

### Takeaway
**Intent:** crit chance doubled (+100% multiplier), crits deal 0.95× normal crit damage (190% total), and each 1% crit over 100% gives 0.5 bonus AD. **Resolve:** 1 Flow per 59 / 52.5 / 46 units moved (by level), 100 Flow max; at full Flow, damage from an enemy champion or monster consumes all Flow and grants a shield of 125–600 (by level, standard growth curve) lasting 1 s, applied before the triggering hit.

### Cited Findings
- Bin passive DataValues: `CritChanceMultiplier` = 1.0 (tooltip "+100%", i.e. doubled), `CritDamageMod` = 0.95, `YasuoCritToAD` = 50 (tooltip shows ×0.01 = 0.5 AD per 1% excess crit). `ShieldValue` = ByCharLevelInterpolation 125 → 600 with `mScaleByStatProgressionMultiplier: true` (i.e. it follows the stat growth curve, not linear) — [CDragon bin](https://raw.communitydragon.org/latest/game/data/characters/yasuo/yasuo.bin.json)
- Live tooltip: "Moving grants Flow... Moving faster grants more Flow. At maximum Flow, damage from a champion or monster briefly grants [ShieldValue] Shield... Intent: Crit Chance increased by [CritChanceMultiplier×100]% but Crit Damage reduced to [CurrentCritDamage]. Gain [0.5] bonus AD for every 1% crit chance above 100%." Also: "Intent is calculated after other Critical Strike Chance modifying effects." — [CDragon stringtable](https://raw.communitydragon.org/latest/game/en_us/data/menu/en_us/lol.stringtable.json)
- Flow: "a stack of Flow for every 59 / 52.5 / 46 (based on level) units he travels by any means"; 100 stacks = 5900 / 5250 / 4600 units; at 345 MS that takes 17.1 / 15.22 / 13.33 s. Shield "125 – 600 (based on level) that lasts for 1 second"; "Yasuo gains the shield before the damage instance; the shield will mitigate the damage that triggered it." — [Wiki Data template](https://wiki.leagueoflegends.com/en-us/Template:Data_Yasuo/Way_of_the_Wanderer), [Yasuo/LoL](https://wiki.leagueoflegends.com/en-us/Yasuo/LoL)
- Crit: wiki gives Yasuo's crit as 190% (+28.5% with Infinity Edge), "95% of the critical damage champions usually have" — [Wiki Data template](https://wiki.leagueoflegends.com/en-us/Template:Data_Yasuo/Way_of_the_Wanderer)
- Passive patch history: V26.17 crit damage reduction 10% → 5%; V26.01 passive reintroduced a 10% total crit damage reduction (alongside global crit 175% → 200%); V25.04 removed the old 10% crit penalty; V14.10 crit chance multiplier 2.5 → 2, excess-crit-to-AD 0.4 → 0.5; V13.15 shield moved onto the growth formula (125–600); V13.10 shield 100–575 → 125–600; V13.7 shield 100–475 → 100–575; V5.8 Flow per 59/52/46 units by level — [Patch history](https://wiki.leagueoflegends.com/en-us/Yasuo/Patch_history)
- Also, V26.22 changed Steel Tempest (Q) AD ratio 105% → 100%. That's not the passive, but it's the latest Yasuo change — [Patch history](https://wiki.leagueoflegends.com/en-us/Yasuo/Patch_history)

### Shield value table (computed: 125 + 475 × (L−1)(0.7025 + 0.0175(L−1))/17)
| Lvl | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12 | 13 | 14 | 15 | 16 | 17 | 18 |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Shield | 125 | 145.1 | 166.2 | 188.3 | 211.3 | 235.4 | 260.4 | 286.4 | 313.3 | 341.3 | 370.2 | 400.1 | 431.0 | 462.8 | 495.6 | 529.4 | 564.2 | 600 |

### Inferences
- Flow level thresholds are very likely levels 1–6 / 7–12 / 13–18. The bin has a level-breakpoint calc (hashed name `{74ce5438}`) that starts at 55 and drops by 5 at levels 7, 13, 19 and 25, so the breakpoint levels are 7 and 13. Its values (55/50/45) don't match the wiki's 59/52.5/46, though; it may be an unused or legacy tooltip calc. I used the wiki values plus the bin breakpoints.
- Implementation: crit chance = min(1, 2 × sourceCrit); bonusAD += 0.5 × max(0, 2×sourceCrit − 100%) in percentage points; crit multiplier = 2.0 × 0.95 = 1.90 (plus IE bonus × 0.95).
- Wind Wall and Q are out of scope here; Flow has no passive regen or decay in the bin (resource starts at 0).

### Gaps
- No primary source states the exact Flow level breakpoints. Wiki says only "based on level", and one source (Millenium FR) lists 52 instead of 52.5 for the middle value.
- Whether Flow decays when out of combat or at fountain isn't covered by the sources I checked.
- I didn't fetch Riot's official patch notes directly; patch history comes from the wiki, cross-checked against live bin values (which match: AD growth 2.5, armor 32, CritDamageMod 0.95).
