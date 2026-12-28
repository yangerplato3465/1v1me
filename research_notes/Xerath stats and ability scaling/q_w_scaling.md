# Xerath Q (Arcanopulse) and W (Eye of Destruction): per-rank values and mechanics (live as of late 2026, ~26.24)

## Q Arcanopulse: damage, ratio, cost, cooldown

### Takeaway
Live Q: 70/110/150/190/230 (+90% AP) magic damage, 80/90/100/110/120 mana, 9/8/7/6/5s cooldown. The 26.17 nerf (Aug 2026) is the last Q change I found. Nothing for Xerath turned up in the 26.20 or 26.24 notes I could see.

### Cited Findings
- Damage 70/110/150/190/230 (+90% AP) magic. Mana 80/90/100/110/120. Cooldown 9/8/7/6/5s. — [LoL Wiki: Xerath](https://wiki.leagueoflegends.com/en-us/Xerath)
- The game data agrees. In CommunityDragon `XerathArcanopulseChargeUp`, BaseDamage at ranks 1-5 is 70/110/150/190/230 (index 0 holds a placeholder 30), the AP coefficient is 0.9, cooldownTime at ranks 1-5 is 9/8/7/6/5 and mana is 80-120. — [CommunityDragon xerath.bin.json](https://raw.communitydragon.org/latest/game/data/characters/xerath/xerath.bin.json)
- Patch 26.17: Q damage 75/115/155/195/235 to 70/110/150/190/230 (+90% AP), base Health 596 to 575. Riot's reason: "Given his extremely high ban rate in certain regions, he's due a light nerf." — [Riot Patch 26.17 notes](https://leagueoflegends.com/en-us/news/game-updates/league-of-legends-patch-26-17-notes)
- Earlier history:
  - V25.08: Q base damage buffed to 75-235.
  - V25.07: AP ratio raised to 90% from 85%.
  - V14.9: bug fix only, no gameplay change. — [LoL Wiki: Xerath](https://wiki.leagueoflegends.com/en-us/Xerath)
- Arena values differ (base 100/140/180/220/260). Ignore them for a Summoner's Rift implementation. — [LoL Wiki](https://wiki.leagueoflegends.com/en-us/Xerath)

### Inferences
- For a faithful 1v1 implementation, use `dmg = [70,110,150,190,230][rank-1] + 0.9*AP` as magic damage, with mana and cooldown as listed.

### Gaps
- I could not fetch the full text of patches 26.18-26.24. The search excerpts for 26.20 and 26.24 showed no Xerath entry, and the wiki's patch history lists nothing after 26.17. "No change since 26.17" is therefore the most recent verified state, not a confirmed one.

## Q Arcanopulse: charge, release and beam mechanics

### Takeaway
On first press, Xerath starts charging. Range grows from 700 to 1450 over about 1.5s (the onset is randomly delayed 0-0.25s). He slows himself 0% to 40% as it charges, and he can hold it for up to 3s. While charging he can move but cannot attack or cast. On release he is locked out for 0.528s, then a 145-wide line beam hits instantly. If it times out or is interrupted, half the mana is refunded.

### Cited Findings
- Range is 700 to 1450 depending on channel time, and the hitbox starts at 0 from Xerath's center. Width is 145. — [LoL Wiki: Xerath](https://wiki.leagueoflegends.com/en-us/Xerath)
- Self-slow ramps 0% to 40% with channel time and lasts up to 3 seconds. The slow and the first range increase start at a random 0-0.25s. Maximum slow and range take 1.5-1.75s. — [LoL Wiki: Xerath](https://wiki.leagueoflegends.com/en-us/Xerath); [LoL Wiki: Xerath/Abilities](https://wiki.leagueoflegends.com/en-us/Xerath/Abilities)
- While charging, Xerath can't attack or use abilities but can move. Items are partly usable, and consumables are disabled except trinkets. — [LoL Wiki: Xerath/Abilities](https://wiki.leagueoflegends.com/en-us/Xerath/Abilities)
- On recast, Xerath "becomes unable to act for 0.528 seconds" before the beam fires. He can't move, attack or cast during this lockout. If he dies in that window, the beam doesn't fire (listed as a bug). — [LoL Wiki: Xerath/Abilities](https://wiki.leagueoflegends.com/en-us/Xerath/Abilities)
- If the charge is interrupted or ends without a recast, it cancels and refunds half the mana: 40/45/50/55/60. — [LoL Wiki: Xerath](https://wiki.leagueoflegends.com/en-us/Xerath)
- Raw game data (CommunityDragon):
  - Charge spell values:
    - ChargeTime = 4
    - mChannelDuration = 3
    - RectangleWidth = 145
    - ManaRefundFail = 0.5
    - StartingSelfSlow = -0.2
    - RampingSlow = 0.1
    - StartRangePercent = 0.5
    - RangeGrowthMult = 1.5
  - The targeter grows from overrideBaseRange 700 to rangeGrowthMax 1400 over rangeGrowthDuration 1.5s.
  - The release spell `XerathArcanopulse2` has mCastTime 0.5 and missileSpeed 3000, and it can't be cancelled while channeling. — [CommunityDragon xerath.bin.json](https://raw.communitydragon.org/latest/game/data/characters/xerath/xerath.bin.json)

### Inferences
- Implementation suggestion:
  - Hold Q to charge, for up to 3s.
  - Range: `700 + 750 * clamp((t - 0)/1.5, 0, 1)`. You can drop the random 0-0.25 onset, or add a fixed 0.1s.
  - Self-slow: `40% * clamp(t/1.5, 0, 1)`.
  - Block auto attacks and other spells while charging.
  - On release: lock Xerath for 0.528s, then deal instant damage along a rectangle 145 wide, from Xerath's position to the current range.
  - At 3s with no release: cancel, refund 50% mana, and start the cooldown. The wiki doesn't confirm the cooldown part.
- The raw-data slow fields (StartingSelfSlow -0.2, RampingSlow 0.1) don't map obviously onto the wiki's "0% to 40%". Their exact meaning is unclear, so use the wiki's 0-40% ramp as the player-facing behaviour.
- The 0.528s lockout (wiki) and mCastTime 0.5 (data) are close. 0.5-0.53s is a safe value.

### Gaps
- Whether the cooldown starts on the first press or on release. The wiki doesn't say. In practice it is widely understood to start on release or cancel, but I found no source.
- Range sources conflict on the maximum:
  - The wiki says 1450.
  - The raw targeter data says 700 to 1400, plus mCastRangeGrowthMax values around 1500-1700.
  - Using 1450 is the most reliable choice.

## W Eye of Destruction: damage, center bonus, radii, range, delay, slow, cost, cooldown

### Takeaway
W is ground-targeted with 1000 range. After a short delay it blasts a 275-radius circle for 50/85/120/155/190 (+65% AP). Enemies in the 125-radius center take 66.7% more damage, so 1.667x. All targets hit are slowed 25% for 2.5s. Center targets are slowed 60/65/70/75/80%, decaying to 25% over the duration. Cooldown is 14/13/12/11/10s and mana 80/90/100/110/120.

### Cited Findings
- Damage 50/85/120/155/190 (+65% AP). Center damage 83.35/141.695/200.04/258.385/316.73 (+108.355% AP), which is 66.7% more damage. — [LoL Wiki: Xerath](https://wiki.leagueoflegends.com/en-us/Xerath)
- Target range 1000. Effect radius 275 (outer), 125 (center), 250 (sight). — [LoL Wiki: Xerath](https://wiki.leagueoflegends.com/en-us/Xerath)
- Slow is 25% for 2.5s. The center slow of 60/65/70/75/80% decays to 25% over the duration. — [LoL Wiki: Xerath](https://wiki.leagueoflegends.com/en-us/Xerath)
- Cooldown 14/13/12/11/10s. Mana 80/90/100/110/120. — [LoL Wiki: Xerath](https://wiki.leagueoflegends.com/en-us/Xerath)
- The wiki lists a cast time of 0.25s, but its description says the blast strikes "after 0.528 seconds" and doesn't reconcile the two. — [LoL Wiki: Xerath](https://wiki.leagueoflegends.com/en-us/Xerath)
- Raw game data (`XerathArcaneBarrage2`):
  - BaseDamage at ranks 1-5 is 50/85/120/155/190.
  - SweetSpotMultiplier = 1.667, SlowAmount = 0.25.
  - SweetSpotSlowAmount at ranks 1-5 is 0.6/0.65/0.7/0.75/0.8.
  - MultiplicativeSlowDecayRate = 0.8, SlowDuration = 2.5, DamageDelay = 0.5.
  - spellCastTime = 0.25, castRange = 1000, AP coefficient 0.65.
  - cooldownTime at ranks 1-5 is 14/13/12/11/10.
  - Targeter radius 250. castRadius 100, castRadiusSecondary 250. — [CommunityDragon xerath.bin.json](https://raw.communitydragon.org/latest/game/data/characters/xerath/xerath.bin.json)
- V25.07 changes:
  - W base damage cut to 50-190 from 60-200.
  - AP ratio 60% to 65%.
  - Center AP ratio raised to 108.355% from 100.02%. — [LoL Wiki: Xerath](https://wiki.leagueoflegends.com/en-us/Xerath)
- V14.9: bug fix to make the vision bubble inside terrain consistent. No W number changes appear in 26.x on the wiki. — [LoL Wiki: Xerath](https://wiki.leagueoflegends.com/en-us/Xerath)
- If Xerath dies during the 0.25s cast time, W doesn't fire. — [LoL Wiki: Xerath/Abilities](https://wiki.leagueoflegends.com/en-us/Xerath/Abilities)

### Inferences
- Implementation suggestion:
  - Timing: a 0.25s cast animation, during which Xerath is rooted. The blast then lands 0.5s after the cast completes, about 0.53-0.75s after the button press. The total is roughly 0.75s if the delays stack and about 0.53s if they don't. Use 0.5s after the cast with a visible ground telegraph.
  - Outer radius 275, center radius 125.
  - Damage: `base[rank] + 0.65*AP`. Multiply by 1.667 for targets in the center.
  - Slow: 25% for 2.5s. Center targets start at 60-80% and decay toward 25%. A linear decay over 2.5s is a reasonable approximation.
- The raw data's radii (100 and 250) differ from the wiki's 125/275. The wiki values probably include target hitbox or gameplay radius. For point-vs-circle checks without hitboxes, 100/250 is the raw centre radius and 125/275 the effective radius.

### Gaps
- The exact formula for "MultiplicativeSlowDecayRate 0.8" was not documented in the sources I found. I couldn't confirm whether the decay is linear or multiplicative.
- I could not verify the exact strike delay. The wiki gives 0.25 cast and also "after 0.528 seconds". The data shows DamageDelay 0.5 plus a 0.25 cast time.
