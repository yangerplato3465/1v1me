# Yasuo E (Sweeping Blade) and R (Last Breath): exact per-rank values (live, late 2026)

Data checked 2026-12-28. CommunityDragon `latest` reports content version 16.24.8469498 (the internal build number; this is public patch 26.24). The League Wiki lists V26.22 as Yasuo's most recent change, and that change touched only Q. In the CDragon arrays below, index 0 is an unused "rank 0" slot and indices 1 to 5 are ranks 1 to 5 (1 to 3 for R).

## E Sweeping Blade: per-rank values, ratios, stacks, cooldowns, range, dash

### Takeaway
E deals 70/85/100/115/130 magic damage (+20% bonus AD) (+60% AP). Each Ride the Wind stack adds +25% of that total, up to 4 stacks (+100%). Stacks last 5 s. Cooldown is 0.5/0.4/0.3/0.2/0.1 s, and the per-target cooldown is 10/9/8/7/6 s. Target range is 475, and the dash speed is 750 + 60% MS.

### Cited Findings
- Base magic damage 70/85/100/115/130, plus 20% bonus AD and 60% AP. Bin `BaseDamage` = [55, 70, 85, 100, 115, 130, 145], `ADRatio` = 0.2 (the formula uses the bonus-AD stat formula), `APRatio` = 0.6 — [CommunityDragon yasuo.bin.json](https://raw.communitydragon.org/latest/game/data/characters/yasuo/yasuo.bin.json); [LoL Wiki Yasuo](https://wiki.leagueoflegends.com/en-us/Yasuo)
- Damage type: magic — [LoL Wiki Yasuo](https://wiki.leagueoflegends.com/en-us/Yasuo/LoL)
- Ride the Wind stack bonus: the bin calculation `BonusDamagePerStack` = 0.25 × `TotalDamage`, so each stack adds 25% of total damage. That is 17.5/21.25/25/28.75/32.5 (+5% bonus AD) (+15% AP) per stack — [CDragon](https://raw.communitydragon.org/latest/game/data/characters/yasuo/yasuo.bin.json); [LoL Wiki](https://wiki.leagueoflegends.com/en-us/Yasuo)
- Max stacks 4, giving +100% at 4 stacks, so the maximum per hit is 140/170/200/230/260 (+40% bonus AD) (+120% AP). Stack duration is 5 s and refreshes on later hits. Bin: `MaxStacks` = 4, `StackDuration` = 5 — [CDragon](https://raw.communitydragon.org/latest/game/data/characters/yasuo/yasuo.bin.json); [LoL Wiki](https://wiki.leagueoflegends.com/en-us/Yasuo)
- Cooldown 0.5/0.4/0.3/0.2/0.1 s. Bin `cooldownTime` = [0.5, 0.5, 0.4, 0.3, 0.2, 0.1, 0.1] — [CDragon](https://raw.communitydragon.org/latest/game/data/characters/yasuo/yasuo.bin.json)
- Per-target cooldown 10/9/8/7/6 s. Bin `PerTargetCooldown` = [11, 10, 9, 8, 7, 6, 6]. In Arena this is halved — [CDragon](https://raw.communitydragon.org/latest/game/data/characters/yasuo/yasuo.bin.json); [LoL Wiki](https://wiki.leagueoflegends.com/en-us/Yasuo/LoL)
- Cast or target range 475. Bin `castRange` = 475, and the wrapper `YasuoDashWrapper` castRange = 475. The wiki also lists "Range: 475 • 625" but does not say what 625 refers to — [CDragon](https://raw.communitydragon.org/latest/game/data/characters/yasuo/yasuo.bin.json); [LoL Wiki Sweeping Blade](https://wiki.leagueoflegends.com/en-us/Sweeping_Blade)
- Dash: "a fixed distance in the direction of the target enemy." Dash speed is 750 + 60% movement speed (bin `BaseDashSpeed` = 750). After the dash Yasuo is ghosted for 2 s, refreshed on each cast. Immobilizing CC during the dash knocks him down. Each cast that travels the full distance gives 7.5 Flow — [LoL Wiki Yasuo](https://wiki.leagueoflegends.com/en-us/Yasuo/LoL); [LoL Wiki Sweeping Blade](https://wiki.leagueoflegends.com/en-us/Sweeping_Blade)
- E cast while Q is active becomes an E-Q circle. The bin `YasuoEQCombo` has range 270 and a cast time of 0.2344 s — [CDragon](https://raw.communitydragon.org/latest/game/data/characters/yasuo/yasuo.bin.json)
- Queue threshold 0.5 s — [LoL Wiki](https://wiki.leagueoflegends.com/en-us/Yasuo/LoL)

### Inferences
- I infer the fixed dash distance is 475 units, matching the target range and the bin castRange of 475. It is a commonly cited figure, but no source I fetched states the number directly. The wiki's "625" is probably the farthest point the dash can end from Yasuo's start, or a target-acquisition value. That is unverified.
- The dash speed's 60% MS ratio is not a named DataValue in the bin; only the 750 base is. The 60% comes from the wiki.

### Gaps
- No primary source stating the dash distance in units.
- I did not read the full E tooltip text from CDragon string tables.

## R Last Breath: cooldown, damage, range, armor pen, suspend, Flow, Q reset, radius

### Takeaway
R deals 200/350/500 physical damage (+150% bonus AD) and has a 70/50/30 s cooldown and 1400 range. Yasuo blinks to an airborne enemy champion and suspends that target and other airborne enemies within 400 units for 1 s. He gains full Flow and Gathering Storm (Q) stacks reset. For 15 s afterward, his crits ignore 60% of the target's bonus armor.

### Cited Findings
- Cooldown 70/50/30 s. Bin `cooldownTime` = [105, 70, 50, 30, ...] — [CDragon](https://raw.communitydragon.org/latest/game/data/characters/yasuo/yasuo.bin.json); [LoL Wiki](https://wiki.leagueoflegends.com/en-us/Yasuo)
- Physical damage 200/350/500 (+150% bonus AD). Bin `RBaseDamage` = [50, 200, 350, 500, ...]. The calculation uses StatByCoefficient with coefficient 1.5 and the bonus-AD stat formula — [CDragon](https://raw.communitydragon.org/latest/game/data/characters/yasuo/yasuo.bin.json); [LoL Wiki](https://wiki.leagueoflegends.com/en-us/Yasuo/LoL)
- Cast range 1400 (bin `castRange` = 1400). Bin `RCastSearchRadius` = 1100 (internal search radius around the cursor) — [CDragon](https://raw.communitydragon.org/latest/game/data/characters/yasuo/yasuo.bin.json)
- Effect radius 400, centered on the target. Airborne enemies within it are also suspended and damaged. Bin `RRadius` = 400 and `castRadius` = 400 — [CDragon](https://raw.communitydragon.org/latest/game/data/characters/yasuo/yasuo.bin.json); [LoL Wiki](https://wiki.leagueoflegends.com/en-us/Yasuo/LoL)
- Suspend or knock-up extension: targets are knocked up (suspended) for 1 s. Bin `RKnockupDuration` = 1.0 — [CDragon](https://raw.communitydragon.org/latest/game/data/characters/yasuo/yasuo.bin.json)
- Armor penetration: for 15 s, Yasuo's crits ignore 60% of the target's bonus armor. Bin `RPercentArmorPen` = 60, `RBuffDuration` = 15 — [CDragon](https://raw.communitydragon.org/latest/game/data/characters/yasuo/yasuo.bin.json); [LoL Wiki](https://wiki.leagueoflegends.com/en-us/Yasuo/LoL)
- Blink: Yasuo blinks to the opposite side of a visible airborne enemy champion nearest the cursor. An untargetable clone plays the dash animation, and Yasuo is locked out of actions during the ability. The target is revealed. R is partly blocked by spell shields and cannot be used on grounded targets — [LoL Wiki](https://wiki.leagueoflegends.com/en-us/Yasuo/LoL)
- R instantly grants maximum Flow and resets Gathering Storm (Q) stacks — [LoL Wiki](https://wiki.leagueoflegends.com/en-us/Yasuo/LoL)
- Damage type: physical ability damage — [LoL Wiki](https://wiki.leagueoflegends.com/en-us/Yasuo/LoL)

### Inferences
- In a game definition, R's total untargetable or lockout window is roughly the 1 s suspend. The exact lockout duration is not a named DataValue.

### Gaps
- Exact untargetable duration for Yasuo during R: not found as a number.

## Recent patch changes (2024 to 2026) to E or R

### Takeaway
E's damage was last buffed in V14.15 (2024). R's armor pen went from 50% to 60% in V14.20. Since then R has had only undocumented or bug-fix changes, and E has had no changes through V26.22. The 2025 and 2026 balance changes hit Q, W, base stats and crit damage, not E or R.

### Cited Findings
- V14.15, E: base damage raised to 70/85/100/115/130 from 60/70/80/90/100. Bonus per stack raised to a flat 25% at all levels from 15% to 25% (by level) — [LoL Wiki Yasuo](https://wiki.leagueoflegends.com/en-us/Yasuo)
- V14.20, R: bonus armor penetration raised to 60% from 50% — [LoL Wiki Yasuo](https://wiki.leagueoflegends.com/en-us/Yasuo)
- V13.7, E (for context): stacks raised to 4 from 2, and stacks now increase total damage by a percentage instead of a flat amount — [LoL Wiki Yasuo](https://wiki.leagueoflegends.com/en-us/Yasuo)
- V25.11, R: percentage bonus armor pen now stacks additively with other percentage armor pen (undocumented). Also a K'Sante bug fix — [LoL Wiki Patch history](https://wiki.leagueoflegends.com/en-us/Yasuo/LoL/Patch_history)
- Undated (after V25.04), R: now avoids placing Yasuo in Nexus Obelisk range when possible — [LoL Wiki Patch history](https://wiki.leagueoflegends.com/en-us/Yasuo/LoL/Patch_history)
- Other recent changes, not to E or R: in V26.22 the Q AD ratio went from 105% to 100%. In V26.17 W's crit damage reduction went from 10% to 5%. V26.01 added a 10% crit damage reduction to W and raised base crit damage to 180%. V25.14 cut AD growth to 2.5 from 3 — [LoL Wiki Patch history](https://wiki.leagueoflegends.com/en-us/Yasuo/LoL/Patch_history)

### Inferences
- The CDragon `latest` bin (16.24 build) matches the wiki values exactly, so these are live values as of late December 2026.

### Gaps
- I did not cross-check Riot's official patch-notes pages directly. Patch history comes from the wiki, but the current values were confirmed against the game data (CDragon).
- I did not check Mobalytics or u.gg, because CDragon raw game data is the primary source.
