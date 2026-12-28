# Lee Sin: Base Stats, Stat Growth and Passive (Flurry), live patch 26.24 (Dec 2026)

Primary sources used:
- Data Dragon champion JSON, version 16.24.1 (the newest version in versions.json on 2026-12-28; Data Dragon 16.24 is patch 26.24): https://ddragon.leagueoflegends.com/cdn/16.24.1/data/en_US/champion/LeeSin.json
- CommunityDragon game-data bin, `latest` = "16.24.8469498+branch.releases-16-24.content.release" (patch 26.24 live client data): https://raw.communitydragon.org/latest/game/data/characters/leesin/leesin.bin.json (version from https://raw.communitydragon.org/latest/content-metadata.json)
- CommunityDragon English string table (tooltips): https://raw.communitydragon.org/latest/game/en_us/data/menu/en_us/lol.stringtable.json
- League of Legends Wiki: https://wiki.leagueoflegends.com/en-us/Lee_Sin and https://wiki.leagueoflegends.com/en-us/Lee_Sin/Patch_history

## Base stats and per-level growth

### Takeaway
At patch 26.24 Lee Sin has 645 (+108) HP, 7.5 (+0.7) HP5, 200 energy with 50 energy per 5 s (no growth), 66 (+3.4) AD, 0.651 AS (ratio 0.651, +3% bonus AS per level), 19.531% windup, 125 range, 345 MS, 65 gameplay radius, 36 (+4.5) armor and 32 (+2.05) MR. The game files and the wiki agree. Data Dragon reports AD per level as 0, which looks like a Data Dragon error.

### Cited Findings
Table of values. CDragon is the actual 26.24 game data. Its HP regen is stored per second, so it is converted to per 5 s here.

| Stat | Base | Per level | Sources |
|---|---|---|---|
| Health | 645 | +108 | DDragon, CDragon, Wiki |
| Health regen (per 5 s) | 7.5 | +0.7 | DDragon (`hpregen` 7.5, `hpregenperlevel` 0.7). CDragon stores 1.5/s and 0.14/s, which is 7.5 and 0.7 per 5 s. Wiki agrees. |
| Resource | Energy, 200 | +0 | DDragon (`partype` "Energy", `mp` 200, `mpperlevel` 0). CDragon `primaryAbilityResource` arType 1, max 200. Wiki agrees. |
| Energy regen (per 5 s) | 50 | +0 | DDragon (`mpregen` 50, `mpregenperlevel` 0). CDragon resource slot has an unnamed field of 10.0, probably 10 energy/s, which is 50 per 5 s (inference). Wiki lists 50. |
| Attack damage | 66 | +3.4 | CDragon `baseDamageModifiable` 66, `damagePerLevelModifiable` 3.4. Wiki 66 / +3.4. **DDragon `attackdamageperlevel` is 0 (disagrees; see Inferences).** |
| Base attack speed | 0.651 | none | DDragon, CDragon, Wiki |
| Attack speed ratio | 0.651 | none | CDragon `attackSpeedRatioModifiable` 0.651. Wiki shows "N/A", meaning the ratio equals base AS. |
| Bonus attack speed per level | none | +3% | DDragon `attackspeedperlevel` 3. CDragon `attackSpeedPerLevelModifiable` 3.0. Wiki +3%. |
| Attack windup | 19.531% | none | Wiki 19.531%. CDragon `basicAttack.mAttackDelayCastOffsetPercent` = -0.1046875, and 0.3 + (-0.1046875) = 0.1953125 (standard formula, inference). |
| Attack range | 125 (melee) | none | DDragon, CDragon, Wiki |
| Move speed | 345 | none | DDragon, CDragon, Wiki |
| Gameplay radius | 65 | none | Wiki. CDragon has no override field, so the default of 65 applies (inference). |
| Selection radius | about 103 (102.78) | none | CDragon `selectionRadius` 102.7778. Wiki 103. |
| Pathing radius | 35 | none | CDragon `pathfindingCollisionRadius` 35. Wiki 35. |
| Armor | 36 | +4.5 | DDragon, CDragon, Wiki |
| Magic resist | 32 | +2.05 | DDragon, CDragon, Wiki |
| Crit damage | 200% | none | CDragon `critDamageMultiplier` 2.0 |
| Acquisition range | 400 | none | CDragon `acquisitionRange` 400 |

Supporting citations:
- Data Dragon 16.24.1 stats block: hp 645, hpperlevel 108, mp 200, mpperlevel 0, movespeed 345, armor 36, armorperlevel 4.5, spellblock 32, spellblockperlevel 2.05, attackrange 125, hpregen 7.5, hpregenperlevel 0.7, mpregen 50, mpregenperlevel 0, attackdamage 66, attackdamageperlevel 0, attackspeedperlevel 3, attackspeed 0.651. — [Data Dragon](https://ddragon.leagueoflegends.com/cdn/16.24.1/data/en_US/champion/LeeSin.json)
- CommunityDragon CharacterRecord (16.24): baseHP 645, hpPerLevel 108, baseStaticHPRegen 1.5, hpRegenPerLevel 0.14, resource max 200, baseDamage 66, damagePerLevel 3.4, armor 36 / 4.5, MR 32 / 2.05, move speed 345, attack range 125, attackSpeed 0.651, attackSpeedRatio 0.651, attackSpeedPerLevel 3.0, mAttackDelayCastOffsetPercent -0.1046875, selectionRadius 102.78, pathfindingCollisionRadius 35. — [CommunityDragon](https://raw.communitydragon.org/latest/game/data/characters/leesin/leesin.bin.json)
- Wiki infobox: HP 645 (+108), energy 200, HP5 7.5 (+0.7), energy regen 50, armor 36 (+4.5), AD 66 (+3.4), MR 32 (+2.05), AS 0.651, bonus AS +3%, windup 19.531%, range 125, MS 345, gameplay radius 65, selection radius 103, pathing radius 35. — [LoL Wiki](https://wiki.leagueoflegends.com/en-us/Lee_Sin)
- Riot's patch 26.12 notes list "AD Growth: 3.7 ⇒ 3.4". This confirms 3.4 is the current growth and that Data Dragon's 0 is wrong. — [Riot Patch 26.12 Notes](https://leagueoflegends.com/en-us/news/game-updates/league-of-legends-patch-26-12-notes) (per search summary; also [Blitz](https://blitz.gg/lol/articles/lol-patch-26-12-notes))

### Inferences
- Use AD growth 3.4. Data Dragon's `attackdamageperlevel: 0` disagrees with the live game bin, the wiki and Riot's patch notes, so it is almost certainly a Data Dragon export error.
- Riot's standard stat growth formula (general knowledge, not checked in this session): stat(level) = base + growth × (level − 1) × (0.7025 + 0.0175 × (level − 1)). It applies to HP, HP regen, AD, armor, MR and bonus AS%. Total AS = 0.651 + 0.651 × (bonusAS%), where bonusAS% includes level growth.
- Windup is 19.531%, so in a game engine the attack's damage point is about 19.5% of the attack cycle time.

### Gaps
- No source names the CDragon field `{c4ab3550}` = 10.0 in the resource slot. Reading it as energy regen per second (50 per 5 s) is an inference, but Data Dragon and the wiki state 50 per 5 s directly.
- Gameplay radius 65 comes only from the wiki (and the absence of an override in the bin). No explicit field confirms it.

## Passive: Flurry

### Takeaway
After Lee Sin casts any ability, his next 2 basic attacks within 3 s gain 40% bonus attack speed. The 1st attack restores 20/30/40 energy and the 2nd restores 10/15/20, with the tiers at champion levels 1/7/13. There is no other level scaling. The AS bonus is a flat 40% at all levels.

### Cited Findings
- Bin data values: `PassiveAS` = 40 (flat at all ranks) and `FirstHitEnergyMult` = 2.0. — [CommunityDragon](https://raw.communitydragon.org/latest/game/data/characters/leesin/leesin.bin.json)
- Bin calculation `EnergyReturn` (energy from the 2nd hit): level 1 value 10, +5 at level 7 and +5 at level 13, so 10/15/20. `TTFirstHitEnergy` = EnergyReturn × FirstHitEnergyMult (2), so 20/30/40. — [CommunityDragon](https://raw.communitydragon.org/latest/game/data/characters/leesin/leesin.bin.json)
- Live tooltip (`spell_leesinpassive_tooltip`): "Lee Sin's Abilities grant him @PassiveAS@% Attack Speed for two Attacks. The first Attack restores @TTFirstHitEnergy@ Energy and the second restores @EnergyReturn@ Energy." — [CommunityDragon string table](https://raw.communitydragon.org/latest/game/en_us/data/menu/en_us/lol.stringtable.json)
- Buff tooltip (`game_buff_tooltip_blindmonkflurry`): "Lee Sin has increased Attack Speed and his attacks restore [TTFirstHitEnergy]/[EnergyReturn] energy." — [CommunityDragon string table](https://raw.communitydragon.org/latest/game/en_us/data/menu/en_us/lol.stringtable.json)
- Data Dragon summary: "After Lee Sin uses an ability, his next 2 basic attacks gain Attack Speed and return Energy." — [Data Dragon](https://ddragon.leagueoflegends.com/cdn/16.24.1/data/en_US/champion/LeeSin.json)
- Wiki: after casting an ability, his next two basic attacks within **3 seconds** gain 40% bonus AS. The 1st restores 20/30/40 energy (by level) and the 2nd restores 10/15/20. The wiki also keeps an older phrasing, "within a short time". — [LoL Wiki](https://wiki.leagueoflegends.com/en-us/Lee_Sin)
- Mode overrides in the bin, not Summoner's Rift: in the "Kiwi" mode (believed to be ARAM Mayhem, not verified), PassiveAS is 50 and EnergyReturn starts at 15 (15/20/25, first hit 30/40/50). A "Jade" variant tooltip uses @TotalHits@/@EnergyPerHit@ wording. Ignore both for standard values. — [CommunityDragon](https://raw.communitydragon.org/latest/game/data/characters/leesin/leesin.bin.json); [string table](https://raw.communitydragon.org/latest/game/en_us/data/menu/en_us/lol.stringtable.json)

### Inferences
- Implementation: on any ability cast (including second casts Q2/W2/E2, since each is a cast), set flurryStacks = 2 and the timer to 3 s, and grant +40% bonus AS while stacks > 0. On each basic attack hit, restore 2 × base energy if stacks == 2, else base energy, then decrement stacks. Base energy is 10 at levels 1–6, 15 at levels 7–12 and 20 at levels 13–18. Clear the buff when the timer expires.
- The tooltips put no condition on the target type of the energy return (champion vs minion), so treat it as working on any basic attack target.
- Nothing in the data shows stacking beyond 2. Re-casting most likely refreshes the buff to 2 attacks and a fresh 3 s. This follows from the buff's design, but no source checked here states it explicitly.

### Gaps
- The 3 s duration comes only from the wiki. It is not a data value in the bin (it is likely hard-coded in the script). No source checked confirms the refresh-on-recast behavior or whether attacks on structures or wards trigger energy return. The wiki page says "No additional details".

## Patch changes to stats or passive, 2024 → 26.24

### Takeaway
No passive (Flurry) changes since 2024. Base stat changes: HP growth 105→108 (14.13), base AD 66→69 (14.20) and back to 66 (25.14), armor growth 4.9→4.5 (25.19), AD growth 3.7→3.4 (26.12). The wiki's patch history ends at V26.21 (ability-only changes), so nothing in 26.22–26.24 touched him there, and the 26.24 game data matches the post-26.12 numbers.

### Cited Findings
Stat and passive-relevant entries from the wiki patch history (summarized from the page):
- V14.13: health growth 105 → 108. (Older value 105.) — [Wiki Patch history](https://wiki.leagueoflegends.com/en-us/Lee_Sin/Patch_history)
- V14.20: base AD 66 → 69. — [Wiki Patch history](https://wiki.leagueoflegends.com/en-us/Lee_Sin/Patch_history)
- V25.14: base AD 69 → 66. — [Wiki Patch history](https://wiki.leagueoflegends.com/en-us/Lee_Sin/Patch_history)
- V25.19: armor growth 4.9 → 4.5. — [Wiki Patch history](https://wiki.leagueoflegends.com/en-us/Lee_Sin/Patch_history)
- V26.12: AD growth 3.7 → 3.4. — [Wiki Patch history](https://wiki.leagueoflegends.com/en-us/Lee_Sin/Patch_history); [Riot 26.12 notes](https://leagueoflegends.com/en-us/news/game-updates/league-of-legends-patch-26-12-notes)
- No changes to Flurry, base HP, base armor, AS, energy, energy regen, windup or move speed in 2024–2026 entries. — [Wiki Patch history](https://wiki.leagueoflegends.com/en-us/Lee_Sin/Patch_history)
- Ability-only changes in the period (for context; another researcher covers abilities): V14.9 rework (ASU), V14.13 W shield, V25.12 E, V25.19 Q, V26.04 W omnivamp, V26.05 Q, V26.10 W/E/R, V26.12 Q, V26.21 W cooldown 7→8 s and R base damage 175/400/625 → 150/350/550. — [Wiki Patch history](https://wiki.leagueoflegends.com/en-us/Lee_Sin/Patch_history)

### Inferences
- Older values not to use: AD 69 (14.20–25.13), AD growth 3.7 (before 26.12), armor growth 4.9 (before 25.19), HP growth 105 (before 14.13).
- The 26.24 game data (CDragon 16.24) matches all post-change values, so no unlisted stat change happened after 26.21.

### Gaps
- The patch history was read through a summarizing fetch of the wiki, not line by line, and the last ~22k characters of the page (older history) were not read. Only the 26.12 change was cross-checked against Riot's own notes (via search result summary).
