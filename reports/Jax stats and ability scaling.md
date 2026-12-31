# Build Jax from patch 26.24 data

Read on 2026-12-31 from live patch 26.24 (client build 16.24). Jax is a **melee attacker who wins long trades**, with 650 (+103) HP, 68 (+4.25) AD, 36 (+4.2) armor and 32 (+2.05) magic resist. His passive speeds up his attacks, E makes him immune to other people's, and R turns every third attack into a heavy magic hit. The values below come from the game's data file, checked against the wiki's champion module and ability data. The game's own version is `EMBER_WARDEN` in `src/sim/defs.ts`.

## Base stats

| Stat | Base | Per level |
|---|---|---|
| Health | 650 | +103 |
| Health regen (per 5 s) | 8.5 | +0.55 |
| Mana | 339 | +52 |
| Mana regen (per 5 s) | 8.2 | +0.7 |
| Attack damage | 68 | +4.25 |
| Attack speed / ratio | 0.638 | +3.4% |
| Attack windup | 20.81% | — |
| Armor | 36 | +4.2 |
| Magic resist | 32 | +2.05 |
| Attack range | 125 | — |
| Move speed | 350 | — |
| Gameplay radius | 65 | — |

Sources: [CommunityDragon](https://raw.communitydragon.org/latest/game/data/characters/jax/jax.bin.json); [Data Dragon](https://ddragon.leagueoflegends.com/cdn/16.24.1/data/en_US/champion/Jax.json); [LoL Wiki](https://wiki.leagueoflegends.com/en-us/Jax).

- **Armor and magic resist.** On LoL's growth curve that is 53 / 40 at level 6 and 107 / 67 at 18, before R adds more.
- **Data Dragon lists his AD growth as 0**, the same export error as for other champions. The game data and the wiki have 4.25.

## Passive: stacking attack speed

Each attack gives a stack for 2.5 s, refreshed by the next, up to 8. A stack is worth 5% attack speed at level 1, rising by 1.5% every three levels to 12.5% at 16 (14% at 19, beyond this game's level cap), so 40% to 100% in full. When the time runs out the stacks go one at a time ([Relentless Assault](https://wiki.leagueoflegends.com/en-us/Template:Data_Jax/Relentless_Assault)).

## Abilities

| Ability | Cost | Cooldown | Numbers (rank 1–5, or 1–3 for R) |
|---|---|---|---|
| Q | 50 | 8–6 s | Leap to a unit within 700 (not a structure). An enemy takes 65–225 (+100% bonus AD) physical |
| W | 30 | 7–3 s, from the hit | Next attack or Q within 10 s: +50–190 (+60% AP) magic, half to structures. The attack gets +50 range |
| E | 50–90 | 17–9 s, from the strike | 2 s of dodging attacks and taking 25% less from champions' area abilities. Then 40–160 (+70% AP, +4% of the target's max health) magic within 375 and a 1 s stun; +20% per dodge, up to +100% |
| R passive | — | — | After 2 attacks within 2.5 s of each other, the next deals +75–185 (+60% AP) magic, half to structures |
| R active | 100 | 110–90 s | 100–250 (+100% AP) magic within 375. Hitting a champion gives 45–75 (+40% bonus AD) armor and 60% of that as magic resist for 8 s, and the passive then needs 1 attack instead of 2 |

Sources: [Leap Strike](https://wiki.leagueoflegends.com/en-us/Template:Data_Jax/Leap_Strike), [Empower](https://wiki.leagueoflegends.com/en-us/Template:Data_Jax/Empower), [Counter Strike](https://wiki.leagueoflegends.com/en-us/Template:Data_Jax/Counter_Strike), [Grandmaster-at-Arms](https://wiki.leagueoflegends.com/en-us/Template:Data_Jax/Grandmaster-at-Arms), and the [game data](https://raw.communitydragon.org/latest/game/data/characters/jax/jax.bin.json).

- **Q** lets him use his other abilities in the air, and he starts attacking a champion when he lands.
- **W** resets the attack timer, and the readied attack can't be cancelled.
- **E** can be ended early, but only after 1 s. It doesn't stop turret shots. It does dodge abilities that act like attacks, such as Ezreal's Q, and those count toward the bonus.
- **R** has a 0.25 s cast he can walk through. Each champion hit beyond the first adds 20–30 (+10% bonus AD) armor, which never happens in a 1v1.

## Where the sources disagree

| Value | Game data | Wiki | Used here |
|---|---|---|---|
| Time between losing stacks | 0.35 s | 0.25 s | 0.25 s |

## Not documented, so chosen here

No source gives the speed of Q's leap. This game uses 1400 units a second, which covers the full 700 in half a second; it is an estimate to tune by feel. The river fishing easter egg is left out.
