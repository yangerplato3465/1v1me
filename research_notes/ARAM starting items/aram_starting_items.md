# ARAM (Howling Abyss) starting items: Guardian's items

Researched 2026-12-28 against live patch **16.24** (Riot's "26.24"; Data Dragon `16.24.1`, CommunityDragon `latest` = `16.24.8469498`).

## TL;DR

- All four ARAM-exclusive Guardian's starters **still exist** and are unchanged since patch 14.12 (mid-2024). None were added or removed in 2025–2026.
- Each costs **950 gold**, sells for **665** (70%), has **+150 Health**, and is **"Unique: Starter"**. Item group `GuardianItems` has `mMaxGroupOwnable: 1`, so you can own **only one Guardian item**.
- **ARAM starting gold: 1400**, starting level 3, passive gold 60 per 10 s from 1:00. 1400 buys one Guardian item (950) plus 450 of change.
- There is **no upgrade or "Legendary" behaviour anymore**. The "Legendary: This item counts as a Legendary item" passive was removed in **14.12**.

## Item table (current, ARAM / map 12)

| Item (ID) | Cost / sell | Stats | Passive(s), exact |
|---|---|---|---|
| **Guardian's Blade** (3177) | 950 / 665 | +30 Attack Damage, +150 Health, +15 Ability Haste | none |
| **Guardian's Hammer** (3184) | 950 / 665 | +25 Attack Damage, +150 Health, +5% Life Steal | none |
| **Guardian's Orb** (3112) | 950 / 665 | +50 Ability Power, +150 Health | **Recovery:** restores 10 Mana every 5 s (`flatMPRegenMod` 2.0/s). If the champion can't gain mana, restores 15 Health every 5 s instead (`mEffectAmount` 3.0/s). |
| **Guardian's Horn** (2051) | 950 / 665 | +150 Health (+ the Recovery regen below, stored as `FlatHPRegenMod` 4/s) | **Recovery:** restores 20 Health every 5 s. **Undaunted:** blocks 15 damage from champion attacks and spells. Damage over time is blocked at 25% effectiveness (3.75). The block is applied to pre-mitigation damage. |

Not in any of the four: mana, attack speed, armor, magic resist, omnivamp, move speed, crit, or lethality.

All four share these properties:
- Limit: "Limited to 1 Guardian item" (`Items/ItemGroups/GuardianItems`, `mMaxGroupOwnable: 1`). The shop subtitle reads "Unique: Starter".
- No build path in either direction (`from: []`, `to: []`), so they can't be upgraded.
- Doran's items are in a separate group (`DoransItems`, max 1). Data Dragon also marks Doran's items as available on map 12, so going by the data, a Guardian item and a Doran's item are not mutually exclusive.
- Gold efficiency: the wiki puts Guardian's Blade at about 231.6% (2200 gold of stats for 950). The others are similarly far above 100%, which is why every ARAM player buys one.

### Wiki notes
- Guardian's Orb: the wiki says Recovery does **not** heal mana users even when their mana is full. The health part applies only to manaless champions.
- Guardian's Horn: the Undaunted block against DoT is 15 × 0.25 = 3.75.

## Change history (2023–2026), checked against Data Dragon diffs and wiki patch history

| Patch | Change |
|---|---|
| 12.16 | Orb AP 40 → 50. Hammer life steal 10% → 7%. |
| 13.x | Items had the "Legendary: counts as a Legendary item" passive. |
| **14.11** (2024) | **Hammer life steal 7% → 5%** (undocumented; confirmed in the Data Dragon 14.10 → 14.11 diff). |
| **14.12** (2024) | **Legendary passive removed** from all four (undocumented). Tooltips were updated in 14.14. |
| 14.19 (2024) | Tooltip-only: Orb and Horn tooltips started showing exact numbers ("10 Mana", "15 Health", "20 Health", "Blocks 15 damage"). Values did not change. |
| 16.1 (2026) | Data Dragon started flagging all four as available on map 11 as well as map 12. **No stat change.** This is probably a data artifact or for a mode that runs on the SR map. The wiki still lists them as ARAM + Arena (+ Swiftplay enabled). |
| 25.S1.1 – 26.23 | The wiki's ARAM/Patch history has **no entries** for Guardian items or starting gold. Stats are identical in Data Dragon 15.1, 15.24, 16.1, 16.12 and 16.24. |

ARAM: Mayhem (augment variant, separate queue since 25.21) uses the same shop and starts at level 3. In early 2026 (26.3), its progression track briefly gave **+300 starting gold** at track level 4. A Feb 5, 2026 hotfix replaced that with a Golden Reroll. Standard starting gold stays 1400.

## Other variants (not standard ARAM, so don't use them for ARAM)

| ID | Name | Where | Stats |
|---|---|---|---|
| 223177 | Guardian's Blade (Arena) | Arena | 500g, 25 AD, 250 HP, 15 AH |
| 223184 | Guardian's Hammer (Arena) | Arena | 500g, 25 AD, 35% AS, 5% LS |
| 223112 | Guardian's Orb (Arena) | Arena | 500g, 55 AP, 25 AH; Recovery 10 mana / 15 HP per 5 s |
| 222051 | Guardian's Horn (Arena) | Arena | 500g, 300 HP; Recovery 20 HP/5 s; Undaunted blocks 12 |
| 223185 | Guardian's Dirk | Arena | 500g, 25 AD, 11 Lethality, 10 AH, Power Flower passive |
| 2049 | Guardian's Amulet | no live map (game data only; `RestrictedBuffName: HeroPassive`, last major change 13.16) | 500g, 20 AP, 20 AH, 15% heal/shield power; Recovery 10 mana / 3 HP per 5 s |
| 2050 | Guardian's Shroud | no live map (game data only) | 500g, 300 HP, 35 AP, 15 AH |

Their Data Dragon map flags are all false, and the IDs belong to the `GuardianItems` group too. They are listed here only so they don't get mistaken for ARAM items.

## Other ARAM-relevant start items (map 12, from Data Dragon 16.24.1)

Players do start with these when they don't take a Guardian item, or alongside one with the leftover 450 gold:
- Doran's Blade 450: 10 AD, 80 HP, 2.5% omnivamp
- Doran's Ring 400: 18 AP, 90 HP, mana restore passive
- Doran's Shield 450: 110 HP
- Doran's Helm 450: 150 HP, 8 armor, 8 MR
- Doran's Bow 400: 7 AD, 15% AS, 1.5% omnivamp
- Tear of the Goddess 400: 240 mana
- Health Potion 50
- Elixirs (500)

ARAM-exclusive non-starter items: Cappa Juice, Lifeline / Spectral Cutlass ("Soul Anchor" group, 25.13), and Poro-Snax (trinket slot).

## Source disagreements
- **Map 11 flag:** Data Dragon 16.x says the Guardian items are on map 11 (Summoner's Rift). The wiki says ARAM + Arena only. Arena uses its own 22xxxx IDs. Treat the map-11 flag as noise.
- **Horn regen:** Data Dragon gives `FlatHPRegenMod: 4` (per second). The tooltip shows it as the "Recovery" passive, 20 HP per 5 s, rather than as a stat line. The wiki shows it as "+20 HP regen per 5 s". These are the same value.
- **Orb mana regen:** Data Dragon `stats` leaves it out. CommunityDragon has `flatMPRegenMod: 2.0` (10 per 5 s). The tooltip shows it as the Recovery passive.
- **Wiki staleness:** the Guardian item pages were last edited in Nov 2024 / Mar 2025. The 16.24 game data matches them exactly.

## Sources
- Data Dragon items, 16.24.1 (plus diffs against 13.1.1 to 16.12.1): https://ddragon.leagueoflegends.com/cdn/16.24.1/data/en_US/item.json
- CommunityDragon game data (16.24): https://raw.communitydragon.org/latest/plugins/rcp-be-lol-game-data/global/default/v1/items.json
- CommunityDragon item bin (stat fields, item groups, effect amounts): https://raw.communitydragon.org/latest/game/items.cdtb.bin.json
- CommunityDragon string table ("Unique: Starter"): https://raw.communitydragon.org/latest/game/en_us/data/menu/en_us/lol.stringtable.json
- Wiki: https://wiki.leagueoflegends.com/en-us/Guardian%27s_Blade, /Guardian%27s_Hammer, /Guardian%27s_Orb, /Guardian%27s_Horn
- Wiki ARAM (starting gold 1400, level 3, 60 gold / 10 s): https://wiki.leagueoflegends.com/en-us/ARAM
- Wiki ARAM patch history: https://wiki.leagueoflegends.com/en-us/ARAM/Patch_history
- Patch 26.3 notes (Mayhem +300 starting gold track reward, later hotfixed): https://www.leagueoflegends.com/en-us/news/game-updates/patch-26-3-notes/
