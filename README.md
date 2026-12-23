<img src="assets/icon.svg" width="64" height="64" alt="">

# Hollowhorn

Created in [T3 Code](https://t3.codes).

A third-person labyrinth crawl in three.js. Three floors, a flask of glowing paint, a crossbow with too few bolts, and something with horns at the bottom.

**Play it: https://hollowhorn.netlify.app** (you need a keyboard and mouse, or a controller)

[![Title screen: a hooded figure with a crossbow in a torchlit maze, a horned shape in the fog](docs/screenshots/title.jpg)](https://hollowhorn.netlify.app)

| | |
| --- | --- |
| ![Three skeletons running at the hero down a moonlit corridor, a teal arrow painted on the corner](docs/screenshots/ward.jpg) | ![A skull, arrow, eye, cross and question mark sprayed on a stone wall in glowing paint](docs/screenshots/paint.jpg) |
| **The Overgrown Ward.** The maze is different every run. | **Paint never runs out.** Mark where you have been, or get lost. |
| ![A skeleton warrior with horned helmet and shield in a bone-lined tunnel](docs/screenshots/ossuary.jpg) | ![A parchment map of the maze with two red crosses](docs/screenshots/map.jpg) |
| **The Ossuary.** Two keys, no sky, and shields that stop bolts. | **Map scrolls** show the way for a few seconds, then crumble. |

![The Minotaur roaring at the end of a red-lit corridor](docs/screenshots/minotaur.jpg)

**The Labyrinth.** It charges. Stand in front of a wall and it might make you a door.

![Standing in a glowing pink rune circle as the Minotaur charges, a bull's face carved in the wall](docs/screenshots/circle.jpg)

**Rune circles** come in pairs. Stand still in one for a second and you step out of its twin, somewhere else in the maze. A blow breaks the spell, both go cold for a few seconds afterwards, and arriving is loud.

| | |
| --- | --- |
| ![Glowing teal paint has run into the cracks of a stone wall and drawn the outline of a doorway](docs/screenshots/secret.jpg) | ![Two pendulum blades swinging across a red-lit corridor, a chest beyond them](docs/screenshots/blades.jpg) |
| **Some walls are false.** Paint finds the cracks. Two blows with the knife, or one charging Minotaur, open the room behind. | **Traps hurt everyone.** Blades keep time, spike plates click before they strike, and skeletons chasing you never look down. |

| | |
| --- | --- |
| ![The Minotaur charging past the hero at a red cross sprayed on the wall](docs/screenshots/red.jpg) | ![A tall skeleton in a gold crown, its name and health across the top of the screen](docs/screenshots/champion.jpg) |
| **The Minotaur can't bear red.** Paint a wall it can see, stand clear, and strike while it reels. Trap plates hold it for a moment too. | **Deeds.** Every floor has two, for health, relics or a weapon: light the old fires, put a crowned skeleton to rest, or let the maze do your killing. |

**Fresh paint draws the dead.** They come to look at it, and forget their backs while they do. After a minute or so it stops smelling of you, so an old trail is safe.

**The dead carry things.** Food works the moment you touch it: bread heals, broth halves blows, a haunch speeds up loading and figs let you run without tiring. Rarer finds are three other weapons and seven cloak dyes. Dyes are yours for good.

**Relics** last until the end of the run. Each floor has two in gold chests, one of them behind a false wall, and some deeds pay with another. There are nine in all, so every run is different: bolts that set things alight, boots that wake nothing, a lantern that shows footprints, a coin that turns death away once a floor, and five more.

**Four difficulties.** Gentle, Fair, Cruel and Merciless. If you die you can carry on at a kinder one.

## Run it yourself

```sh
npm install
npm run dev      # play at http://localhost:5173
npm run build    # static files in dist/, playable from any web folder
npm test
```

To update the public site, run `netlify deploy --prod`. It builds first, using the settings in `netlify.toml`.

You need a browser with WebGL 2, and either a keyboard and mouse or a controller.

## Controls

| Keyboard and mouse | Controller (Xbox names) | Does |
| --- | --- | --- |
| W A S D, mouse | Left stick, right stick | Walk, look |
| Hold right click | | Walk forward |
| Shift | Press in the left stick | Sprint (loud, and it wakes things) |
| Space | A | Dodge |
| Left click | RT | Fire |
| Hold R | LT | Aim |
| F | X | Open a chest, light a fire, take a weapon, use the knife, or break a false wall |
| Hold middle click or E | RB | Spray paint freehand |
| 1 to 8 | LB, with ◄ ► to choose | Stamp: left, ahead, right, cross, skull, ring, eye, riddle |
| Mouse wheel | ▲ ▼ | Paint colour |
| H, M | B, Y | Use a medkit, read a map scroll |
| C | Press in the right stick | Camera lock on or off: after a second without looking around, the view eases back level and behind you |
| P | View | Save a picture. The file name holds the maze's seed and where you stood |
| Esc | Menu | Pause |

The game switches as soon as you touch the other one, and shows PlayStation and Nintendo button names for those controllers. It needs a controller that the browser recognises as a standard gamepad.

## How it fits together

- `src/maze` is pure logic with no rendering: generating mazes, ray casts, what goes where on a floor, the rules of rune circles, traps, relics, loot, deeds, scent and difficulty, and the narrator's descriptions. The tests cover this, plus the camera lock and the controller.
- `src/world` draws a floor: walls, baked torchlight, paint, rune circles, traps, false walls, pickups, projectiles, particles.
- `src/actors` holds the player, camera, skeletons and Minotaur.
- `src/game.ts` runs one floor. `src/main.ts` handles menus, saving and the frame loop.
- Floor size, monsters, supplies, traps and hidden rooms are set in `src/maze/floors.ts`, and the four difficulties in `src/maze/difficulty.ts`. Colours and light are in `src/world/themes.ts`.

Add `?seed=123` to the address to get the same mazes every time. `?test` exposes the game to scripts and stops the clock.

## Assets

- Characters and props: [KayKit](https://kaylousberg.com) Dungeon, Adventurers and Skeletons packs by Kay Lousberg, CC0.
- Wall and floor textures, stencils, tapestries, icons, key art, title video, music and sound effects: generated with OpenArt for this game.
- Fonts: Pirata One and IM Fell English, both under the SIL Open Font License.

The scripts in `tools/` turn the raw downloads into the files in `public/`. You only need them to change the art.
