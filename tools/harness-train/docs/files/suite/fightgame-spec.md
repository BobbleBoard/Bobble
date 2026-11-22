<!-- The user's design spec for the suite's fighting-game task (2026-11-21), with its web image links removed: the model works offline from fightgame.png. Characters must be original. -->

# **Game Design Specification — High-Impact Low-Poly Superhero Combat Game**

## **1. Core Concept**

A fast-paced, third-person, low-poly 3D fighting game built around cinematic, brutal, exceptionally responsive hand-to-hand combat.

The game should feel like controlling a super-soldier in a high-budget superhero action movie. Combat is not turn-based, not a traditional fighting game with stationary characters, and not a slow tactical melee simulator. It is a continuous, fluid exchange of punches, kicks, blocks, dodges, weapon draws, gunfire, throws, counters, and environmental impacts.

Think of the physicality of Marvel movie fights: a super-soldier exchanging lightning-fast blows with another enhanced fighter, a massive character throwing someone across a room, someone blocking a punch before immediately responding with a knee to the stomach, or a character drawing a pistol mid-combo and firing at point-blank range.

The central design principle:

**Every input should produce an immediate, visually satisfying physical response. Every fight should look like a choreographed action sequence, but remain entirely interactive.**

## **2. Gameplay Pillars**

The entire experience should be built around five pillars.

1. **Speed:** Attacks are quick, transitions are immediate, and players can chain several actions together in seconds.
2. **Physicality:** Characters have weight. Hits move bodies, stagger opponents, interrupt attacks, and produce convincing reactions.
3. **Variety:** Different characters have genuinely different fighting styles, weapons, movement, and abilities.
4. **Responsiveness:** The player is always in control. Inputs should not feel delayed or unnecessarily locked behind long animations.
5. **Cinematic presentation:** Combat should look like a superhero movie fight scene, with impactful camera behavior, sound, hit reactions, and environmental destruction.

## **3. Player Selection and Character Design**

Players should be able to choose from a roster of distinct playable fighters.

Each character should have:

- A unique appearance and silhouette.
- A distinct fighting style.
- Different attack animations.
- A different selection of weapons.
- Different strengths, weaknesses, and movement characteristics.
- A small set of character-specific special moves.

Characters should not simply be cosmetic skins. Choosing a different character should substantially change how combat feels.

**The Super-Soldier**

Fast, balanced, aggressive. Combines punches, kicks, elbows, grapples, and rapid pistol draws.

**The Brute**

Heavy punches, devastating grabs, throws, ground slams, and powerful counters. Slower but extremely difficult to interrupt.

**The Assassin**

Rapid knife combinations, evasive movements, quick gun draws, and close-range executions.

**The Commando**

Combines hand-to-hand fighting with assault rifles, weapon strikes, quick shooting, and tactical movement.

Additional character archetypes could include:

- **The Brawler:** Boxing combinations, hooks, uppercuts, and aggressive pressure.
- **The Martial Artist:** High-speed kicks, sweeps, counters, and acrobatic dodges.
- **The Heavy:** Shotguns, heavy weapons, powerful melee strikes, and armor.
- **The Specialist:** Unusual weapons, gadgets, and unpredictable combinations.

Character balance should come from different combat approaches rather than simply changing damage numbers.

## **4. Movement and Controls**

Movement should be third-person, freely controlled, and independent of the attack system.

The player should be able to move around the arena while attacking, blocking, drawing weapons, and switching between combat styles.

### **Recommended keyboard and mouse layout**

## **Movement**

# **W**

Forward

# **A**

Left

# **S**

Back

# **D**

Right

## **Combat**

| Input        | Action                  |
| ------------ | ----------------------- |
| Left Click   | Primary attack / punch  |
| Right Click  | Secondary attack / kick |
| Shift        | Sprint / dash           |
| Space        | Dodge / evade           |
| Q            | Block / parry           |
| E            | Grab / interact         |
| R            | Reload / weapon action  |
| F            | Special ability         |
| 1            | Primary weapon          |
| 2            | Secondary weapon        |
| 3            | Melee weapon            |
| Mouse Wheel  | Cycle weapons           |
| Middle Mouse | Lock onto opponent      |
| C            | Combat stance / focus   |

The controls should be consistent across characters wherever possible, but the actual moves should change depending on the selected fighter and equipped weapons.

For example, Left Click for a super-soldier might produce a fast jab, whereas Left Click for a brute produces a heavy punch.

Weapon-specific actions should also be contextual. A knife-equipped character should have knife combinations, while an unarmed character should use additional punches and kicks.

## **5. The Combat System**

This is the most important part of the game.

Combat should be based on an interconnected system of attacks rather than a collection of isolated animations.

### **A. Rapid combo system**

Players should be able to chain attacks together with very little downtime.

For example:

Example combo

## **Super-Soldier: Close-Range Assault**

**1. Left Click — Jab**

Fast punch to the opponent's face.

**2. Left Click — Cross**

Immediate follow-up punch that turns the opponent.

**3. Right Click — Knee Strike**

A quick knee to the stomach, briefly staggering the enemy.

**4. 1 + Left Click — Quick Draw**

Draw a pistol and fire at close range.

**5. E — Throw**

Grab the staggered opponent and throw them away.

Illustrative sequence. Individual moves should be interruptible and chainable rather than forced into one long animation.

The player should be able to create their own combinations instead of being restricted to predetermined combos.

### **B. Attack categories**

Every character should have access to several categories of attacks.

| Category     | Examples                              |
| ------------ | ------------------------------------- |
| Punches      | Jab, cross, hook, uppercut, body shot |
| Kicks        | Front kick, roundhouse, knee, sweep   |
| Defensive    | Block, parry, counter, dodge          |
| Grappling    | Grab, throw, slam, tackle             |
| Weapons      | Pistol, rifle, shotgun, knife         |
| Weapon melee | Rifle butt, pistol whip, knife slash  |
| Special      | Character-specific powerful attacks   |

Attacks should have different properties:

- **Quick attacks:** Low damage, extremely fast, useful for initiating combos.
- **Heavy attacks:** Higher damage, slower, capable of breaking blocks.
- **Counterattacks:** Reward correctly timed defensive actions.
- **Launcher attacks:** Send opponents airborne or off balance.
- **Finisher attacks:** Trigger contextual cinematic sequences when an opponent is sufficiently weakened.

### **C. Weapons and quick draws**

Weapons should be integrated into the melee system, not operate as an entirely separate gameplay mode.

This is particularly important.

A player should be able to:

- Draw a pistol during a punch combination.
- Fire one or two shots before returning to melee.
- Throw a knife at a nearby opponent.
- Switch to a rifle without stopping movement.
- Hit someone with the butt of a rifle.
- Shoot while moving or retreating.
- Holster a weapon and immediately continue fighting.

Weapon draws should be quick and visually satisfying. Avoid lengthy equip animations.

Weapons should have different purposes:

- Pistols: Quick, accurate, close-range interruptions.
- Shotguns: Powerful close-range attacks.
- Assault rifles: Sustained fire and ranged pressure.
- Knives: Fast melee attacks and throws.
- Heavy weapons: High-impact attacks with slower handling.

Not every character needs every weapon. Weapon selection should reinforce character identity.

## **6. Defensive Combat and Counters**

Blocking should be an active part of the combat rather than simply holding a button to reduce damage.

The ideal fight is an exchange of attacks and reactions.

For example:

1. Enemy throws a punch.
2. Player blocks.
3. Enemy's arm recoils slightly.
4. Player immediately counters with a hook.
5. Enemy blocks the hook.
6. Player dodges an incoming kick.
7. Player follows with a quick combination.

Defensive mechanics should include:

**Blocking:** Absorbs or reduces incoming damage. Can be broken by heavy attacks.

**Perfect parry:** A precisely timed block creates a brief opening for a counterattack.

**Dodging:** A short directional movement that avoids attacks while preserving offensive momentum.

**Interrupts:** Quick attacks can stop certain enemy attacks before they connect.

**Grapple reversals:** Players can escape or reverse grabs with correctly timed inputs.

Avoid excessive invulnerability frames or long defensive animations. The game should maintain momentum.

## **7. Physicality, Hit Reactions, and Animation**

This is what will distinguish a polished game from a basic low-poly fighting prototype.

Attacks must feel like they connect.

Each attack should produce several coordinated responses:

- Immediate hit reaction.
- Body rotation or displacement.
- Appropriate head and torso movement.
- Weapon recoil where applicable.
- Brief hit-stop on particularly powerful strikes.
- Impact sound.
- Small camera shake.
- Optional particles or impact effects.

Characters should not simply lose health when attacked. They should visibly react to the actual attack.

For instance:

- A jab produces a quick head snap.
- A hook rotates the upper body.
- A body punch causes the opponent to fold forward.
- A kick pushes the opponent backward.
- An uppercut lifts the opponent slightly.
- A heavy brute punch sends an opponent flying.
- A rifle strike knocks the enemy off balance.

### **Animation blending**

Use animation blending and transitions to allow:

- Attacks while moving.
- Attacks in different directions.
- Rapid transitions between punches and kicks.
- Smooth weapon draws.
- Immediate defensive responses.
- Recovery from being hit.
- Directional knockback.

The game should use animation-driven motion for precision, with procedural adjustments for hit reactions, foot placement, and impact positioning.

Avoid having characters slide across the floor during attacks.

## **8. Cinematic Camera and Presentation**

The camera should follow the player from a third-person perspective, positioned slightly behind and above the character.

During combat:

- Subtle camera movement follows attacks.
- Heavy hits produce short camera impulses.
- Large attacks can slightly widen the camera framing.
- Finishers can briefly shift to a more cinematic angle.
- The camera should maintain visibility of nearby opponents.
- Lock-on should keep the target framed without restricting free movement.

Avoid excessive camera shake, forced cinematic sequences, and dramatic slow motion after every hit.

The player should remain in control for almost the entire fight.

## **9. Arenas and Environments**

Combat should take place in detailed but readable low-poly environments.

The visual style should be consistent: polished low-poly geometry, deliberate silhouettes, strong lighting, carefully selected materials, and restrained post-processing.

Potential arenas:

**Urban Street**

Cars, sidewalks, storefronts, streetlights, and destructible objects.

**Military Hangar**

Crates, vehicles, machinery, and industrial structures.

**Office Building**

Glass partitions, furniture, corridors, and breakable objects.

**Rooftop**

Rooftop equipment, ventilation units, railings, and dramatic city views.

Environmental interactions should be relatively simple but satisfying:

- Throw opponents into walls.
- Break tables and furniture.
- Knock enemies over railings.
- Slam opponents into vehicles.
- Use environmental objects as weapons.
- Create small destruction effects during heavy impacts.

The environment should support combat rather than distract from it.

## **10. Game Modes**

The initial game should prioritize a polished combat experience over a large number of modes.

Recommended modes:

**Free Fight:** Choose a character, arena, and opponent. Immediately enter combat.

**1v1 Arena:** Focused fighting against another player or AI.

**Survival:** Fight progressively stronger waves of enemies.

**Team Battle:** Multiple characters fight simultaneously.

**Training:** Practice attacks, combinations, defensive timing, and weapon usage.

**Cinematic Encounters:** Scripted starting situations that transition into fully interactive fights.

The most important initial mode is Free Fight. It should allow players to quickly experiment with characters and combat mechanics.

## **11. Enemy AI**

AI opponents should feel like actual fighters, not stationary targets.

They should:

- Approach and retreat intelligently.
- Recognize when the player is attacking.
- Block or dodge some attacks.
- Use their own combinations.
- Counter predictable behavior.
- Draw weapons when appropriate.
- Attempt to flank or reposition.
- React to damage and become more defensive or aggressive.
- Use character-specific attacks.

Different AI personalities should produce different encounters.

For example, a brute aggressively approaches and attempts powerful grabs, while an assassin avoids direct exchanges and looks for openings.

AI should also understand combat distance. It should not attempt punches from several meters away or constantly run into the player.

## **12. HUD and Interface**

The interface should be clean, modern, and unobtrusive.

[store.steampowered.com](https://store.steampowered.com/app/2927050/_Cyber_Loop/?utm_source=chatgpt.com)

Recommended HUD elements:

- Health bar in the upper-left corner.
- Character portrait and name.
- Current weapon and ammunition.
- Small weapon selection indicator.
- Opponent health bar.
- Optional combo counter.
- Minimal special ability indicator.

Avoid filling the screen with numbers, floating text, damage indicators, or excessive UI decorations.

The combat itself should be the focus.

## **13. Technical Implementation Requirements**

For a high-quality implementation, the following systems should be developed independently but communicate with each other.

| System                | Responsibility                           |
| --------------------- | ---------------------------------------- |
| Character controller  | WASD movement, sprinting, rotation       |
| Combat controller     | Attack inputs, combo transitions         |
| Animation system      | Character animation and blending         |
| Hit detection         | Attack collision and hit registration    |
| Combat state machine  | Attacking, blocking, stunned, recovering |
| Weapon manager        | Drawing, firing, switching, reloading    |
| Character definitions | Per-character movesets and attributes    |
| AI controller         | Opponent behavior and combat decisions   |
| Camera controller     | Third-person tracking and combat framing |
| Environment system    | Destruction and interactions             |
| Audio system          | Punches, impacts, weapons, footsteps     |

### **Important combat architecture**

Rather than hardcoding attacks into the player controller, define attacks as reusable data.

For example:

```
Attack(    name="right_hook",    animation="hook_right",    damage=12,    startup=0.12,    active=0.10,    recovery=0.16,    knockback=2.5,    hit_stun=0.25,    can_chain=True,    chain_window=0.18,    attack_type="heavy")
```

Each character should have a moveset referencing these attack definitions.

A combo manager should track recent inputs, available transitions, attack windows, and valid follow-up actions.

This allows new characters and moves to be added without rewriting the underlying combat system.

### **Performance targets**

- Target 60 FPS minimum.
- Prefer 120 FPS on capable hardware.
- Responsive input with minimal latency.
- Smooth animation transitions.
- Consistent hit detection.
- Efficient AI and physics.
- Stable performance with several active fighters.

# **14. What the Finished Game Should Actually Feel Like**

Consider this example encounter:

Two characters stand several meters apart in an urban street.

The player sprints toward the opponent. The opponent attempts a punch. The player blocks it, immediately responds with a left jab, right hook, and knee strike.

The opponent stumbles backward.

The player quickly draws a pistol, fires twice, holsters it, and rushes forward again.

The opponent attempts to grab the player. The player reverses the grab, throws the opponent into a parked vehicle, and follows with a heavy kick.

The opponent gets back up, pulls out a knife, and rushes forward.

The player dodges sideways, catches the opponent's arm, punches them in the face, and finishes with a powerful throw.

All of this happens in a few seconds, with no loading screens, no forced cutscenes, and no lengthy animation locks.

**That is the target experience.**

The game should feel like an interactive superhero action sequence where players are constantly improvising new combinations.

## **15. Development Priorities**

The biggest mistake would be building a large roster, numerous maps, and complicated menus before the combat itself feels excellent.

I would develop the game in this order:

1. **Core movement**

   Third-person WASD movement, mouse camera, sprinting, rotation, and responsive character control.
2. **Melee combat prototype**

   Two characters, punches, kicks, blocks, dodges, hit detection, and hit reactions.
3. **Combo system**

   Attack chaining, input buffering, cancel windows, recovery, and varied combinations.
4. **Weapons**

   Pistols, knives, rifles, quick draws, firing, weapon switching, and weapon-melee transitions.
5. **Combat polish**

   Animation blending, impact effects, sound, hit-stop, camera response, and environmental interactions.
6. **Character variety**

   Add distinct movesets, abilities, weapons, and combat personalities.
7. **AI and game modes**

   Build intelligent opponents, arena selection, survival, and team combat.
8. **Presentation**

   Finish the low-poly art direction, lighting, HUD, menus, sound design, and performance optimization.

## **16. The Most Important Design Decision: Combat Should Be Combinatorial**

I would make one architectural decision central to the entire game: **attacks should be designed to interact with each other, not just play one after another.**

For example, a punch should be able to transition into a kick, a weapon draw, a dodge, a grab, or a counter depending on the timing and situation.

This creates a much larger combat vocabulary without requiring hundreds of completely separate animations.

A useful system would have:

- Startup frames: The attack begins.
- Active frames: The attack can connect.
- Recovery frames: The character returns to a usable state.
- Cancel windows: The player can transition into another action.
- Input buffering: Inputs made slightly before an attack finishes are remembered.
- Hit reactions: The opponent responds to the specific attack.
- Contextual transitions: The next move changes depending on the opponent's state and distance.

The most satisfying version of this game would have a relatively small number of excellent animations that can be combined in dozens of different ways.

**Final creative direction:** A polished low-poly third-person superhero/super-soldier brawler, with the visual readability of a stylized action game, the physical impact of cinematic Marvel combat, and the responsiveness and freedom of a character-action game. The emphasis should be on fast, aggressive, improvisational fighting, where punches, kicks, blocks, throws, knives, and firearms all coexist in one seamless combat system.