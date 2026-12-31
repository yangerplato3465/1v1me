# Build Renekton from patch 26.24 data

Read on 2026-12-31 from live patch 26.24 (client build 16.24). Renekton is a **melee bruiser on Fury** with 660 (+111) HP, 69 (+4.15) AD, 35 (+5.2) armor and 28 (+2.05) magic resist. No ability costs anything to cast: at 50 Fury, the next Q, W or second E spends 50 for a stronger version. Getting that spending rule right matters more than any single damage number. The values below come from the game's data file, checked against the wiki's champion module and ability data. The game's own version is `CRESCENT_MAW` in `src/sim/defs.ts`.

## Base stats

| Stat | Base | Per level |
|---|---|---|
| Health | 660 | +111 |
| Health regen (per 5 s) | 8 | +0.75 |
| Fury | 0 of 100 | — |
| Attack damage | 69 | +4.15 |
| Attack speed / ratio | 0.665 | +2.75% |
| Attack windup | 17.73% | — |
| Armor | 35 | +5.2 |
| Magic resist | 28 | +2.05 |
| Attack range | 125 | — |
| Move speed | 345 | — |
| Gameplay radius | 80 | — |

Sources: [CommunityDragon](https://raw.communitydragon.org/latest/game/data/characters/renekton/renekton.bin.json); [Data Dragon](https://ddragon.leagueoflegends.com/cdn/16.24.1/data/en_US/champion/Renekton.json); [LoL Wiki](https://wiki.leagueoflegends.com/en-us/Renekton).

- **Armor and magic resist.** On LoL's growth curve that is 56 / 36 at level 6 and 123 / 63 at 18: the highest armor of the champions in this game, with below-average magic resist.
- **Data Dragon lists his AD growth as 0.** That is an export error it shows for other champions too. The game data and the wiki both have 4.15.
- **His body is bigger than usual** (80 instead of 65), so he is easier to hit and reaches slightly further between centers.

## Passive: Fury

Each basic attack on a non-structure gives 5 Fury. Every gain is 50% larger below half health. After 12 s out of combat he loses 1 every 0.25 s ([Reign of Anger](https://wiki.leagueoflegends.com/en-us/Template:Data_Renekton/Reign_of_Anger)). A basic ability cast at 50 or more spends 50 and generates none itself; the first part of E never spends.

## Abilities

| Ability | Cooldown | Numbers (rank 1–5, or 1–3 for R) | With 50 Fury |
|---|---|---|---|
| Q | 7 s | 60–180 (+100% bonus AD) physical, 400 radius. Heals 2–6 (+2%) per enemy, 12–44 (+17% bonus AD) per champion, capped at 50–150. Fury 2.5 / 10 per hit, up to 30 | 90–270 (+140%); healing ×3; cap ×4 |
| W | 16–8 s, from the strike | Next attack within the window: 2 strikes of 5–65 (+75% AD), stun 0.75 s, 175 range, 10 extra Fury on a champion | 3 strikes, removes shields first, stun 1.5 s |
| E | 16–10 s, on cast | 450 dash, 40–160 (+90% bonus AD). A hit allows a recast within 4 s. Fury 2 / 10 per hit, up to 30 | Recast only: 70–250 (+135%) and −25–35% armor for 4 s |
| R | 120–80 s | 15 s: +300–700 health, +25 range, Q radius 480, 20 Fury then 5/s, 30–120 (+5% bonus AD, +5% AP) magic damage every 0.5 s within 375 | — |

Sources: [Cull the Meek](https://wiki.leagueoflegends.com/en-us/Template:Data_Renekton/Cull_the_Meek), [Ruthless Predator](https://wiki.leagueoflegends.com/en-us/Template:Data_Renekton/Ruthless_Predator), [Slice and Dice](https://wiki.leagueoflegends.com/en-us/Template:Data_Renekton/Slice_and_Dice), [Dominus](https://wiki.leagueoflegends.com/en-us/Template:Data_Renekton/Dominus), and the [game data](https://raw.communitydragon.org/latest/game/data/characters/renekton/renekton.bin.json).

- **Q** is instant and blocks attacks, E and R for 0.25 s afterwards.
- **W** resets the attack timer, has a windup of about 0.2 s (the wiki's estimate) and holds him in place for 0.525 s, during which Q and E are blocked. It does not go off on structures.
- **R** has a 0.25 s cast. When it ends he keeps the bonus health that still fits under his normal maximum.

## Where the sources disagree

| Value | Game data | Wiki | Used here |
|---|---|---|---|
| W's window | 6 s | 7 s | 7 s |
| E's dash speed | 750 + move speed | 760 + move speed | 750 + move speed |

## Not documented, so chosen here

The time between W's strikes (0.15 s here) isn't stated anywhere; it is set so the flurry fits inside the 0.525 s lockout. The wiki gives a maximum of 75 Fury from R over its duration, which is what 5 per second for 15 s adds up to, so no separate cap is needed. Critical strikes are left out because this game has none.
