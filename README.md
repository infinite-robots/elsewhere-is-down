# Elsewhere Is Down

A small first-person world inspired by M. C. Escher's lithograph *Relativity* (1953):
one stairwell, three gravities at right angles, and faceless figures who each keep to
their own "down". It is an original building in the spirit of the print, not a copy of it.

## Run it

It is plain static files (no build step, no network access, no secrets). ES modules need
to be served over http, so from this folder:

```sh
python3 -m http.server 8000
# then open http://localhost:8000/
```

Any static file server works (`npx serve`, nginx, GitHub Pages, ...). Needs a browser
with WebGL 2.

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

## How the place works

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

Things to find: all three floors, the three belvederes (reaching all three ends the
walk with the house seen whole), six curios (one in each garden, one in each study behind
the galleries), and the trick of boarding a flight as "the other walker" from the low wall
beside its foot.

## Options (URL parameters)

| Parameter | Effect |
| --- | --- |
| `?fps=1` | show frame rate, buffer size, quality tier and GL renderer |
| `?q=high` / `?q=low` | force the quality tier (low = steadier strokes, one-tap static shadows) |
| `?scale=0.5` | fix the render scale and turn off automatic adaptation |
| `?shadows=live` / `static` / `0` | shadow map every frame / once / off |
| `?auto=1` | skip the title screen (no pointer capture; drag to look) |

Quality adapts on its own: if frames run long it first freezes the shadow map, then
lowers the render scale, then switches to the low tier. Software renderers (SwiftShader,
llvmpipe) are detected and start at the low tier with a small buffer.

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
src/main.js             boot, game loop, input, quality tiers, UI flow
src/world.js            the architecture: geometry, colliders, seams, figures, curios
src/geom.js             mesh builder, 3-fold symmetry helpers, arches
src/player.js           walker: axis-aligned collision, step-up, gravity quarter-turns
src/materials.js        lithograph surface shader (hatching anchored to surfaces)
src/post.js             print pass: ink contours, crayon grain, paper
src/figures.js          the faceless inhabitants and the curios
src/audio.js            synthesised sound (Shepard-tone room, footsteps, bells)
vendor/                 three.js r170 (MIT), the only dependency
```

There is no build output because there is no build: the folder is the deployable site.
