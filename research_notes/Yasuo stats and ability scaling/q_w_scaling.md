# Yasuo Q (Steel Tempest) and W (Wind Wall): live per-rank values (late 2026)

Primary sources: League of Legends Wiki ability data template (raw wikitext), Yasuo patch history (latest entry V26.22), and the CommunityDragon `yasuo.bin.json` game data (content-metadata reports **16.24.8469498**, i.e. the 2026 patch line; note that CDragon uses "16.x" for the client and the wiki uses "V26.x" for the same patches). Bin arrays have 7 entries: index 0 is a placeholder rank, indices 1-5 are ranks 1-5, and index 6 is an unused extra.

## Q Steel Tempest: damage, ratio, crit, on-hit

### Takeaway
The thrust deals **20 / 45 / 70 / 95 / 120 (+100% total AD)** physical damage. The ratio was cut from 105% to 100% in V26.22. The AD portion can crit at **190% of AD** (crit multiplier 200% × 0.95 from Yasuo's passive). On-hit and on-attack effects apply to the first enemy hit only.

### Cited Findings
- BaseDamage values [-5, **20, 45, 70, 95, 120**, 145]; ADRatio 1.0 at all ranks; TotalDamage = BaseDamage + ADRatio × total AD (mStat 2 = AD) — [CommunityDragon yasuo.bin.json](https://raw.communitydragon.org/latest/game/data/characters/yasuo/yasuo.bin.json)
- Wiki ability data: `ad_ratio = 100`; "Physical Damage: 20 to 120 (+100% AD)". The AD-based damage can critically strike. On-hit and on-attack effects apply to the first enemy hit — [LoL Wiki Template:Data_Yasuo/Steel_Tempest](https://wiki.leagueoflegends.com/en-us/Template:Data_Yasuo/Steel_Tempest?action=raw)
- V26.22: "AD ratio reduced to 100% AD from 105% AD" — [LoL Wiki Yasuo/Patch history](https://wiki.leagueoflegends.com/en-us/Yasuo/Patch_history)
- Crit: the TotalDamageCrit formula is BaseDamage + (ADRatio × crit-damage stat) × AD. The Yasuo character record has critDamageMultiplier 2.0, and the YasuoPassive CritDamageMod is **0.95** — [CDragon bin](https://raw.communitydragon.org/latest/game/data/characters/yasuo/yasuo.bin.json). The rendered wiki page shows Q crit damage as "20 to 120 (+ (190% + 28.5% from Infinity Edge) AD)" — [LoL Wiki Yasuo](https://wiki.leagueoflegends.com/en-us/Yasuo)
- Crit-penalty history: V26.17 "Total critical strike damage reduction reduced to 5% from 10%". V26.01 "Now reduces his total critical strike damage by 10%" (wiki note: base crit damage was raised to 180% from 175%). V25.04 removed the old 10% penalty. V14.20 set the Q crit ratio to 165.375% AD — [Patch history](https://wiki.leagueoflegends.com/en-us/Yasuo/Patch_history)
- Q rolls crit separately for each enemy hit. The first target takes basic (on-hit) damage and does not receive spell effects. Secondary targets take area damage and do receive spell effects. Life steal heals from the first target; spell vamp heals from secondary targets at 33% — [Wiki template](https://wiki.leagueoflegends.com/en-us/Template:Data_Yasuo/Steel_Tempest?action=raw)
- Undocumented 2026 change: if the first target is a champion, Q triggers or refreshes Hail of Blades and consumes a stack — [Patch history](https://wiki.leagueoflegends.com/en-us/Yasuo/Patch_history)

### Inferences
- Game formula: `dmg = [20,45,70,95,120][rank-1] + 1.0*AD`. On crit: `dmg = base + AD * critMult * 0.95`, where critMult = 2.0 per the bin, which gives 1.90×AD with no items.
- The base crit multiplier is uncertain. The wiki history mentions 175% and then 180% (V26.01), while the bin and the rendered wiki page imply 200%. 190% AD is the value currently rendered by both sources, so I recommend 1.90.

### Gaps
- I did not confirm from Riot notes which patch raised the global base crit damage to 200%.

## Q cooldown and cast time scaling with bonus attack speed

### Takeaway
Q has a **4 s static cooldown at all ranks**. Ability haste does not affect it. Bonus attack speed reduces it by 1% per 1.67% bonus AS, capped at a 67% reduction (**~1.33 s**) at **111.1% bonus AS**. The thrust cast time is **0.35 s**, reduced by 0.035 s per 24% bonus AS down to **0.175 s** at 120% bonus AS. The whirlwind cast time has the same scaling but bottoms out at **0.28 s** (reached at 48% bonus AS).

### Cited Findings
- Bin: cooldownTime [4,4,4,4,4,4,4]. Q1/Q2/Q3 mCastTime is 0.35 — [CDragon bin](https://raw.communitydragon.org/latest/game/data/characters/yasuo/yasuo.bin.json)
- Wiki static cooldown formula: "4*(1-(0.01 per 1.67% bonus attack speed)). This is capped at 67% reduction at 111.1% bonus attack speed" (displayed as 4 → 4/3 s) — [Wiki template](https://wiki.leagueoflegends.com/en-us/Template:Data_Yasuo/Steel_Tempest?action=raw)
- Thrust cast time: "0.35-0.035 per 24% bonus attack speed. This is capped at 50% reduction at 120% bonus attack speed" (0.175 s minimum). Whirlwind cast time: same formula, "capped at 20% reduction at 48% bonus attack speed" (0.28 s minimum) — [Wiki template](https://wiki.leagueoflegends.com/en-us/Template:Data_Yasuo/Steel_Tempest?action=raw)
- Cooldown history: V4.21 set Q to 4 s at all ranks (it was 5/4.75/4.5/4.25/4) — [LoL Wiki Yasuo](https://wiki.leagueoflegends.com/en-us/Yasuo)
- If Yasuo is disarmed during the thrust cast, Q misses but its cooldown resets to 0.1 s. Casting E while Q has less than 0.5 s of cooldown left lets you cast the EQ combo, and the refunded time is added to Q's next cooldown — [Wiki template](https://wiki.leagueoflegends.com/en-us/Template:Data_Yasuo/Steel_Tempest?action=raw)

### Inferences
- Code: `cd = 4 * (1 - min(0.6667, bonusAS/1.67))` with bonusAS as a fraction (0.5 = 50%), floor 1.333 s.
- Code: `thrustCast = max(0.175, 0.35 - 0.035*(bonusAS/0.24))` and `whirlCast = max(0.28, 0.35 - 0.035*(bonusAS/0.24))`.

### Gaps
- None material.

## Q geometry: thrust, whirlwind, EQ circle, Gathering Storm

### Takeaway
- Thrust: **450 range, 80 width**.
- Whirlwind: **~1100-1150 range, speed 1200, width 180 (wiki) or 90 line width / 180 diameter (bin)**, knock-up **0.9 s** (tooltip says 1 s).
- EQ circle: radius **215** (wiki).
- Gathering Storm: **2 stacks, 6 s duration**.

### Cited Findings
- Bin DataValues: StabRange 450, StabWidth 80, TornadoRange 1100, SpinWidth 260, GatheringStormDuration 6, KnockUpDurationTOOLTIPONLY 1.0. YasuoQ3Mis: missileSpeed **1200**, mLineWidth 90 (half-width, so 180 total), castRangeDisplayOverride 1100 — [CDragon bin](https://raw.communitydragon.org/latest/game/data/characters/yasuo/yasuo.bin.json)
- Wiki: range 450 (thrust) / 1150 (whirlwind missile range). Width 80 (thrust) / 180 (whirlwind). Speed 1200 (whirlwind). EQ slash radius 215. Knock-up "0.9 seconds". Gathering Storm: 1 stack per hit, lasts 6 s, max 2, refreshes on hit, and is gained even through spell shields — [Wiki template](https://wiki.leagueoflegends.com/en-us/Template:Data_Yasuo/Steel_Tempest?action=raw)
- The whirlwind is a missile, so Wind Walls can intercept it, and it can hit targets whose center is slightly behind Yasuo. An EQ has no cast time but locks out basic attacks for 0.5 s after the dash — [Wiki template](https://wiki.leagueoflegends.com/en-us/Template:Data_Yasuo/Steel_Tempest?action=raw)

### Inferences
- The tornado range disagrees between sources: the bin says 1100 (data and display) and the wiki says 1150. The likely explanation is that the missile travels 1100 plus a collision half-width or edge range; 1150 is the effective edge reach. For a game, use 1100 travel with a 90 half-width.
- The EQ circle also disagrees: the bin SpinWidth is 260 and the wiki says 215 radius. The wiki value is labeled as the measured slash radius, so prefer 215. SpinWidth may be a tooltip or display value.
- Knock-up: the bin field is tooltip-only (1.0 s). The wiki's 0.9 s is the actual applied duration.

### Gaps
- I could not confirm the actual knock-up buff duration from bin buff scripts.

## W Wind Wall

### Takeaway
Cooldown **25 / 23 / 21 / 19 / 17 s**. Wall width **320 / 390 / 460 / 530 / 600**. Duration **4 s**. The wall spawns in front of Yasuo, travels out over ~0.6 s, then drifts forward another 50 units (total travel **~350-450**). It blocks all hostile non-turret projectiles.

### Cited Findings
- Bin YasuoW: cooldownTime [27, **25, 23, 21, 19, 17**, 15]; mCastTime 0.013; WallLife 4; Width [250, **320, 390, 460, 530, 600**, 670]; TravelRange 450; Thickness 100; BubbleRadius (sight) 300. The wall missiles (YasuoWMovingWallMis) have missileSpeed 850 — [CDragon bin](https://raw.communitydragon.org/latest/game/data/characters/yasuo/yasuo.bin.json)
- Wiki: "raises a wall of wind in the target direction for 4 seconds that destroys all hostile non-turret projectiles that collide with it and grants sight". "The wall travels in the targeted direction over the first ~0.6 seconds, then drifts forward another 50 units". Range 0-350 (wall distance; the final 50 units are slow) and sight center 450. It blocks projectiles from the moment of cast, its missile stops on colliding with an enemy Wind Wall, and Yasuo can move during the cast. ARAM cooldown is 27/25/23/21/19 — [Wiki template](https://wiki.leagueoflegends.com/en-us/Template:Data_Yasuo/Steel_Tempest?action=raw), [LoL Wiki Yasuo](https://wiki.leagueoflegends.com/en-us/Yasuo)
- V13.10 hotfix set the cooldown to 25/23/21/19/17 (it was 30/27/24/21/18). The only 2024-2026 W changes are bug or SFX fixes: V25.04 (Renata R no longer bypasses W) and V14.24 (SFX not audible through fog) — [Patch history](https://wiki.leagueoflegends.com/en-us/Yasuo/Patch_history)

### Inferences
- For a game: spawn the wall at Yasuo's position, move it ~300 units forward over 0.6 s (~500 u/s), then 50 more units over the remaining 3.4 s. Its thickness is about 100. Its width depends on rank. It deletes enemy projectiles, but not turret shots.
- Cooldowns are affected by ability haste as normal; unlike Q, W has no static-cooldown flag.

### Gaps
- The bin's TravelRange 450 does not match the wiki's 350. The wiki 450 is the sight center, so 350 + 50 drift is likely the wall's actual final distance.

## Recent patch changes (2024-2026) and base stats relevant to Q/W

### Takeaway
The only numeric Q change since 2024 is the V26.22 AD-ratio nerf (105% → 100%), plus several changes to the crit penalty. W numbers have not changed since V13.10. Yasuo's basic-attack range is **175** (melee) in the current bin.

### Cited Findings
- V26.22: Q AD ratio 105% → 100%. V26.17: passive crit reduction 10% → 5%. V26.01: passive crit −10% added (base crit damage 175% → 180%). V25.14: AD growth 3 → 2.5. V25.05: Q bug fix. V25.04: removed the 10% crit penalty; W Renata bug fix. V14.20: Q crit penalty −20% → −10% (165.375% AD). V14.15: base armor 30 → 32. V14.11: Recall + EQ knock-up bug fix — [Patch history](https://wiki.leagueoflegends.com/en-us/Yasuo/Patch_history)
- Bin character record: attackRange base **175**, base attack speed 0.697, AS ratio 0.67, AS per level 3.5%, critDamageMultiplier 2.0. Passive: CritChanceMultiplier 1.0 (shown as "×2" crit chance in the wiki; the multiplier was 2.5 → 2 in an earlier patch), YasuoCritToAD 50 (0.5 bonus AD per 1% excess crit) — [CDragon bin](https://raw.communitydragon.org/latest/game/data/characters/yasuo/yasuo.bin.json), [Patch history](https://wiki.leagueoflegends.com/en-us/Yasuo/Patch_history)

### Inferences
- The bin's AS ratio of 0.67 is likely a default and may differ from the wiki's displayed value. Bonus-AS calculations for Q should use the game's bonus AS percentage.

### Gaps
- I did not cross-check against Riot's official patch-note pages, Mobalytics or u.gg. The wiki and the CDragon game data agree on every rank value used above.
