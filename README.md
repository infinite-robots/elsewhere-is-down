# Elsewhere Is Down

A small first-person escape game set inside M. C. Escher's pictures. The house is the
stairwell of *Relativity* (1953): three gravities at right angles, and faceless figures
who each keep to their own "down". Off it open three rooms, each built on a different
way of lying to the eye: the mill of *Waterfall* (1961), the stair of *Ascending and
Descending* (1960), and an Ames room. Find the three bars of an impossible triangle,
one in each room, fit them to the locked door, and walk out of the picture. It is an
original building in the spirit of the prints, not a copy of them.

## Run it

It is plain static files (no build step, no secrets, and no network access apart from
the visitor counter described under [Deploying](#deploying)). ES modules need to be
served over http, so from this folder:

```sh
npm run dev          # in the repository; or: python3 -m http.server 8000
# then open http://localhost:8000/
```

`npm run dev` needs Node (tested on 22) and nothing installed. Any other static file
server works too (`python3 -m http.server 8000`, `npx serve`, nginx, ...); with those
the browser console shows one harmless 404 for `/_vercel/insights/script.js`, which only
exists on Vercel. Needs a browser with WebGL 2.

Every path the game itself loads is relative (`style.css`, `src/...`, `vendor/...`), so
the folder also works from a sub-path. The one absolute URL is that analytics script.

## Controls

| Input | Action |
| --- | --- |
| `W` `A` `S` `D` / arrows | walk |
| mouse | look (click the picture to capture the pointer, `Esc` releases it and pauses) |
| `Shift` | hurry |
| `V` | step back from the print: see the whole house from outside, with yourself in it |
| `M` | sound on/off |
| `P` | pause |
| `R` | return to the start |
| touch | left thumb walks, right thumb looks, `view` button steps back |

## The game

You start in the hall facing the way out: a double door under the gallery, locked, with
an empty triangle carved over it. The triangle (bottom right of the screen) fills in as
you find its bars.

- Each of the three floors has one **low arched door with a triangle over it**, in the
  far wall beyond that floor's tower. The tablet over the arch shows which bar is inside.
- Walk close to a bar to take it. Come back to the locked door with all three: the bars
  set themselves into the triangle, the door opens, and past it is the margin of the
  print. Keep walking.
- Trying the door early tells you how many bars are still missing. `P` shows the goal.

Where things are, if you want it spelled out:

| Bar | Floor | Room | Where in the room |
| --- | --- | --- | --- |
| pale | first (the floor you start on) | Waterfall | on a plinth at the head of the fall, reached by walking the whole aqueduct |
| grey | second (follow the carpet in the hall's corner up the wall) | the endless stair | on a plinth on the third landing |
| dark | third | the crooked room | on a plinth in the far left corner |

The six curios and three belvederes from the first version are still there as extras
and are counted on the pause and ending cards.

## The three rooms

- **Waterfall.** Water leaves the wheel, runs along a channel that slopes downhill all
  the way round a court, and arrives two storeys above where it started, to fall on the
  wheel again. Walk beside it: you go down two steps and never up one, pass through the
  mill tower, and come out high above the court. The tower is where it happens. Its
  corridor bends twice round a pier, and between the bends you are moved to an identical
  corridor one storey and a half higher. The two are drawn from the same geometry with
  the same pen strokes, so there is nothing to see. At the head of the fall you can step
  off beside the spout and land where you began.
- **Ascending and Descending.** A square stair of four flights that only climbs, and
  brings you back to the door you came in by. It is one turn of a spiral drawn three
  times; finishing a turn sets you back one turn. The walkers on it never arrive either.
- **The crooked room.** From its doorway it is a plain square room with a giant in one
  corner and a child in the other. Walk in and the floor tilts, the far wall runs away
  to the left, and the two turn out to be the same size. The room is a perspective
  transformation of a square one about the eye of someone standing in the door, so from
  there (and only there) every line falls where the square room's would.

## How the house works

- The hall is the inside corner of a cube. Each of the three faces that meet at that
  corner is the floor for one gravity and a wall for the other two.
- A **carpet that runs across a floor and on up a wall** marks a seam. Walk straight
  into the wall and the room turns over under you: the wall is now the floor.
- Every stair rises at 45 degrees, so each riser is a tread for another gravity. Two
  walkers can use the same flight at once, one of them at right angles to the other.
- In the middle, three stairs meet in "the knot": climb one, cross the landing into the
  wall, and you come *down* the next flight to a different floor without ever turning round.
- Each floor has a tower. Its sides are roads: step onto one at the base, walk up it,
  and tip over the top edge onto the belvedere.

Extras to find: the three belvederes, six curios (one in each garden, one in each study
behind the galleries), and the trick of boarding a flight as "the other walker" from the
low wall beside its foot.

The inhabitants are solid whichever way up they are. They plant each foot on a tread
when they climb, and if you stand in their way they wait a moment, then turn round.

## Options (URL parameters)

| Parameter | Effect |
| --- | --- |
| `?fps=1` | show frame rate, buffer size, quality tier and GL renderer |
| `?q=high` / `?q=low` | force the quality tier (low = steadier strokes, one-tap static shadows) |
| `?scale=0.5` | fix the render scale and turn off automatic adaptation |
| `?shadows=live` / `static` / `0` | shadow map every frame / once / off |
| `?auto=1` | skip the title screen (no pointer capture; drag to look) |
| `?adapt=1` | let a software renderer adapt like a GPU instead of using its fixed small buffer |

Quality adapts on its own: if frames run long it first freezes the shadow map, then
lowers the render scale, then switches to the low tier. Before each step down it times
how long a frame actually takes to draw. If drawing is quick and frames are still far
apart, the display is setting the pace (a 30 Hz screen, a power-saving mode), and
quality is left alone. Software renderers (SwiftShader, llvmpipe) are detected and
start at the low tier with a small buffer.

## Performance notes

On a GPU the high tier is meant to hold 60 fps; the pixel shader is the cost, so the
render scale is the lever if it does not. Without a GPU, start Chrome on Mesa's llvmpipe
rather than SwiftShader, which is roughly five times slower here:

```sh
google-chrome --use-gl=angle --use-angle=gl --ignore-gpu-blocklist http://localhost:8000/
```

## Layout

```
index.html, style.css   shell, title screen, HUD
src/main.js             boot, game loop, input, quality tiers, the door, UI flow
src/world.js            the house: geometry, colliders, seams, figures, curios
src/rooms.js            the three illusion rooms and the way out
src/geom.js             mesh builder, 3-fold symmetry helpers, arches
src/player.js           walker: axis-aligned collision, step-up, gravity quarter-turns, warps
src/materials.js        lithograph surface shader (hatching anchored to surfaces)
src/post.js             print pass: ink contours, crayon grain, paper
src/figures.js          the faceless inhabitants (foot planting, two-bone legs) and the curios
src/audio.js            synthesised sound (Shepard-tone room, footsteps, falling water, bells)
vendor/                 three.js r170 (MIT), the only dependency
```

There is no build output because there is no build: the folder is the deployable site.

## Deploying

The site is set up for [Vercel](https://vercel.com)'s Git integration. Import the
repository as a new Vercel project and accept the defaults: `vercel.json` already sets
the framework preset to "Other", skips the install and build steps, and serves the
repository root. After that, every push to `main` deploys to production and every pull
request gets a preview deployment.

Files that exist for the repository rather than the game:

```
vercel.json             Vercel project settings (static site, no install, no build)
.vercelignore           keeps scripts/ and .github/ out of the deployed site
package.json            npm scripts; the only package is a dev dependency of the smoke check
scripts/dev-server.mjs  `npm run dev`: static server with a stand-in for the analytics script
scripts/smoke.mjs       `npm test`: loads the site in headless Chrome and walks a few steps
.github/workflows/      runs the smoke check on pushes to main and on pull requests
```

### Visitor counts

`index.html` loads [Vercel Web Analytics](https://vercel.com/docs/analytics) with a
script tag (no package needed for plain HTML). It counts page views only once Web
Analytics is enabled for the project in the Vercel dashboard and the site has been
deployed again; until then the script request is a 404 and nothing is recorded.

### Smoke check

```sh
npm install
npm test
```

This needs Google Chrome installed (set `CHROME_PATH` if it is not in the usual place).
It fails on any console error, uncaught exception or failed request, if the walker does
not move when `W` is held, or if the analytics tag is missing from `index.html`.
