# Yasuo keeps 175 range after Q nerf

Yasuo's live basic attack range in late 2026 (patch 26.24, internal client build 16.24) is **175 units**. It hasn't changed since at least V13.7. The latest change to his kit is the **V26.22 nerf to Steel Tempest (Q), which cut its AD ratio from 105% to 100%**. Every per-rank number below was cross-checked between the raw game data (CommunityDragon's `yasuo.bin.json`, latest build 16.24.8469498) and the League of Legends Wiki, and the two sources agree on all rank values. His base stats are **590 HP (+110), 60 AD (+2.5), 32 armor (+4.6), 32 MR (+2.05), 0.697 attack speed (+3.5%), and 345 move speed**. His passive doubles crit chance, but his crits deal **190% damage**, not the standard 200%. Q, W, E and R scale as follows. Q: **20/45/70/95/120 (+100% AD)** on a 4 s cooldown that bonus attack speed shortens. W: a wall **320–600** units wide on a **25–17 s** cooldown. E: **70–130 magic (+20% bonus AD, +60% AP)**, gaining +25% per stack up to 4 stacks. R: **200/350/500 (+150% bonus AD)** on a **70/50/30 s** cooldown. For a game definition these numbers can go in as-is. The only real judgment calls are a few geometry values where the bin and the wiki disagree (tornado range, EQ radius, W travel distance), and the base crit multiplier, whose patch history is muddled.

## Melee range of 175 hides a ~305-unit real reach

The game bin lists `attackRangeModifiable` = **175**, base move speed **345**, selection radius 120, pathfinding collision radius 32 and acquisition range 400 ([CDragon bin](https://raw.communitydragon.org/latest/game/data/characters/yasuo/yasuo.bin.json)). Data Dragon 16.24.1 and the wiki infobox both confirm range 175 and move speed 345 ([DDragon](https://ddragon.leagueoflegends.com/cdn/16.24.1/data/en_US/champion/Yasuo.json), [Wiki](https://wiki.leagueoflegends.com/en-us/Yasuo)). The only nearby change in recent years is the V14.9 increase of his *selection* radius from 75 to 120. That change only affects the clickbox, not attack reach ([Patch history](https://wiki.leagueoflegends.com/en-us/Yasuo/Patch_history)). This matters for a game port because League measures melee range edge-to-edge. Range plus Yasuo's **65 gameplay radius** plus the target's radius (about 65 for a standard champion) gives a center-to-center reach of roughly **305 units**. If your engine checks center-to-center distance, set range to 175 and add both radii, or you will make him feel badly short-ranged.

## Base stats follow League's nonlinear growth curve

| Stat | Base | Per level | Level 18 |
|---|---|---|---|
| Health | 590 | +110 | 2460 |
| Health regen (per 5 s) | 6.5 | +0.9 | 21.8 |
| Attack damage | 60 | +2.5 | 102.5 |
| Armor | 32 | +4.6 | 110.2 |
| Magic resist | 32 | +2.05 | 66.85 |
| Attack speed | 0.697 | +3.5% bonus | — |
| AS ratio | 0.67 | — | — |
| Attack windup | 22% | — | — |
| Move speed | 345 | — | — |
| Resource | Flow, 100 max, no regen | — | — |

All of these come straight from the bin. It stores health regen per second (1.3 base, +0.18), which converts to 6.5 and 0.9 per 5 s. Windup is the default 0.30 plus a −0.08 offset, which gives 22% ([CDragon bin](https://raw.communitydragon.org/latest/game/data/characters/yasuo/yasuo.bin.json)). Watch out for Data Dragon if you pull data from it programmatically: it reports AD per level as **0**, which is a known data error. The bin and the wiki both say 2.5 ([DDragon](https://ddragon.leagueoflegends.com/cdn/16.24.1/data/en_US/champion/Yasuo.json)). Recent base-stat changes are **V25.14 AD growth 3 → 2.5**, **V14.15 base armor 30 → 32**, and the **V13.10 hotfix HP growth 101 → 110** ([Patch history](https://wiki.leagueoflegends.com/en-us/Yasuo/Patch_history)). Per-level stats use League's standard growth formula, `stat(L) = base + growth × (L−1) × (0.7025 + 0.0175 × (L−1))`, rather than a straight line. Total attack speed is `0.697 × (1 + 0.67/0.697 × bonusAS)`, which in practice is 0.697 + 0.67 × bonus AS%. Per-level AS growth counts as bonus AS on the same curve.

## The passive trades crit damage for doubled crit chance and a shield

**Intent** works in three parts. It doubles crit chance (`CritChanceMultiplier` 1.0, shown in the tooltip as "+100%"). It multiplies crit damage by **0.95** (`CritDamageMod`). It gives **0.5 bonus AD for every 1% of crit chance above 100%** (`YasuoCritToAD` 50, scaled by ×0.01). The doubling is applied after all other crit chance modifiers ([CDragon bin](https://raw.communitydragon.org/latest/game/data/characters/yasuo/yasuo.bin.json), [CDragon stringtable](https://raw.communitydragon.org/latest/game/en_us/data/menu/en_us/lol.stringtable.json)). With the bin's base `critDamageMultiplier` of 2.0, his crits deal **190%**. The wiki shows the same figure, "190% (+28.5% with Infinity Edge)" ([Wiki Data template](https://wiki.leagueoflegends.com/en-us/Template:Data_Yasuo/Way_of_the_Wanderer)). The penalty has changed many times. V25.04 removed the old 10% penalty. V26.01 brought back a 10% total crit damage reduction. V26.17 cut that reduction to **5%**. Before all of that, V14.10 lowered the crit chance multiplier from 2.5× to 2× and raised the excess-crit conversion from 0.4 to 0.5 AD ([Patch history](https://wiki.leagueoflegends.com/en-us/Yasuo/Patch_history)).

The sources disagree on one point: the base crit multiplier that V26.01 shipped alongside the penalty. The wiki's Critical strike page says global crit damage went back to **200% from 175%** ([Critical strike wiki](https://wiki.leagueoflegends.com/en-us/Critical_strike)). A note in Yasuo's patch history says **180%** ([Patch history](https://wiki.leagueoflegends.com/en-us/Yasuo/Patch_history)). The live bin value is 2.0, and the rendered 190% only works out with a 200% base. Use **crit multiplier = 2.0 × 0.95 = 1.90**.

**Resolve** is the Flow mechanic. Yasuo gains 1 Flow per **59 / 52.5 / 46 units traveled** (by level), from any kind of movement, and caps at 100. Filling it from empty takes 5900 / 5250 / 4600 units, or about 17.1 / 15.2 / 13.3 s of walking at 345 move speed. Each full-distance E grants 7.5 Flow. At full Flow, the next damage from an enemy champion or monster consumes all of it and grants a **1 s shield of 125–600 based on level**. The shield is applied *before* the triggering hit, so it absorbs that hit ([Wiki Data template](https://wiki.leagueoflegends.com/en-us/Template:Data_Yasuo/Way_of_the_Wanderer), [Yasuo/LoL](https://wiki.leagueoflegends.com/en-us/Yasuo/LoL)). The shield scales on the stat growth curve, not linearly (`mScaleByStatProgressionMultiplier: true`) ([CDragon bin](https://raw.communitydragon.org/latest/game/data/characters/yasuo/yasuo.bin.json)). Plugging 125 + 475 × (L−1)(0.7025 + 0.0175(L−1))/17 into that curve gives these values:

| Level | 1 | 3 | 5 | 7 | 9 | 11 | 13 | 15 | 17 | 18 |
|---|---|---|---|---|---|---|---|---|---|---|
| Shield | 125 | 166.2 | 211.3 | 260.4 | 313.3 | 370.2 | 431.0 | 495.6 | 564.2 | 600 |

The level thresholds for the three Flow rates aren't published. The bin contains a level-breakpoint calculation that steps at levels 7 and 13, which points to levels **1–6 / 7–12 / 13–18**. But that calculation's own values (55/50/45) don't match the wiki's rates, so treat these thresholds as an inference.

## Per-rank scaling for all four abilities

| Ability | Rank 1 | Rank 2 | Rank 3 | Rank 4 | Rank 5 | Ratio / notes |
|---|---|---|---|---|---|---|
| Q damage (physical) | 20 | 45 | 70 | 95 | 120 | +100% total AD; AD part crits at 190% |
| Q cooldown | 4 | 4 | 4 | 4 | 4 | Static; reduced by bonus AS, not ability haste |
| W cooldown | 25 | 23 | 21 | 19 | 17 | Normal ability haste applies |
| W wall width | 320 | 390 | 460 | 530 | 600 | 4 s duration, ~100 thick |
| E damage (magic) | 70 | 85 | 100 | 115 | 130 | +20% bonus AD, +60% AP |
| E max (4 stacks) | 140 | 170 | 200 | 230 | 260 | +40% bonus AD, +120% AP |
| E cooldown | 0.5 | 0.4 | 0.3 | 0.2 | 0.1 | Per-target 10/9/8/7/6 s |
| R damage (physical) | 200 | 350 | 500 | — | — | +150% bonus AD |
| R cooldown | 70 | 50 | 30 | — | — | 1400 range, 400 radius |

### Steel Tempest shortens with attack speed and stacks to a tornado

The bin's `BaseDamage` array reads [-5, **20, 45, 70, 95, 120**, 145] with `ADRatio` 1.0. Index 0 is a placeholder and index 6 is an unused extra rank ([CDragon bin](https://raw.communitydragon.org/latest/game/data/characters/yasuo/yasuo.bin.json)). The wiki agrees on "20 to 120 (+100% AD)" and confirms the V26.22 change "AD ratio reduced to 100% AD from 105% AD" ([Wiki template](https://wiki.leagueoflegends.com/en-us/Template:Data_Yasuo/Steel_Tempest?action=raw), [Patch history](https://wiki.leagueoflegends.com/en-us/Yasuo/Patch_history)). On a crit, the AD portion uses Yasuo's crit multiplier: `base + AD × 1.90`. Crit is rolled separately for each enemy hit. On-hit and on-attack effects apply only to the first target. Secondary targets take area damage instead.

The cooldown is a flat **4 s at every rank**. Each 1.67% bonus attack speed reduces it by 1%, up to a 67% reduction at **111.1% bonus AS**, which leaves a floor of about **1.33 s**. Thrust cast time starts at **0.35 s** and drops by 0.035 s per 24% bonus AS, bottoming out at **0.175 s** at 120% bonus AS. The whirlwind cast uses the same formula but stops at **0.28 s**, reached at 48% bonus AS ([Wiki template](https://wiki.leagueoflegends.com/en-us/Template:Data_Yasuo/Steel_Tempest?action=raw)). Written as code: `cd = 4 × (1 − min(0.667, bonusAS / 1.67))`, `thrustCast = max(0.175, 0.35 − 0.035 × bonusAS / 0.24)`, `whirlCast = max(0.28, 0.35 − 0.035 × bonusAS / 0.24)`, with bonusAS as a fraction.

For geometry, the thrust is a **450 × 80** line. Each hit grants a Gathering Storm stack. Stacks last **6 s**, refresh on hit, and cap at 2. The third cast fires a whirlwind missile at speed **1200** that knocks up for **0.9 s** (the tooltip rounds this to 1 s). The bin gives the whirlwind **1100 travel range with a 90 half-width**. The wiki lists **1150 range and 180 width**, and the most likely reconciliation is that 1150 is the effective edge reach. The EQ circle has a **215 radius** per the wiki, while the bin's `SpinWidth` is 260. Use 215, because the wiki labels it as the measured slash radius ([CDragon bin](https://raw.communitydragon.org/latest/game/data/characters/yasuo/yasuo.bin.json), [Wiki template](https://wiki.leagueoflegends.com/en-us/Template:Data_Yasuo/Steel_Tempest?action=raw)).

### Wind Wall has not changed numerically since 2023

The bin lists cooldown [27, **25, 23, 21, 19, 17**, 15], width [250, **320, 390, 460, 530, 600**, 670], `WallLife` 4, `Thickness` 100, and wall missile speed 850 ([CDragon bin](https://raw.communitydragon.org/latest/game/data/characters/yasuo/yasuo.bin.json)). The wall destroys every hostile projectile that hits it except turret shots, starting the moment it is cast. Per the wiki, it "travels in the targeted direction over the first ~0.6 seconds, then drifts forward another 50 units". The wiki lists range 0–350, plus a 450 sight center ([Wiki template](https://wiki.leagueoflegends.com/en-us/Template:Data_Yasuo/Steel_Tempest?action=raw)). The bin's `TravelRange` of 450 probably matches the sight center, so a faithful port moves the wall about 300 units in 0.6 s and then about 50 more over the remaining 3.4 s. The last numeric change was the **V13.10 hotfix to 25/23/21/19/17 from 30/27/24/21/18**. Since then W has received only bug and sound fixes ([Patch history](https://wiki.leagueoflegends.com/en-us/Yasuo/Patch_history)).

### Sweeping Blade gets +25% damage per stack, up to 4 stacks

E deals **70/85/100/115/130 magic damage (+20% bonus AD) (+60% AP)**. The bin's `BaseDamage` is [55, 70, 85, 100, 115, 130, 145], with `ADRatio` 0.2 using the bonus-AD stat and `APRatio` 0.6. Each Ride the Wind stack adds `BonusDamagePerStack` = 0.25 × total damage. Stacks cap at **4** (`MaxStacks`), so the maximum bonus is +100%, and they last **5 s**, refreshing on later hits. Cooldown is **0.5/0.4/0.3/0.2/0.1 s**, and the same unit can't be dashed through again for **10/9/8/7/6 s**. Target range is **475**. Dash speed is a base of **750** (`BaseDashSpeed`) plus 60% of Yasuo's move speed, and he is ghosted for 2 s after each dash ([CDragon bin](https://raw.communitydragon.org/latest/game/data/characters/yasuo/yasuo.bin.json), [LoL Wiki](https://wiki.leagueoflegends.com/en-us/Yasuo/LoL)). E's last numeric buff was in **V14.15**: base damage went up from 60–100 to the current 70–130, and the per-stack bonus became a flat 25% ([LoL Wiki](https://wiki.leagueoflegends.com/en-us/Yasuo)). No fetched source states the dash distance in units. The bin's `castRange` of 475 is the best proxy, and the wiki also lists an unexplained "625" range ([Sweeping Blade](https://wiki.leagueoflegends.com/en-us/Sweeping_Blade)).

### Last Breath extends airborne time and adds armor penetration on crits

R deals **200/350/500 physical damage (+150% bonus AD)** (`RBaseDamage` [50, 200, 350, 500]) on a **70/50/30 s** cooldown, with **1400** cast range. Yasuo blinks to a visible airborne enemy champion. That target, and any other airborne enemies within **400 units** (`RRadius`), are suspended for **1 s** (`RKnockupDuration`). Yasuo instantly gets full Flow, and his Gathering Storm stacks are reset. For **15 s** after the cast, his crits ignore **60% of bonus armor** (`RPercentArmorPen` 60, `RBuffDuration` 15) ([CDragon bin](https://raw.communitydragon.org/latest/game/data/characters/yasuo/yasuo.bin.json), [LoL Wiki](https://wiki.leagueoflegends.com/en-us/Yasuo/LoL)). The armor penetration went from 50% to 60% in **V14.20**. Since then R has only received undocumented behavior tweaks. In V25.11 its armor penetration started stacking additively with other percentage armor penetration ([Patch history](https://wiki.leagueoflegends.com/en-us/Yasuo/LoL/Patch_history)).

## Recent patches target Q and crits, not E or R

From 2024 through 2026, every balance change aimed at Yasuo's auto-attack and crit damage. V14.15 raised base armor and buffed E. V14.20 buffed R's armor penetration. V25.04 removed the crit penalty. V25.14 cut AD growth from 3 to 2.5. V26.01 brought back a 10% crit penalty. V26.17 softened it to 5%. V26.22 trimmed Q's ratio to 100% ([Patch history](https://wiki.leagueoflegends.com/en-us/Yasuo/Patch_history)). The same notes also record an undocumented 2026 change: a Q whose first target is a champion now triggers or refreshes Hail of Blades and uses up one stack. Patch history comes from the wiki rather than Riot's own patch-note pages. All current values were checked directly against the live game bin, so the numbers above are correct even if a patch label turns out to be off.

## Conclusion

To turn this into a champion definition, mostly copy the bin arrays (ranks 1–5) and add a few formulas: League's nonlinear growth curve for stats and the passive shield, a static Q cooldown that scales with bonus attack speed and ignores ability haste, and a 1.90 crit multiplier that also applies to Q's AD portion. Watch three places. First, convert the 175 attack range to whatever distance model your engine uses, since League measures edge-to-edge. Second, pick one value for each disputed geometry pair; 1100 tornado travel, 215 EQ radius and roughly 350 total wall travel are the most defensible. Third, don't take AD growth from Data Dragon. If you track one thing going forward, make it the crit-penalty multiplier. It has changed four times in two years, and it is how Riot currently balances Yasuo.
