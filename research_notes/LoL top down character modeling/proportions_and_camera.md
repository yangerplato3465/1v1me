# LoL Top-Down Character Modeling: Proportion/Geometry "Cheats" and the Gameplay Camera

Overall note on evidence quality: Riot has made public statements about the general principle (the top-down camera causes foreshortening, so they exaggerate). It has published nothing I could find with specific numeric ratios (heads-tall, hand/weapon multipliers, leg shortening, lean angles) for LoL PC champions. Most "numbers" circulating online come from low-authority or AI-generated pages and could not be verified. Treat any specific ratio as a practical heuristic, not Riot doctrine.

## 1. What Riot (or ex-Riot artists) say about distorting proportions for the top-down camera

### Takeaway
Riot artists have said publicly that the top-down camera causes foreshortening, which they solve with heavy exaggeration in poses and proportions ("exaggerated comic book style proportions and poses"). Animators even break joints to get a clear silhouette. Their official readability doctrine centers on silhouette: a unique primary feature, the source of power, a size that signals role, and a readable facing direction.

### Cited Findings
- Rory Alderton (Riot senior animator, 2014 "Art of Riot" talk at AAU, as reported by an attendee): "the camera is in a top down view which presents some interesting challenges with foreshortening"; "To solve that issue a lot of exaggeration needs to be done"; poses are exaggerated "sometimes to the point of joints being broken, to get a clear silhouette"; "squash and stretch in the shoulders, hips, and spine, and impacts, are exaggerated to help sell the weight." — [Grinning-Tiger, The Art of Riot (2014)](http://www.grinning-tiger.com/posts/2014/09/28/the-art-of-riot)
- The same talk, in a second attendee writeup: "The poses are exaggerated -- sometimes to the point of joints being broken -- just to get a clear silhouette"; champions "have to look good from all angles" (unlike film, which has one camera). Note: this is the blogger's narration of the talk, not a verbatim quote, and both writeups cover the same event, so they are not independent sources. — [Tea Time Animation, The Art of Riot at AAU](http://teatimeanimation.blogspot.com/2014/09/the-art-of-riot-at-aau.html)
- Chengwei Pan and Bo Lu (Riot concept artists) at the same talk: "The style of LoL can be described as exaggerated comic book style proportions and poses", with "strong graphic shapes, and a strong understanding of color." — [Grinning-Tiger](http://www.grinning-tiger.com/posts/2014/09/28/the-art-of-riot)
- Moby Francke (Riot principal artist) at the same talk: art must ensure "everything is legible with contrast and strong silhouettes"; the focus is "primary, secondary, and tertiary form instead of detail." — [Grinning-Tiger](http://www.grinning-tiger.com/posts/2014/09/28/the-art-of-riot)
- Official Riot dev post (bananaband1t, 2021): "Silhouettes are the single most important thing for champion recognition in League"; a silhouette should have "a defining primary characteristic that's unique to that champion"; it "should highlight their source of power"; "The size of a champion's silhouette can also say something about their playstyle... larger champions with bulky armor are probably tanks or fighters"; "it should be clear which direction a champion is facing from their silhouette alone"; and "Silhouettes also include animation, but ideally that's more of a bonus differentiator." The post says nothing about the camera or about proportions in numbers. — [Riot, Clarity in League](https://www.leagueoflegends.com/en-us/news/dev/clarity-in-league/)
- MechaHawk (Riot Skins Art Director), on why the oversized parts matter: for Space Groove Blitzcrank, "his large hands read similarly to base, as do his head and shoulder pads." Lancer Blitzcrank's silhouette is harder to read because "he has pointy drills instead of 'hands'" and "really large shoulder pauldrons," which "muddies his silhouette when he's standing in lane, running around." This is Riot officially treating hands, head and shoulder pads as silhouette landmarks. — [Riot, Ask Riot: Let's Talk Clarity](https://www.leagueoflegends.com/en-au/news/dev/ask-riot-let-s-talk-clarity/)
- Bellissimoh (Riot Director of Production): "Lee doesn't really have a distinct character model... Most of his character recognition is carried through animation." The goal is to "define a clear and distinct silhouette" (including possibly "cutting his ponytail"). — [Ask Riot: Let's Talk Clarity](https://www.leagueoflegends.com/en-au/news/dev/ask-riot-let-s-talk-clarity/)
- Fiddlesticks VGU: the character artist Jason "00Y00" Namgung framed the design questions as "How are the proportions of its body parts?" and "How does its silhouette read in-game?". Animator Luke "LukeHop" Hu: "its body proportion is weird. Its right arm is long and heavy, and its legs are very slim and weak" (intentional asymmetry and exaggeration). Technical artist Dawon "Riot WONY" Lee: "I wanted to find the best way to make its arm look like a huge weapon." — [Riot, /dev: The Latest on Fiddlesticks VGU](https://www.leagueoflegends.com/en-gb/news/dev/dev-the-latest-on-fiddlesticks-vgu/)
- On sculpt detail at game distance, Namgung: "for League, it's actually better for us to do really clean and simple sculpt with only big- and medium-detail shapes." — [Fiddlesticks VGU](https://www.leagueoflegends.com/en-gb/news/dev/dev-the-latest-on-fiddlesticks-vgu/)
- An unattributed post on Riot's old NA forums, possibly a Rioter but authorship unconfirmed: "a character's pose can do a lot to influence how tall we see them when viewed from a top-down camera"; "many of the very old champions had lots of strange scale inconsistencies that we are fixing." — [LoL NA forums thread (archived)](http://forums.na.leagueoflegends.com/board/showthread.php?t=2968726)
- Riot job postings ask 3D character artists for knowledge of "proportions, anatomy and readability to ensure models are optimized in game." — [Riot job listing via The Muse](https://www.themuse.com/jobs/riotgames/senior-3d-character-artist-league-of-legends)

### Inferences
- Riot's stated principle is "exaggerate until the silhouette reads from the top-down camera." What gets exaggerated is the champion's primary feature, such as Blitzcrank's hands, head and shoulders or Fiddlesticks' arm. There is no uniform rule like "all heads +20%."
- Because silhouette and facing direction must read from above, the shapes that face up (head, shoulders, pauldrons, hair, hats) and the shapes that extend outward (hands, weapons) are the natural places to enlarge. That is consistent with the Blitzcrank example, but Riot has not written it as a rule.
- Fewer, bigger forms ("big- and medium-detail shapes") beat fine detail at gameplay zoom.

### Gaps
- I found no official Riot statement with numbers such as heads-tall, a hand or weapon scale factor, or a percentage of leg shortening.
- I found no primary GDC Vault talk by a Riot character artist on top-down proportions. The 2014 AAU talk is the closest, and it is known only through attendee blogs.
- The Battlecast Illaoi modeling and texturing Nexus post (2018) and the "Rigging a Nightmare" Tristana post (2017) now redirect, so I could not read them.

## 2. Specific ratios (heads-tall, hand/weapon scale, leg shortening)

### Takeaway
I found no verifiable numbers. Riot has not published them, and I found no modder measurements of extracted models. The only numeric claims came from a low-authority page that is likely AI-generated, and they are unverified.

### Cited Findings
- Threedium, a 3D-generation vendor page, claims LoL champions use "exaggerated proportions that would appear cartoonish from eye level but read as heroic and dynamic from game camera position." It also cites a "70/30 rule" from Riot, a 15–20% head enlargement attributed to Blizzard's Heroes of the Storm docs, and a 10k–20k triangle budget. I could not find primary sources for any of these, so treat them as unverified and probably fabricated. — [Threedium MOBA page](https://threedium.io/create/3d-models/games/league-of-legends)
- A spammy page (ava.ead.domalberto.edu.br) claims a fixed isometric view makes a straight T-pose look "squat," so artists distort assets. It is low quality and should not be cited as evidence. — [page](https://ava.ead.domalberto.edu.br/league-legends-game-models)
- A community forum comment (a player, not Riot) says modelers build characters with exaggerated proportions, and splash artists then work from the model and concept art. — [LoL NA forums](http://forums.na.leagueoflegends.com/board/showthread.php?t=4364365)

### Inferences
- If the Blender work needs numbers, derive them empirically. Render the model from a camera matching LoL's (see section 4) and adjust until the head-to-body and hand-to-head ratios on screen match a reference screenshot. Don't rely on published ratios.

### Gaps
- There are no published heads-tall measurements of extracted LoL meshes. Community model viewers exist (e.g. the Khada model viewer, [App Store](https://apps.apple.com/us/app/khada-model-viewer-for-lol/id1490688355?uo=4)), but I found no one who has measured and published proportions.

## 3. Leaning or tilting toward the camera, exaggerated top planes, rig and animation handling

### Takeaway
There is evidence for "cheating poses toward the camera" in animation, from a Riot-contest animator working with LoL rigs, and Riot animators say they break joints and push squash and stretch for silhouette. I found no source confirming that LoL meshes are modeled with a built-in forward lean or a vertically stretched bind pose.

### Cited Findings
- Animator postmortem for the Riot Creative Contest 2017 (LoL rigs, community contest judged by Riot): "League has a top down camera, that combined with the relatively simple rigs provided some challenges"; "The Recall will only ever be seen from one angle so I was able to cheat some poses towards the camera"; a rig with "a large central mass with stumpy appendages" and arms "positioned underneath" read poorly from above; "having one character on top of the other can also muddy the silhouette"; "not be afraid of breaking the rigs." — [Anthony Animation postmortem](https://www.anthonyanimation.com/postmortems/2018/1/31/riot-creative-contest-2017-november-2017-january-2018.html)
- Riot animators exaggerate poses "sometimes to the point of joints being broken." At high speed "animations are kept simpler" and only the key poses stay visible. — [Grinning-Tiger](http://www.grinning-tiger.com/posts/2014/09/28/the-art-of-riot); [Tea Time Animation](http://teatimeanimation.blogspot.com/2014/09/the-art-of-riot-at-aau.html)
- Fiddlesticks' VGU idle deliberately keeps an iconic "T-pose", which is arms spread wide so it reads from above. — [Fiddlesticks VGU](https://www.leagueoflegends.com/en-gb/news/dev/dev-the-latest-on-fiddlesticks-vgu/)
- Comparable genre doctrine (Valve, Dota 2, a different studio): the Dota 2 Character Art Guide says hero silhouettes must be identifiable at a glance and show orientation. Default heroes use value gradients from darkest at the feet and lower body to lightest at the upper body and head, to pull the eye to the important areas viewed from the top-down camera. Asymmetric areas should have "a strong impact from either the game camera or the portrait camera." These points come from secondary summaries; the official page body did not load. — [Steam: Dota 2 Character Art Guide](https://help.steampowered.com/faqs/view/0688-7692-4D5A-1935); [CG Channel summary](https://www.cgchannel.com/2012/06/valve-releases-useful-character-design-guide)

### Inferences
- The practical LoL approach seems to be pose-based: wide stances, arms away from the body, weapons held out, and key poses pushed toward the camera. That works better than a permanent mesh lean, because the champion rotates through 360° in gameplay and a fixed lean would look wrong when facing away from the camera. Riot's own line is that champions "have to look good from all angles."
- Applying the Valve lesson, which carries over to LoL: put the brightest values and the most detail on the head, shoulders and upper torso, which are the surfaces the high camera sees most, and keep the legs and feet darker and simpler.

### Gaps
- I found no source confirming a modeled forward lean, a vertically stretched mesh, or enlarged top planes (hair, hats) as a deliberate LoL mesh rule. Such claims are community inference at best.

## 4. LoL camera angle and FOV, and their effect on perceived proportions

### Takeaway
Riot has not published the camera pitch or FOV. Riot confirmed it slightly changed the camera angle in the 2014 Summoner's Rift update, to make skill-shots more accurate near the screen edges and to add camera space at the bottom of the screen. A community recreation measured roughly 49° in one attempt, and a commonly assumed top-down value is 45° or more. All of these numbers are unofficial.

### Cited Findings
- Riot, 2014 SR update: "We are also making a slight change to the game camera angle... aimed at making skill-shots more accurate as they approach the edges of the screen... as well as slightly increasing the amount of camera space at the bottom of the screen." The goal was also "reducing character occlusion." No degree values were given. — [Surrender at 20 repost of the Riot dev blog](https://www.surrenderat20.net/2014/06/update-to-summoners-rift-headed-to-pbe.html)
- An Unreal Engine forum user trying to replicate LoL's camera measured roughly 49° (with fSpy) after another user suggested 45°. This is community measurement, not official. — [Unreal Engine forums](https://forums.unrealengine.com/t/proper-camera-settings-for-top-down-view/1887124)
- A community camera tool for LoL video recording exists, which may expose camera parameters. — [GitHub meev/LoLCam](https://github.com/meev/LoLCam)

### Inferences
- A steep pitch (roughly 45–60° below horizontal) foreshortens vertical extents. Legs and torso look shorter, while horizontal, upward-facing areas (head top, shoulders, hats, outstretched arms and weapons) keep their full size. This geometric fact is the reason Riot cites foreshortening.
- The narrow perspective FOV at long distance makes the view close to orthographic, so size changes come from pitch, not from lens distortion.
- For the Blender setup, use a camera pitched about 50–56° down with a narrow FOV (a long lens) and preview the character through it constantly.

### Gaps
- There is no official pitch or FOV. Values like "56° pitch, 40° FOV" circulate in community knowledge, but I could not source them in this session.

## 5. Champion size and scale conventions, and readability rules

### Takeaway
Gameplay collision is a small circle (default gameplay radius 65 units, with most champions at 55–80). Selection uses a separate radius and height (roughly 100–150 radius and 160–300 height, per the wiki). The visual model is much larger than the collision circle. Visual size encodes role: bigger and bulkier means tank or fighter, tiny means yordle.

### Cited Findings
- Gameplay radius is used for edge-range effects (basic attacks, line missiles, rectangular AoEs). The default is 65 units and most champions sit between 55 and 80. It changes with size modifiers. — [LoL Wiki: Gameplay radius](https://wiki.leagueoflegends.com/en-us/Gameplay_radius); [LoL Wiki: Range](https://wiki.leagueoflegends.com/en-us/Range)
- Selection radius is roughly 100–150 and selection height roughly 160–300. Neither is affected by size modifiers. — [LoL Wiki: Unit selection](https://wiki.leagueoflegends.com/en-us/Unit_selection)
- Silhouette size signals role, and facing must be readable from the silhouette. — [Clarity in League](https://www.leagueoflegends.com/en-us/news/dev/clarity-in-league/)
- Riot has been fixing "strange scale inconsistencies" in old champions as part of visual updates (unattributed forum post). — [LoL NA forums](http://forums.na.leagueoflegends.com/board/showthread.php?t=2968726)
- VFX doctrine: gameplay readability always beats thematic goals, and hitbox accuracy is the top priority. — [Riot, Behind the scenes of VFX updates](https://www.leagueoflegends.com/en-us/news/dev/dev-behind-the-scenes-of-vfx-updates/)

### Inferences
- In wiki units, a human-sized champion's selection height of about 160–300 against a gameplay radius of about 65 implies the visual model is roughly 2.5–4× as tall as the collision radius. Models are clearly drawn larger than their hitboxes for readability.

### Gaps
- I found no official ratio between model height and gameplay radius.

## Comparisons: splash, Wild Rift, LoR (limited)

- Wild Rift champions were rebuilt with new models and reworked animations rather than copied, and they are widely reported to be more detailed than the PC versions. I found no source on proportion differences tied to Wild Rift's closer camera. — [IBTimes on Wild Rift Caitlyn](https://ibtimes.com/league-legends-wild-rift-caitlyn-joins-mobile-game-roster-updated-model-3325455); [TechNave](https://technave.com/gadget/League-of-Legends-Wild-Rift-s-Champion-models-look-more-detail-than-LoL-on-the-PC-18773.html); [Riot, Rammus Rift to Rift (CZ)](https://www.leagueoflegends.com/cs-cz/news/dev/dev-rammus-rift-to-rift/)
- Splash art serves marketing, fantasy and readability, and it often departs from model anatomy (a player's claim). Scale (e.g. Malphite) is sometimes better shown in LoR than in the splash. — [GameRant](https://gamerant.com/league-of-legends-lol-biggest-champions-sizes-estimated/); [LinkedIn, Udyr splash guide](https://www.linkedin.com/pulse/ultimate-guide-creating-splash-art-league-legends-udyr-rudy-siswanto)
- Gap: I found no side-by-side measured comparison of in-game and cinematic proportions.
