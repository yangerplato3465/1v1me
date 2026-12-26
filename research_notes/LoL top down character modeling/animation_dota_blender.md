# Animation exaggeration for top-down MOBA characters, the Dota 2 character art guide, and Blender workflows for a top-down camera

Scope: how LoL and Dota artists push poses, proportions and value so characters read from a roughly 55-60 degree overhead camera; Valve's published rules (the full text was pulled from the Steam help page's embedded data); and Blender techniques that apply camera-aware distortion without destroying the base mesh.

Source note: the official Valve guides are verbatim primary sources. Riot statements come mostly from Senior Animator Rory Alderton (2014 dev blog and interviews). Riot has not published a written character-proportion rulebook comparable to Valve's, and I found none.

---

## Q1: What concrete rules does the Dota 2 Workshop Character Art Guide give (heads, weapons, value, top-down gradients, triangle budgets)?

### Takeaway
Valve's guide is mostly about value and saturation hierarchy, not mesh proportion. It has four main rules. Values run dark at the feet to light at the head. Saturation rises toward the upper body. Value contrast is concentrated in the upper torso. The head, the weapon and the facing direction must read from above. Budgets are set per hero and per slot. For Legion Commander, LoD0 limits are 1,500-4,000 triangles per item slot and textures are 256-512 px. A whole hero is in the low tens of thousands of triangles.

### Cited Findings
**Purpose and camera (official, verbatim)**
- The principles exist to "keep each hero immediately and uniquely identifiable from above during gameplay." — [Valve, Dota 2 Workshop Character Art Guide](https://help.steampowered.com/en/faqs/view/0688-7692-4D5A-1935)
- "Item design must support gameplay by reading well from above and at a distance in game view. Valve artists review items in game for this reason and give this view higher priority than how items look in the loadout." — [Valve guide](https://help.steampowered.com/en/faqs/view/0688-7692-4D5A-1935)
- "Interesting and appealing design elements on items should be visible from above in game view." — [Valve guide](https://help.steampowered.com/en/faqs/view/0688-7692-4D5A-1935)

**Silhouette, head, weapon, directionality (official)**
- "A hero's silhouette must be clearly identifiable at first glance." "The silhouette should show a character's orientation." — [Valve guide](https://help.steampowered.com/en/faqs/view/0688-7692-4D5A-1935)
- "The Dota heroes were designed with pose in mind... the hero's pose should reinforce the character's strength, demeanor, and speed." — [Valve guide](https://help.steampowered.com/en/faqs/view/0688-7692-4D5A-1935)
- "Weapons need a unique read but should work to complement the character's design." — [Valve guide](https://help.steampowered.com/en/faqs/view/0688-7692-4D5A-1935)
- Directionality: "It is crucially important for players to instantly identify not only who a character is but which way they are facing so that movements during gameplay can be anticipated. Values, colors, details, and silhouettes help to define each hero's head, their weapon and the direction they are facing." — [Valve guide](https://help.steampowered.com/en/faqs/view/0688-7692-4D5A-1935)
- "Additional factors such as Valve's animations, character poses and speed of travel can contribute to hero identification." — [Valve guide](https://help.steampowered.com/en/faqs/view/0688-7692-4D5A-1935)

**Value gradient and value patterning (official)**
- "Dota 2's default hero gradients generally move from darkest at feet/lower body to lightest at the upper body and head. This helps draw the player's eye to the most important areas of the character." — [Valve guide](https://help.steampowered.com/en/faqs/view/0688-7692-4D5A-1935)
- "...increasing the value contrast between objects in the upper torso and keeping the lower torso objects with less contrast." — [Valve guide](https://help.steampowered.com/en/faqs/view/0688-7692-4D5A-1935)
- "Separating each unique piece on the character into its own value will also help it read as a distinct element." — [Valve guide](https://help.steampowered.com/en/faqs/view/0688-7692-4D5A-1935)
- "Before adding color, test your value patterns in-game." Valve's tool has a value-only debug view (`r_hero_debug_render_mode 5`). — [Valve guide](https://help.steampowered.com/en/faqs/view/0688-7692-4D5A-1935)
- "Absolute white and black should not be used." They flatten or blow out under the game's lighting. — [Valve guide](https://help.steampowered.com/en/faqs/view/0688-7692-4D5A-1935)

**Saturation and color (official)**
- "Saturation levels should be less towards the lower body and increase towards the upper body." — [Valve guide](https://help.steampowered.com/en/faqs/view/0688-7692-4D5A-1935)
- Avoid fully saturated colors that max out R, G or B. Keep the highest saturation to "very small areas". "Avoid using colors which are dominant in the Dota map." — [Valve guide](https://help.steampowered.com/en/faqs/view/0688-7692-4D5A-1935)
- Build the palette from a primary color plus secondary and tertiary colors chosen by a complementary, split-complementary, analogous or triadic scheme. Add new colors only as blends of those plus greys. — [Valve guide](https://help.steampowered.com/en/faqs/view/0688-7692-4D5A-1935)

**Detail density (official)**
- "Detailed areas should comprise a small percentage of the overall character, and be concentrated in areas of importance." "The scale of detail is relative to the size of the character in-game. Details that are too small simply become noise." "Larger areas with less or no detail read much clearer from game perspective." — [Valve guide](https://help.steampowered.com/en/faqs/view/0688-7692-4D5A-1935)
- Test in context on both map sides (Radiant and Dire), in day and night lighting. — [Valve guide](https://help.steampowered.com/en/faqs/view/0688-7692-4D5A-1935)

**Valve's own readability fixes (official before/after notes)**
- Witch Doctor: "Created a more pronounced dark to light gradient from the feet to the upper torso", "Increased the amount value contrast towards the upper torso", "Decreased saturation overall and increased only in areas of visual interest." — [Valve guide](https://help.steampowered.com/en/faqs/view/0688-7692-4D5A-1935)
- Lion: removed "heavy painted-in shadows". Brightened the eyes, teeth and beads "to create interest around the face". — [Valve guide](https://help.steampowered.com/en/faqs/view/0688-7692-4D5A-1935)
- Beastmaster: made the feet-to-torso gradient more pronounced and "Reduced the contrast in the value patterning of the lower body". — [Valve guide](https://help.steampowered.com/en/faqs/view/0688-7692-4D5A-1935)

**Texture light baking with a top-to-bottom gradient (official, Color Texture Light Baking guide)**
- Dota's in-game lighting is subtle and loses normal-map detail, so artists bake or paint the light into the color texture. — [Valve, Color Texture Light Baking](https://help.steampowered.com/en/faqs/view/60E5-5E13-712C-5315)
- Layer recipe:
  1. Base color.
  2. AO map multiplied on top at **80%** opacity.
  3. A point-light map: a couple of white point lights, no AO, no cast shadows, specular captured. Several bakes from different light positions are blended together.
  4. Clamp the shadows with an **RGB 90,90,90 screen layer at 85%**.
  5. The point-light group goes in at **100% soft light**.
  6. The color group goes in at **overlay 80%**. A duplicate set to **lighten 30%** and another set to **darken 50%** control highlights and shadows separately.
  — [Valve, Color Texture Light Baking](https://help.steampowered.com/en/faqs/view/60E5-5E13-712C-5315)
- "The point lightmap also gives you a good starting point to introduce your top-to-bottom, light-to-dark gradient." "Most of Dota's characters have large crisp graphic patterns to aid legibility." — [Valve, Color Texture Light Baking](https://help.steampowered.com/en/faqs/view/60E5-5E13-712C-5315)

**Triangle and texture budgets (official per-hero pages)**
- Legion Commander, LoD0 / LoD1 / texture per slot:
  - Head: 3000 / 1200 / 512x512
  - Shoulders: 3000 / 1200 / 256x512
  - Arms: 1500 / 600 / 256x256
  - Back: 3000 / 1200 / 512x512
  - Weapon: 2500 / 1000 / 512x512, "primarily bound to the bone weapon_0"
  - Legs: 2500 / 1000 / 256x512
  - Persona slots: 2500-4000 LoD0
  — [Dota 2 Workshop: Legion Commander](https://www.dota2.com/workshop/requirements/legion_commander?l=english)
- Other heroes: Pudge's weapon is LoD0 2500 / LoD1 1000 at 256x256. Dragon Knight's slots run 1500-2500, and his Elder Dragon form allows 16000. — [Pudge](https://dota2.com/workshop/requirements/pudge), [Dragon Knight](https://www.dota2.com/workshop/requirements/dragon_knight) (figures from search-result summaries of these pages; I fetched only the Legion Commander page directly)
- A Dota artist describes the per-item budget as "few thousand polygons with a handful of 256 textures". Spend the polygons on silhouette and leave surface variation to the normal map. — [80.lv, Creating Characters for Dota 2](https://80.lv/articles/creating-characters-for-dota-2/)

### Inferences
- Adding up Legion Commander's six base slots gives about 15,500 LoD0 triangles of items, plus the base body. A full hero therefore lands around 15-25k triangles. This is my estimate, not a Valve figure.
- The Valve guide never prescribes oversized heads or hands in numbers. Readability of the head and weapon is handled through value, saturation and silhouette. Any proportion rules for the user's model (bigger head, hands or weapon) come from genre practice and Riot animator statements, not from Valve.
- To get Valve's feet-to-head gradient in a real-time engine without hand-painting it, multiply the albedo by a vertex-color or world-Z gradient: dark at the feet, about 1.0 at the head.

### Gaps
- Valve gives no numeric head-to-body ratio, weapon scale factor or camera angle in degrees.
- The original 2012 PDF version of the guide (mirrored on Scribd) may have had extra content. I did not read it.

---

## Q2: What do Riot animators say about animating for the LoL camera?

### Takeaway
Riot's documented approach is to exaggerate on purpose for the overhead camera. Up and down (vertical) motion in run cycles is pushed hard so weight reads from above. Heads and other parts are angled slightly upward so the face shows. Poses are pushed to extremes, "sometimes to the point of joints being broken", to keep silhouettes clear despite foreshortening. Smear frames stretch the body and props to absurd proportions for single frames. Timing is tied to cast times of 0.25-1.0 s.

### Cited Findings
- Rory Alderton (Senior Animator, Riot): LoL animations "are different mainly because of our camera view." "We push all our up and down motions a lot especially during run cycles to show more weight from the top-down perspective." — [Animation Career Review interview](https://www.animationcareerreview.com/articles/riot-games-senior-animator-rory-alderton-discusses-league-legends-animation-process)
- Alderton: they "try to angle everything slightly upwards like champion heads" so more of the face shows from the game view. — [Animation Career Review](https://www.animationcareerreview.com/articles/riot-games-senior-animator-rory-alderton-discusses-league-legends-animation-process)
- Alderton: "cast times range from .25 to 1.0 seconds on most abilities", so animations must be snappy. Use "super broad exaggerated posing" at impact moments. — [Animation Career Review](https://www.animationcareerreview.com/articles/riot-games-senior-animator-rory-alderton-discusses-league-legends-animation-process)
- From an AAU talk recap (2014): the top-down view "presents some unique obstacles with foreshortening", and a clear silhouette is not always easy to get. Poses are exaggerated "sometimes to the point of joints being broken". Squash and stretch is pushed in the shoulders, hips, spine and impacts. Animators "break the mold a little". — [TeaTime Animation, The Art of Riot at AAU](https://teatimeanimation.blogspot.com/2014/09/the-art-of-riot-at-aau.html) (secondary recap. It also says champions "have to look good from all angles" on a "free, moving 3D camera". That conflicts with the LoL game camera, whose angle is fixed, so it probably refers to other views such as skin spotlights. Treat it with caution.)
- Champion Animation dev blog (Alderton, 2014): hand-keying keeps "iconic character silhouettes for gameplay readability" and lets animators "over-emphasize the movement and contortions of a character beyond their skeleton's limitations". Smear frames "stretch out the character and props to absurdly exaggerated proportions within single frames". — [Surrender at 20 repost of Riot dev blog](https://www.surrenderat20.net/2014/09/red-post-collection-champion-animation.html)
- Same blog: Yasuo's ultimate has a 1 s cast, about **30 frames**, and the animation must not exceed it. Braum's movement uses **4 directional run animations** (forward, left, right, back) blended into 360 degrees. All four must be the same length, with foot contacts on the same frames. Braum's Unbreakable uses **9 separate animations**, one per 90-degree quadrant, because blended versions felt "mushy and unimpactful". Ultimates must be "larger than life and highly readable". An early Yasuo version was cut because visual effects hid him in playtests. — [Surrender at 20 / Riot dev blog](https://www.surrenderat20.net/2014/09/red-post-collection-champion-animation.html)
- Riot's Teemo rig post: LoL's camera is too far away to noticeably show subtle animation such as facial expressions. — via search summary of [Riot Nexus, Rigging a Nightmare](https://nexus.leagueoflegends.com/en-us/2017/02/dev-rigging-a-nightmare-tech-art-and-the-little-devil/) (not fetched directly)
- Riot says LoL's core skills are balanced around the current camera zoom, and the camera angle is fixed in play. Riot has not published a pitch angle in degrees. — [Riot post on Summoner's Rift camera (archive)](https://archive.runeterra.net/na/summoners-rift/OEMWXfi9), [LoL Wiki Spectator Mode](https://wiki.leagueoflegends.com/en-us/Spectator_Mode) (via search summaries)

### Inferences
- Animation rules that follow from the above:
  - Push vertical motion (the up and down bob) in runs and jumps well beyond realistic amounts, because looking down compresses vertical motion on screen.
  - Pitch the head and chest back about 5-15 degrees so the face and chest point toward the camera. The angle range is my estimate; Riot gives no number.
  - Make attack arcs sweep horizontally, in the ground plane, so the whole arc shows from above. A vertical overhead chop foreshortens toward the camera.
  - Use wide stances and arms held away from the torso so limbs don't vanish into the body's footprint.
- "Joints being broken" and smear frames mean distortion beyond the rig's normal limits is accepted practice. Bone scale or stretch, and per-frame shape keys, are fair tools.
- Matching run-cycle lengths and foot-contact frames across directions matters if the user's game blends directional locomotion.

### Gaps
- Riot has no public numeric proportion spec (head ratio, hand scale) for champion models. The user's memory that "Riot made them weird in 3D" is consistent with the pose and angle exaggeration quotes above, but I found no primary Riot source documenting systematic mesh distortion, such as stretching the legs to offset foreshortening.
- I did not find the official LoL camera pitch angle or FOV.
- I found no GDC Vault talk specifically on LoL gameplay animation for the camera.
- Low-quality aggregators (yelzkizi.org) claim Riot "tilts models for visibility". Unverified.

---

## Q3: Which Blender workflows best apply camera-aware proportion distortion non-destructively?

### Takeaway
Reproduce the game camera in Blender: same pitch, FOV or orthographic setting, and distance. Judge everything through that camera, using Workbench flat lighting for silhouette and a value-only check for the gradient. Then distort without touching the base mesh: a Lattice modifier on a vertex group, bone scale on the rig, or a shape key or Simple Deform for the whole-body lean. Bake the feet-to-head value gradient into a vertex-color attribute.

### Cited Findings
- Valve's process requires testing shapes, values and colors in the game view at every stage, with the in-game view ranked above the loadout or portrait view. A Blender preview camera that matches the game camera is the equivalent. — [Valve guide](https://help.steampowered.com/en/faqs/view/0688-7692-4D5A-1935)
- Riot's Project L team placed early Illaoi builds in-game to judge size and proportions, showing that proportions are tuned through the game camera. — [Riot /dev: Illaoi in Project L](https://www.riotgames.com/en/news/dev-illaoi-in-project-l) (via search summary)
- The Blender manual's Lattice modifier page (docs.blender.org/manual/en/latest/modeling/modifiers/deform/lattice.html) blocked automated fetching (403). The Blender techniques below come from standard Blender 3.x/4.x features as I know them, not from a fetched page. Verify specifics against the manual.

### Inferences (practical Blender recipe, Blender 4.x)
1. **Match the camera.** Use the same pitch as the game, for example rotation X = 90 - 56 = about 34 degrees from horizontal (Blender's camera rotation X = 34 degrees when 0 means looking straight down), and the same FOV or focal length or ortho scale as the Three.js camera. The 55-60 degree figure is the project's assumption; there is no official LoL number. Lock a viewport to it with Numpad 0 and "Lock Camera to View" off. Add a second camera at character height for the "loadout" view, to catch distortions that look broken there.
2. **Silhouette check.** Use Workbench, Lighting: Flat, Color: Single (black), with a white world background. Or use the Shading popover's MatCap with a flat-black matcap. Look for limbs merging into the torso footprint, and for whether the head and weapon read.
3. **Value check (Valve's "greyscale test").** Set Color Management, Look to a grey or desaturating look, or add a compositor Hue Saturation Value node at Saturation 0. Confirm dark at the feet, light at the head, and most of the contrast in the upper torso.
4. **Non-destructive proportion distortion.** Pick whichever fits:
   - **Lattice modifier:** a 2x2x3 or 3x3x4 lattice around the body, with Vertex Group limiting it to head, arms or weapon. Use it to grow the head and shoulders, or widen the upper torso so it shows from above. Put it above the Armature modifier if it should change the rest shape, or below it if it should follow the posed result.
   - **Armature bone scale:** scale the head, hand and weapon bones (for example 1.1-1.3x, an inference) in the rest pose or as a constant animation layer. Fully reversible, and exports with glTF.
   - **Shape keys:** model a "camera-corrected" shape key (heads and torso tilted toward the camera, enlarged extremities) and keep it at value 1.0. glTF exports it as a morph target, which Three.js can drive.
   - **Simple Deform (Bend/Taper) with an Empty origin and limits:** a gentle backward lean or a taper that widens the top. Apply it last before export, or bake it into a shape key with "Apply as Shape Key".
5. **Animation layer.** Add pitch-back offsets to the head and chest bones (Riot's "angle heads slightly upwards") through an NLA additive track so the base animation stays clean. Exaggerate the hip and root vertical translation in run cycles.
6. **Vertex-color gradient for Valve's value hierarchy.** Add a Color Attribute, then use a Geometry Nodes Store Named Attribute set to a Map Range of Position.Z (feet = about 0.55, head = 1.0). Or paint it with the Gradient tool in Vertex Paint. Multiply it into Base Color in the material. In Three.js, `vertexColors: true` reads it at runtime with no extra texture.
7. **Export.** glTF 2.0 keeps shape keys, bone scale animation and color attributes. Modifiers must be applied (the exporter's "Apply Modifiers" option does this), but lattice and Simple Deform results are lost on armature-skinned meshes unless they are baked into a shape key or the rest mesh first.

### Gaps
- I couldn't fetch the Blender manual pages (403), so modifier option names are from my own Blender knowledge, not cited pages.
- I found no Polycount or 80.lv article that specifically documents "camera-corrected" mesh distortion for MOBA models. The workflow above is synthesized from Riot and Valve principles plus standard Blender tools.
