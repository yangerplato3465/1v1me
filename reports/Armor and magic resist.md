# How League handles armor and magic resist, and what this game uses

Checked on 2026-12-30 against the live patch (26.24, internal build 16.24). Champion and minion numbers come from the game's own data files (CommunityDragon); the rules come from the LoL wiki and Riot's patch notes.

## The formula

Armor reduces physical damage and magic resist reduces magic damage, with the same formula. Nothing reduces true damage.

- At 0 or more: damage taken = damage × 100 / (100 + resist). Each point adds 1% effective health.
- Below 0: damage taken = damage × (2 − 100 / (100 − resist)), which approaches double.

| Resist | 0 | 25 | 33 | 50 | 60 | 100 | 200 |
|---|---|---|---|---|---|---|---|
| Damage that gets through | 100% | 80% | 75% | 67% | 62.5% | 50% | 33% |

## Champions

A champion's resist at level n is base + growth × (n − 1) × (0.7025 + 0.0175 × (n − 1)), the curve every other stat uses. Levels give 72% of the growth value at level 2 and 128% at level 18, for 17 times the growth in total.

| Champion | Armor | Growth | Level 6 | Level 18 | Magic resist | Growth | Level 6 | Level 18 |
|---|---|---|---|---|---|---|---|---|
| Ezreal | 24 | 4.2 | 40.6 | 95.4 | 33 | 1.1 | 37.3 | 51.7 |
| Yasuo | 32 | 4.6 | 50.2 | 110.2 | 32 | 2.05 | 40.1 | 66.9 |
| Xerath | 22 | 4.7 | 40.6 | 101.9 | 30 | 1.3 | 35.1 | 52.1 |
| Lee Sin | 36 | 4.5 | 53.8 | 112.5 | 32 | 2.05 | 40.1 | 66.9 |
| Zed | 32 | 4.7 | 50.6 | 111.9 | 29 | 2.05 | 37.1 | 63.9 |

Ezreal and Zed no longer have the usual 30 (+1.3) and 32 (+2.05) magic resist. The wiki's patch histories list both changes and match the game files.

## Minions and turrets

- **Minions** start with 0 armor and 0 magic resist. Only melee minions gain armor, 0 to 20, from the upgrades every 90 seconds. This game doesn't model upgrades, so minions stay at 0.
- **Outer turrets** have 60 of each since patch 26.1. They lose 15 per minute from 11:00, up to 60. The wiki says "10 and 15 armor and magic resistance every minute"; Riot's notes show that 10 is the drop in plate gold and 15 the drop in both resists.
- **Turret shots** ignore 30% of armor.
- **Bulwark:** each time a turret falls to 90%, 75%, 55% or 30% health, it gains 30 to 50 of each for 20 seconds, depending on how many enemy champions are near. This game uses 30, the value for one champion.

## Order of calculation

1. Changes to what the attacker deals (Exhaust's −35%). True damage is exempt.
2. Flat blocks that work before resistances (Guardian's Horn). The wiki says flat reduction doesn't work on true damage.
3. The target's resistance, after, in this order: flat reduction, percentage reduction, percentage penetration, flat penetration. Penetration can't push a resistance below 0.
4. Shields, then health. Life steal and omnivamp heal from the damage left after step 3.

Zed's Death Mark stores physical and magic damage from before step 3, never true damage, and its detonation is physical.

## Damage types

| Champion | Physical | Magic |
|---|---|---|
| Ezreal | Q | W, E, R |
| Yasuo | Q, R | E |
| Xerath | | Q, W, E, R |
| Lee Sin | Q (both parts), R | E |
| Zed | Q, E, R | Passive |

Champion, minion and turret basic attacks are physical. Ignite is true damage.

## Left out

- **Yasuo's R** makes his critical strikes ignore 60% of the target's bonus armor for 15 seconds. This game has no critical strikes.
- **Champion penetration and reduction** come only from items, runes and other champions' abilities. None of those exist here.
- **Level 19 and 20:** the wiki now lists stats up to level 20. This game stops at 18.

## Sources

- LoL wiki: [Armor](https://wiki.leagueoflegends.com/en-us/Armor), [Magic resistance](https://wiki.leagueoflegends.com/en-us/Magic_resistance), [Armor penetration](https://wiki.leagueoflegends.com/en-us/Armor_penetration), [Magic penetration](https://wiki.leagueoflegends.com/en-us/Magic_penetration), [Champion statistic](https://wiki.leagueoflegends.com/en-us/Champion_statistic), [Damage](https://wiki.leagueoflegends.com/en-us/Damage), [Damage modifier](https://wiki.leagueoflegends.com/en-us/Damage_modifier), [Turret](https://wiki.leagueoflegends.com/en-us/Turret), [Melee minion](https://wiki.leagueoflegends.com/en-us/Melee_minion), [Guardian's Horn](https://wiki.leagueoflegends.com/en-us/Guardian%27s_Horn). The wiki marks its Damage and Damage modifier pages as partly outdated.
- Riot: [Patch 26.1 notes](https://www.leagueoflegends.com/en-us/news/game-updates/patch-26-1-notes), [Patch 26.3 notes](https://www.leagueoflegends.com/en-us/news/game-updates/patch-26-3-notes).
- Game files: [CommunityDragon character data](https://raw.communitydragon.org/latest/game/data/characters/), one `.bin.json` per champion and minion.
