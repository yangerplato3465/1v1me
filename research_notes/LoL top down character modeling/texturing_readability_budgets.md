# LoL Champion Texturing, Value/Color Hierarchy, Silhouette Readability and Technical Budgets (Top-Down Camera)

Source labels: [OFFICIAL] = Riot employee or Riot channel; [COMMUNITY] = modders or fan artists; [PRESS] = journalist paraphrase.

## 1. How Riot paints textures for the top-down view (baked lighting, gradients, AO, top-plane highlights)

### Takeaway
[OFFICIAL] League champions have no dynamic environment lighting. Lighting is baked or painted into a single hand-painted diffuse texture, using a top-down light, to separate the character from the map. [COMMUNITY] Modders describe the practical rule: a dark gradient that gets lighter toward the top of the body, more contrast higher up, painted shadows under overlaps, and base color as the only channel.

### Cited Findings
- [OFFICIAL] Trevor Carr (Riot Senior Character Artist), Little Demon Tristana dev post: League "doesn't have dynamic lighting, so the champions aren't lit from the surrounding environment, so we bake lighting into the texture instead." After this "fake baked lighting," artists add color and paint over the whole texture. — [Nexus: Little Demon Trist Model & SFX](https://nexus.leagueoflegends.com/en-us/2019/04/little-demon-trist-model-sfx/) (now redirects; quoted via search snippets and [Nexus: The latest on Little Demon Tristana](https://nexus.leagueoflegends.com/en-us/2019/05/the-latest-on-little-demon-tristana))
- [PRESS] Dot Esports' summary of the same series says artists painted each peeled texture layer to match the game's top-down lighting. — [Dot Esports](https://dotesports.com/league-of-legends/news/riot-games-gives-first-look-at-little-demon-tristanas-model-and-ability-animations-in-four-week-update)
- [OFFICIAL] Duy Khanh Nguyen (Riot Character Artist, High Noon Senna) describes the pipeline as ZBrush sculpt (mostly ZModeler), retopology in 3D-Coat/Maya, UVs in Maya with UV space maximized, map bakes, then texturing. Texturing is "baked maps + Photoshop adjustment, then paintover." LoL characters use a "specific top down lighting" so they stand out from the environment. The Sketchfab model is shown with Shadeless (diffuse-only) display. — [Sketchfab Art Spotlight: High Noon Senna](https://sketchfab.com/blogs/community/art-spotlight-high-noon-senna)
- [COMMUNITY] Runeforge modding wiki (Substance Painter guide, by "Bearded Shepherd"):
  - League lighting is top-down. "You will always have a dark gradient traveling upwards"; "the farther their body is away from us, the darker it gets!" Without the gradient, champions look flat in game.
  - Contrast is low near the ground and high further up the body.
  - Paint cast shadows under the nose, on the neck, and where clothing or hair overlaps.
  - Baked AO is recommended for creases (under arms, sides of body, inner leg). Settings: Secondary Rays 40, Uniform distribution, then a Gradient filter and an optional 0.5 blur.
  - Paint values in grayscale first, then colorize with a gradient map (this makes chromas easier).
  - Hue shifts: darker tones get more saturated and cooler (purple or blue) or redder; lighter tones get warmer (yellow).
  - Test the model in color and in grayscale against a Summoner's Rift background.
  - League uses Base Color only, so export base color alone.
  - [Runeforge wiki: Substance Painter guide](https://wiki.runeforge.dev/specific-guide/texturing/substance-painter-guide)
- [COMMUNITY] General hand-painted practice: the usual light source is overhead. Artists bake a position-map gradient for a top-down gradient and a focal point, and add small gradients within faces as well. — [80.lv WoW diorama texturing](https://80.lv/articles/002mrs-crafting-a-wow-diorama-textures-painting-lighting), [80.lv crystal sword](https://80.lv/articles/how-to-make-magical-hand-painted-crystal-sword-in-3d)

### Inferences
- Blender recipe that follows these sources: bake AO plus a world-space Z gradient (position map or Geometry > Position Z through a color ramp) into a single emission or diffuse texture. Make the feet about 30-50% darker than the head, add contrast in the upper body, and hand-paint occlusion under the chin, hair and overlaps. Render shadeless (Emission shader) so in-game lighting doesn't fight the painted lighting. The specific percentages are my own suggestion, not a Riot number.
- The light is painted from above, not from the camera direction. Upward-facing planes (shoulders, head top, upper surfaces of weapons) should carry the highlights.

### Gaps
- I found no official Riot document that gives exact gradient strength, a value range, or a "head is brightest" rule. The bottom-dark, top-light gradient is stated explicitly only by the community wiki. Riot artists confirm only "top-down lighting" and baked lighting.
- The Nexus model and texturing posts (Battlecast Illaoi, Little Demon Trist) now 301-redirect to leagueoflegends.com and could not be read in full.

## 2. Value, saturation and color hierarchy; focal point; team readability; VFX vs model

### Takeaway
[OFFICIAL] Riot's screen hierarchy is UI on top, then spell VFX, then characters, then a muted environment. The map's shapes, values and saturation are deliberately simplified and muted so champions read. Riot has published no explicit "brightest at head" rule for champion models. That rule is an inference from top-down lighting, plus community practice.

### Cited Findings
- [OFFICIAL] The 2014 Summoner's Rift update listed five focus areas, with clarity and readability first, then visual fidelity, gameplay, thematic cohesion and performance. The map was muted "through control of colour, saturation and level of detail, to ensure it never gets in the way of what's really important." Value ranges were clamped and character occlusion reduced. — [PCGamesN](https://www.pcgamesn.com/league-legends/here-are-many-changes-riot-have-planned-league-legends-summoners-rift); [Destructoid](https://www.destructoid.com/riot-games-details-summoners-rift-update-in-exhaustive-dev-blog/)
- [OFFICIAL] Oliver Chipping (Riot lead artist): "The map should always relate to the champions, but it also needs to sit behind and frame them clearly." The team simplified shapes and values in the map so champions stay the focus. — [PCGamesN clarity article](https://www.pcgamesn.com/how-riots-summoners-rift-update-is-improving-clarity-in-league-of-legends)
- [PRESS] The layer order is background at the bottom, then characters and VFX, with UI on top. Minion weapons and armor got brighter saturation for readability. — [PCGamesN](https://www.pcgamesn.com/how-riots-summoners-rift-update-is-improving-clarity-in-league-of-legends); search summary of the SR update video coverage
- [OFFICIAL] VFX Style Guide (2017):
  - A higher value range draws more focus, and contrast creates a clear area of focus.
  - Avoid pure 100% or 0% values, because they can be confused with the environment or UI.
  - Visual clarity for gameplay is a core goal.
  - Quoted from search snippets; the page now redirects. — [VFX Style Guide PDF](https://nexus.leagueoflegends.com/wp-content/uploads/2017/10/VFX_Styleguide_final_public_hidpjqwx7lqyx0pjj3ss.pdf)
- [OFFICIAL] Abilities follow hierarchy rules: the attention an ability grabs should match its importance. — [Clarity in League](https://www.leagueoflegends.com/en-us/news/dev/clarity-in-league/)
- [OFFICIAL] Persistent glows can make the model's state ambiguous. Solar and Lunar Eclipse Leona's glow made it "unclear whether her glowing means she's transformed or has Q active." — [Clarity in League](https://www.leagueoflegends.com/en-us/news/dev/clarity-in-league/)
- [OFFICIAL] Skins "should be clear no matter which map you're on," and Riot will "never turn everything up to 11." — [Clarity in League](https://www.leagueoflegends.com/en-us/news/dev/clarity-in-league/)
- [OFFICIAL] The 2014 texture update added a metal shader (for example, on Orianna) only where it reflects the champion's identity. — [PC Gamer](https://pcgamer.com/league-of-legends-mass-texture-update-brings-new-hotness-to-old-champions)
- [COMMUNITY] Test in grayscale against a Summoner's Rift background. — [Runeforge](https://wiki.runeforge.dev/specific-guide/texturing/substance-painter-guide)

### Inferences
- For a top-down game, keep environment values and saturation in a narrower, muted band. Give the character the widest value range and its most saturated accent color near the top of the model (head, shoulders, weapon). Avoid pure black and pure white in the texture.
- Team and enemy readability in LoL comes mostly from UI (health bar colors) and outlines, not model color. I found no source saying champion textures are tinted by team.

### Gaps
- I found no official numbers for saturation or value limits on champion textures.
- I found no official "focal point at the head" statement for models.

## 3. Triangle counts, texture resolutions, bone limits, memory budgets

### Takeaway
[OFFICIAL] Classic Garen has 6,336 triangles. A 2019 skin was reduced to about 7-10k triangles, and a modern champion body is about 13k. Skinning allows up to 4 bone influences per vertex. A full skin uses about 20 MB of memory, against a 30 MB cap. Textures are DDS or TGA, typically 512-1024 px per sheet (community-measured). I found no official bone limit.

### Cited Findings
- [OFFICIAL] Garen = 6,336 triangles. Textures are stored as DDS or TGA. Each vertex is weighted to 1-4 bones. An example full scene is about 200,000 triangles and 695 draw calls at a 60 fps (16.66 ms) target. The engine was DX9 (for Windows XP support) and OpenGL 1.5 on OS X at the time. — Tony Albrecht, [A Trip Down the LoL Graphics Pipeline (2017)](https://www.riotgames.com/en/news/trip-down-lol-graphics-pipeline)
- [OFFICIAL] Little Demon Tristana: the ZBrush sculpt is "millions of polygons," reduced to roughly 7,000-10,000 triangles in game. — [Upcomer summary of Riot dev posts](https://upcomer.com/?p=37305)
- [OFFICIAL] High Noon Senna body is about 13k polygons ("relatively low"). — [Sketchfab spotlight](https://sketchfab.com/blogs/community/art-spotlight-high-noon-senna)
- [COMMUNITY] Illaoi is reported at 11,040 triangles, idol included. — [Polycount thread](https://polycount.com/discussion/comment/1713089) (via search snippet)
- [OFFICIAL] A full skin costs about 20 MB of in-game memory. The maximum is 30 MB per skin. Elementalist Lux, with 10 forms, needed palettized packed textures (grayscale per channel plus a shared palette lookup) to cut texture memory by about two-thirds. A 1024x1024 texture with full alpha is the article's example of an oversized texture. — [Elementalist Lux: 10 Skins in 30 MB](https://www.riotgames.com/en/news/elementalist-lux-10-skins-30-megabytes)
- [COMMUNITY] Original League textures top out at about 1024 px (the wiki writes "1020x1020," likely a typo). Example: Zoe's body is a 512x512 sheet plus a separate 512x512 hair sheet. Modders paint at 2x or more and downscale. — [Runeforge](https://wiki.runeforge.dev/specific-guide/texturing/substance-painter-guide)
- [COMMUNITY] Model-swap exporters require "Limit to max 4 influences per vertex." Skeleton bones should only be rotated, never moved or scaled, to stay compatible with League animations. — [LoL Blender plugin docs](https://ddf61995-divine-wiki.divineskins.workers.dev/docs/lol/blender/lol-blender-plugin); [Runeforge model replacement](https://wiki.runeforge.dev/specific-guide/3d-modelling/Replacing-Champion-With-Different-Model)
- [COMMUNITY] Fan contest Illaoi: 11,056 triangles with a hand-painted 2048x2048 texture (not an official spec). — search result, Polycount

### Inferences
- Practical budget for a LoL-like hero: 6k-13k triangles, one or two 1024 (or 512+512) diffuse-only sheets, and 4 weights per vertex. Concentrate UV space and polygons on the head, upper body and weapon, since those are what the camera sees most.

### Gaps
- I found no official bone-count limit. Modder sources only say the original skeleton must be preserved.
- I found no official per-champion texture resolution spec. The 512 and 1024 figures are community-measured.
- Modern visual-update budgets (post-2020) were not found.

## 4. Silhouette readability tests

### Takeaway
[OFFICIAL] Silhouette is Riot's number one recognition factor. Each champion needs a unique primary feature, a readable facing direction, and a size that hints at playstyle. Skins may never remove that feature. Grayscale and on-map testing is documented by the community; I found no official pixel-size thresholds.

### Cited Findings
- [OFFICIAL] "Silhouettes are the single most important thing for champion recognition in League"; the test is essentially the champion's shadow, "What do they look like shrouded in darkness?" — bananaband1t, [Clarity in League (2021)](https://www.leagueoflegends.com/en-us/news/dev/clarity-in-league/)
- [OFFICIAL] Other rules from the same article:
  - A good silhouette has "a defining primary characteristic that's unique to that champion."
  - Animation is a bonus differentiator. Lee Sin has a generic shape, so his animations carry recognition.
  - "The size of a champion's silhouette can also say something about their playstyle."
  - "It should be clear which direction a champion is facing from their silhouette alone."
  - "A champion's primary feature should never be removed or significantly altered in any skin."
  - [Clarity in League](https://www.leagueoflegends.com/en-us/news/dev/clarity-in-league/)
- [OFFICIAL] Model and hitbox must align. Pool Party Renekton's model rises while his hitbox doesn't, which hurt clarity. — [Clarity in League](https://www.leagueoflegends.com/en-us/news/dev/clarity-in-league/)
- [COMMUNITY] Grayscale plus Summoner's Rift background test. — [Runeforge](https://wiki.runeforge.dev/specific-guide/texturing/substance-painter-guide)

### Inferences
- In Blender, check silhouettes from the actual game camera angle and distance. Use a flat black material (shadow test) and a grayscale render. Make sure the primary feature (weapon, hair, hat) and the facing direction read at in-game pixel size.

### Gaps
- I found no published minimum feature size in screen pixels.
- I found no official Riot statement about exaggerated proportions (large heads, hands or weapons) for the top-down camera in these sources. Other researchers may cover this.

## 5. In-game lighting and shader model, outlines and rim effects

### Takeaway
[OFFICIAL] Champions render with a skinned-mesh shader on a hand-painted diffuse texture with baked lighting. On top of that the shader adds Fresnel (a rim-like term), emissive, reflections and fog-of-war modulation. Champions cast blurred shadows onto the ground only. A depth-based Sobel "inking" outline is on by default to sharpen silhouettes. I found no evidence of normal maps.

### Cited Findings
- [OFFICIAL] The skinned mesh shader "does more than apply a texture." It performs Fresnel and emissive lighting, calculates reflections, and modulates for fog of war. — [Trip Down the LoL Graphics Pipeline](https://www.riotgames.com/en/news/trip-down-lol-graphics-pipeline)
- [OFFICIAL] Shadows: only minions, towers and champions cast them. They are rendered from the light's point of view, blurred, and applied to static geometry. — same source
- [OFFICIAL] Outlines: "inking" is on by default for skinned meshes, to sharpen silhouettes against the background. Scaled depth is written to a second render target, a Sobel filter extracts edges, and the edges are drawn per mesh. A stencil fallback exists. Thicker blurred "special outlines" mark mouseover or selection. Death-screen desaturation is done in post. — same source
- [OFFICIAL] Legacy champion materials: diffuse in slot 0, an optional reflection map (slot 2) and gloss map (slot 11) gated by a mUseReflections flag, outline driven by pixel shader constant 27, Shader Model 2.0 character shaders, and a SelfIllumination value (example 0.7). From patch 7.7, all champions moved to a material system. Some materials skip diffuse entirely (tint plus specular). — Paul Geerts, [Better Living Through Materials (2017)](https://www.riotgames.com/en/news/better-living-through-materials)
- [OFFICIAL] There is no dynamic environment lighting on champions, so lighting is baked into the texture. — Trevor Carr, Little Demon Trist post (see section 1)
- [COMMUNITY] League uses Base Color only (no roughness, metallic or normal maps) for modded skins. — [Runeforge](https://wiki.runeforge.dev/specific-guide/texturing/substance-painter-guide)

### Inferences
- A Blender or three.js recreation would use an unlit or near-unlit material: the baked diffuse texture, plus a subtle Fresnel or rim term, plus an optional emissive mask. Use a thin dark depth or inverted-hull outline and a soft blob or blurred shadow on the ground. Avoid relying on scene lights for form; the form comes from the painted texture.

### Gaps
- Exact Fresnel or rim strength, outline thickness in pixels, and current (post-2017, DX11) shader details were not found.
- Riot's statement on normal maps is absent; "no normal maps" is community-reported only.
