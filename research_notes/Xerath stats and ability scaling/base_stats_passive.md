# Xerath: Base Stats and Passive (Mana Surge), live patch 26.24 (Dec 2026)

Primary sources: CommunityDragon game data `latest` = build **16.24.8469498 (releases-16-24)**, i.e. live patch 26.24, file last modified 16 Dec 2026 ([CDragon xerath.bin.json](https://raw.communitydragon.org/latest/game/data/characters/xerath/xerath.bin.json), [CDragon content-metadata](https://raw.communitydragon.org/latest/content-metadata.json)); Data Dragon 16.24.1 ([DDragon Xerath.json](https://ddragon.leagueoflegends.com/cdn/16.24.1/data/en_US/champion/Xerath.json)); [LoL Wiki Xerath](https://wiki.leagueoflegends.com/en-us/Xerath); [LoL Wiki Xerath patch history](https://wiki.leagueoflegends.com/en-us/Xerath/Patch_history); tooltip strings from [CDragon en_us stringtable](https://raw.communitydragon.org/latest/game/en_us/data/menu/en_us/lol.stringtable.json).

## Base stats and per-level growth

### Takeaway
Xerath is a fragile, 525-range artillery mage: 575 HP (+106), 400 mana (+22), 55 AD (+3), 22 armor (+4.7), 30 MR (+1.3), 0.658 base AS, 0.625 AS ratio, +1.36% bonus AS per level, 20% windup, 2000-speed attack missile, 340 move speed. The game files, Data Dragon and the wiki agree on all values except one: Data Dragon lists AD per level as 0, while the game files and wiki say 3.

### Cited Findings
Paste-ready table. Values are from the live 26.24 game files and match the wiki unless noted.

| Stat | Base | Per level | Notes / source |
|---|---|---|---|
| Health | 575 | +106 | [CDragon](https://raw.communitydragon.org/latest/game/data/characters/xerath/xerath.bin.json), [DDragon](https://ddragon.leagueoflegends.com/cdn/16.24.1/data/en_US/champion/Xerath.json), [Wiki](https://wiki.leagueoflegends.com/en-us/Xerath) |
| Health regen (per 5s) | 5.5 | +0.55 | bin stores per-second values 1.1 / 0.11; DDragon and the wiki use per-5s values 5.5 / 0.55 |
| Mana | 400 | +22 | CDragon, DDragon, Wiki |
| Mana regen (per 5s) | 6.85 | +0.8 | bin per-second 1.37 / 0.16 |
| Attack damage | 55 | +3 | CDragon `damagePerLevel` = 3.0 and Wiki = +3. **DDragon 16.24.1 says `attackdamageperlevel: 0`**, which is probably a DDragon data error |
| Armor | 22 | +4.7 | |
| Magic resist | 30 | +1.3 | |
| Base attack speed | 0.658 | n/a | |
| Attack speed ratio | 0.625 | n/a | CDragon `attackSpeedRatio` = 0.625; Wiki |
| Bonus attack speed per level | n/a | +1.36% | |
| Attack windup | 20% | n/a | Wiki gives 20%. In the bin, `mAttackDelayCastOffsetPercent` = -0.1, so 0.3 - 0.1 = 0.20 (default 30% windup minus 0.1). `mAttackDelayCastOffsetPercentAttackSpeedRatio` = 1.0 |
| Attack range | 525 | n/a | CDragon `attackRangeModifiable` = 525 |
| Basic attack missile speed | 2000 | n/a | CDragon XerathBasicAttack `missileSpeed` = 2000 (both attack animations, BasicAttack and BasicAttack2, 50/50 chance) |
| Basic attack spell castRange | 625 | n/a | internal spell value, not the champion's attack range (525). Do not use it as the range |
| Move speed | 340 | n/a | |
| Gameplay radius | 65 | n/a | Wiki only (the default champion value); not found in the bin record |
| Selection radius | 120 | n/a | CDragon `selectionRadius` = 120 (raised from ~88.89 in V14.9) |
| Pathing radius | 35 | n/a | CDragon `pathfindingCollisionRadius` = 35 |
| Selection height | ~303 | n/a | CDragon 302.78 |
| Acquisition range | 600 | n/a | CDragon |
| Crit damage | 200% | n/a | CDragon `critDamageMultiplier` = 2.0 |
| Resource | Mana | n/a | |

- Basic attack hit-time data: `castFrame` 10, `spellCastTime` 0.4327 s, and the missile launches from the r_uparm / l_uparm bones — [CDragon](https://raw.communitydragon.org/latest/game/data/characters/xerath/xerath.bin.json)

### Inferences
- Standard LoL stat-growth formula (useful for implementation): stat(L) = base + growth × (L−1) × (0.7025 + 0.0175 × (L−1)). Bonus AS uses the same curve, and total AS = 0.658 + 0.625 × (bonusAS%). (This is the general LoL formula from my own knowledge; it is not cited from a Xerath-specific page.)
- If the target game uses rounded per-second regen, use HP regen 1.1/s (+0.11/s per level) and mana regen 1.37/s (+0.16/s per level).

### Gaps
- Gameplay radius (65) comes from the wiki only; I did not find it in the bin's CharacterRecord.
- The cause of the DDragon AD-per-level = 0 value is unconfirmed. I treat CDragon/Wiki (+3) as authoritative.

## Passive: Mana Surge

### Takeaway
Every **16 s** (static cooldown), Xerath's next basic attack restores mana on hit: **30→195** by level against minions, monsters and structures, and **doubled (60→390) against champions**. Each unit Xerath kills cuts the cooldown by **3.5 s** (since V25.08). Basic attacks themselves do **not** reduce the cooldown, and the passive deals **no bonus damage**.

### Cited Findings
- Live tooltip: "Every 16 seconds Xerath's next Attack against a champion restores @ChampionManaRestoreTT@ Mana. It restores @MinionManaRestoreTT@ Mana if attacking minions, jungle monsters or structures. Whenever Xerath kills a unit, this cooldown is reduced by @CooldownKillRefund@ seconds." — [CDragon stringtable](https://raw.communitydragon.org/latest/game/en_us/data/menu/en_us/lol.stringtable.json)
- `CooldownKillRefund` = 3.5 at all ranks — [CDragon bin, XerathAscended2](https://raw.communitydragon.org/latest/game/data/characters/xerath/xerath.bin.json)
- `MinionManaRestoreTT` is a breakpoint-by-champion-level formula: level 1 = 30, +3 per level at first, then +6 per level from level 4, +9 from level 7, +12 from level 11, +15 from level 16. `ChampionManaRestoreTT` = MinionManaRestoreTT × 2.0 — [CDragon bin](https://raw.communitydragon.org/latest/game/data/characters/xerath/xerath.bin.json)
- The wiki gives the same summary: 16 s static cooldown, 30–195 mana (60–390 vs champions), 3.5 s refund per kill, no bonus damage listed — [Wiki](https://wiki.leagueoflegends.com/en-us/Xerath)
- Wiki interaction notes: the passive does not trigger if the restore would overflow maximum mana (it is held until mana is missing). It triggers if the attack is blocked, but not if the attack misses to blind. It triggers on structures — [Wiki](https://wiki.leagueoflegends.com/en-us/Xerath)
- Mana-restore table by level (computed from the bin breakpoints; level 18 = 195 matches the wiki):

| Level | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12 | 13 | 14 | 15 | 16 | 17 | 18 |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| vs minion/monster/structure | 30 | 33 | 36 | 42 | 48 | 54 | 63 | 72 | 81 | 90 | 102 | 114 | 126 | 138 | 150 | 165 | 180 | 195 |
| vs champion (×2) | 60 | 66 | 72 | 84 | 96 | 108 | 126 | 144 | 162 | 180 | 204 | 228 | 252 | 276 | 300 | 330 | 360 | 390 |

Paste-ready sketch:
```
passive: { name: "Mana Surge", cooldown: 16, killCdRefund: 3.5,
  manaRestore: [30,33,36,42,48,54,63,72,81,90,102,114,126,138,150,165,180,195],
  championMultiplier: 2, bonusDamage: 0, holdIfManaFull: true }
```

### Inferences
- "Static cooldown" means ability haste does not shorten it. Only kills do.
- In a 1v1 game with no minions, the kill refund rarely matters. The passive effectively becomes "every 16 s, an auto on the enemy champion restores 60–390 mana."

### Gaps
- Whether the cooldown starts when the empowered attack is consumed (assumed) or on a fixed timer is not stated explicitly in the data. The buff "XerathAscended2OnHit" is applied when the cooldown is ready, which suggests the cooldown starts on consumption.

## Recent patch changes (2024–2026)

### Takeaway
Since 2024, the only stat change is base HP 596→575 (V26.17). The selection radius went to 120 (V14.9). The passive's kill refund went 2.5→3.5 s (V25.08). Everything else (mana, AD, resists, AS, windup, range, MS) has been unchanged since the 2023 mini-rework.

### Cited Findings
- V26.17: base health reduced to 575 from 596. Arcanopulse base damage 75/115/155/195/235 → 70/110/150/190/230 — [Wiki patch history](https://wiki.leagueoflegends.com/en-us/Xerath/Patch_history)
- V25.08: Mana Surge kill cooldown reduction 2.5 → 3.5 s. Q base damage raised back to 75–235 — [Wiki patch history](https://wiki.leagueoflegends.com/en-us/Xerath/Patch_history)
- V25.07: Q AP ratio 85% → 90%. W base damage lowered and AP ratios raised. E base damage 80–200 → 70–190. R base damage 180/230/280 → 170/220/270 and AP ratio 40% → 45% — [Wiki patch history](https://wiki.leagueoflegends.com/en-us/Xerath/Patch_history) (ability details are outside this note's scope; check them in the ability notes)
- V14.9: selection radius ~88.89 → 120 — [Wiki patch history](https://wiki.leagueoflegends.com/en-us/Xerath/Patch_history)
- Older context: V13.22 base AS 0.625 → 0.658 and windup ~25.07% → 20%. V13.17 mana regen 8 → 6.85 and passive refund 2 → 2.5. V13.14 base mana 459 → 400 and passive cooldown 12 → 16 s, with the kill refund added and the passive now working on structures — [Wiki](https://wiki.leagueoflegends.com/en-us/Xerath)

### Inferences
- The CDragon 26.24 values (575 HP, 3.5 s refund) confirm that no later patch reverted these changes as of 16 Dec 2026.

### Gaps
- The wiki patch-history fetch summarized the entries rather than quoting them verbatim. Exact wording of Riot's patch notes was not checked.
