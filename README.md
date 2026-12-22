<img src="assets/icon.svg" width="64" height="64" alt="">

# Hollowhorn

Created in [T3 Code](https://t3.codes).

A third-person labyrinth crawl in three.js. Three floors, a flask of glowing paint, a crossbow with too few bolts, and something with horns at the bottom.

**Play it: https://hollowhorn.netlify.app** (you need a mouse and keyboard)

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

## Run it yourself

```sh
npm install
npm run dev      # play at http://localhost:5173
npm run build    # static files in dist/, playable from any web folder
npm test
```

To update the public site, run `netlify deploy --prod`. It builds first, using the settings in `netlify.toml`.

You need a mouse, a keyboard and a browser with WebGL 2.

## Controls

| Key | Does |
| --- | --- |
| W A S D, mouse | Walk, look |
| Hold right click | Walk forward |
| Shift | Sprint (loud, and it wakes things) |
| Space | Dodge |
| Left click | Fire |
| Hold R or middle click | Aim |
| F | Open a chest, or use the knife |
| Hold E | Spray paint freehand |
| 1 to 8 | Stamp: left, ahead, right, cross, skull, ring, eye, riddle |
| Mouse wheel | Paint colour |
| H, M | Use a medkit, read a map scroll |
| C | Camera lock on or off: after a second without mouse movement, the view eases back level and behind you |
| P | Save a picture. The file name holds the maze's seed and where you stood |
| Esc | Pause |

## How it fits together

- `src/maze` is pure logic with no rendering: generating mazes, ray casts, what goes where on a floor, the rules of the rune circles, and the narrator's descriptions. The tests cover this, plus the camera lock.
- `src/world` draws a floor: walls, baked torchlight, paint, rune circles, pickups, projectiles, particles.
- `src/actors` holds the player, camera, skeletons and Minotaur.
- `src/game.ts` runs one floor. `src/main.ts` handles menus, saving and the frame loop.
- Floor size, monsters, supplies and rune circles are set in `src/maze/floors.ts`. Colours and light are in `src/world/themes.ts`.

Add `?seed=123` to the address to get the same mazes every time. `?test` exposes the game to scripts and stops the clock.

## Assets

- Characters and props: [KayKit](https://kaylousberg.com) Dungeon, Adventurers and Skeletons packs by Kay Lousberg, CC0.
- Wall and floor textures, stencils, tapestries, icons, key art, title video, music and sound effects: generated with OpenArt for this game.
- Fonts: Pirata One and IM Fell English, both under the SIL Open Font License.

The scripts in `tools/` turn the raw downloads into the files in `public/`. You only need them to change the art.
