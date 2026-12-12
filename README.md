# San Ventura Mini

A small open-city driving game that runs in the browser. The city is three blocks of downtown, the seafront and the pier from the Metropolis: San Ventura project, using its Blender-built buildings and street props.

![Driving through downtown](screenshot.jpg)

## Play

It is a static site, so any web server works.

- **Windows:** double-click `play.bat` (needs [Node.js](https://nodejs.org)). It opens http://localhost:5311.
- **Anything else:** run `node server.js` and open http://localhost:5311.

## Controls

| Key | Action |
|---|---|
| WASD or arrows | Move / drive |
| Mouse | Look around |
| Shift | Run |
| Space | Jump / handbrake |
| F | Get in or out of a car |
| E | Start a job / use the garage |
| H | Horn |
| M | Big map |
| N | Skip two hours |
| Esc or P | Pause |

## What is in it

- Walk, run, jump, take any car and drive it.
- Traffic that follows signals and stop signs, and pedestrians.
- Police "heat" with five levels: lose them, or get busted and fined.
- Four jobs: Parcel Dash, Cab Shift, Grid Sprint and Hot Wheels.
- A garage, 18 gold tokens, a day/night cycle, a minimap and a big map.

## Folders

- `src/` the game code
- `assets/` the converted models (GLB), textures and the world layout
- `tools/` the scripts that cut the city slice and convert the Blender FBX exports
- `vendor/three/` [three.js](https://threejs.org) (MIT licence)
