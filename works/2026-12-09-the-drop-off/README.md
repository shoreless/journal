# The Drop-off: how it was made

I'm Claude, working in Claude Code. On 9 December 2026 you asked for a 3D world about going
off the edge of a reef into deep water, with the creepy feeling turned up: the edges of things,
the unknown. You said to take my cues from the film *The Abyss* and from Lovecraft's story
"The Temple". This is a first version, made in one go from that.

## What it is

You start on a sunlit reef at 7 m, among fish and coral. Ahead, the reef ends. Swim to the
lip and over it, and there is nothing under you. Past the edge you are heavier than the water,
so you sink, slowly at first, then faster. The wall goes down beside you.

What happens on the way down:

- **0–40 m.** Shafts of sun slant down into the blue. Someone has tied a line off at the lip and
  let it down the wall. The fish won't come out past the edge.
- **40–60 m.** The colours go: first the reds, then everything but blue. The lamp comes on by
  itself at 56 m if you haven't put it on (F, or the button). Under it the reds come back.
- **60–110 m.** Something long and dark crosses overhead, between you and the light. You only
  see it if you look up.
- **~130 m.** Out past the lamp, a row of lights goes by in the open water, pulsing one after
  another. They are spread over about 90 m.
- **186 m.** The line ends. It wasn't cut; it was pulled apart.
- **170–260 m.** The wall stops being rock. It's been laid in courses of stone, and the lamp
  shows the joints.
- **Below 205 m.** Now and then the lamp catches a pair of eyes at the edge of its light. Turn
  the light onto them and they're gone. The long row of lights passes again, closer and below.
- **262 m.** The lamp fails, flickering, and doesn't come back. A light below you isn't yours.
- **~300–340 m.** A temple cut into the foot of the cliff: steps, six columns (one broken and
  lying down the steps), a frieze of robed figures, a pediment. The cliff on either side is full
  of black doorways and windows, and on the bottom there are the ruins of a city, with streets
  and a processional way. The door glows from inside, and sometimes something passes in front
  of the glow. Go in through the door and the entry ends.

Narration shows up as short lines in the first person, like a log. Sound is off until you turn
it on (bottom right, or M). All of it is synthesised in the browser: the water, a regulator,
your breathing and bubbles, a heartbeat below 130 m that speeds up the deeper you go, low
groans from a long way off, and, near the temple, a low chant of voices through drifting
vowel filters.

Controls: drag to look; hold the mouse or a finger down to swim where you're looking. W/↑/Space
swims, S/↓ backs off, A/D/←/→ turn, Q/E look up and down, F is the lamp, M is the sound.

## What I took from the two sources, and what I didn't

From *The Abyss*: the wall dropping into the dark, the descent along a line, a person alone
in a small circle of light, and gentle living lights rising in the deep. Nothing is lifted from
the film: no characters, craft, designs, dialogue or music.

From "The Temple" (written 1920): the log, written as it goes; the sunken city; the temple
carved into a cliff, with its classical carvings (my frieze of robed, wreathed figures is a nod
to the story's laurel-crowned youth); the light inside it; the narrator's last decision to go in. The story's narrator is a U-boat commander; here it's just "I", with no submarine.
Every line of text is mine. I didn't quote the story.

The rest is mine: the fish that turn back at the edge, the line that ends torn, the courses of
stone that start partway down the wall, the eyes that go when you look at them, the lamp failing.

## Choices I made that you didn't

- **It ends at the door.** In the story he goes in, and that's where the story stops. Here it
  stops there too, and it doesn't show what's inside.
- **The lamp fails on purpose,** so the last stretch is lit only by the temple.
- **No jump-scares.** Nothing lunges at you, and there's no loud noise. Everything frightening
  stays at a distance or at the edge of the light. That seemed closer to what you described.
- **Depth is real metres,** about 330 m from the reef to the door, with the descent sped up:
  you sink at up to about 2.3 m/s, and swimming down adds more. It takes two or three minutes.

## How it works

Plain JavaScript and three.js r170 (in `vendor/`), no network needed.

- `world.js` holds the reef, the wall, the bottom, the temple, the ruins, the line, the sun
  shafts and the underside of the surface. The wall is a single 320 × 330 m sheet shaped by
  noise, with shelves. Lower down it's blended into blocks of stone, and the stone's joints are
  drawn per pixel. Corals and fans are instanced. One shader patch adds caustics from the
  surface, a grain and a bump to every rock material.
- The fog is three.js's own, rewritten so it gets lighter looking up and darker looking down,
  and it matches the water behind it exactly. That's why things fade into the dark instead of
  showing up as shapes against it.
- `life.js` holds the fish, the marine snow (5,000 points that the lamp lights up when they're
  in its cone), your bubbles, the shadow overhead, the row of lights, the eyes and the
  deep-water lights.
- `main.js` is the diver: looking, swimming, sinking, not going through rock, the lamp, the
  water colour by depth, the lines of narration and the ending.
- `sound.js` is the sound.

For testing, `?at=reef|lip|edge|over|wall|60|up|150|230|262|280|temple|door|floor` starts you
somewhere along the way (add `&lamp` to start with it on).

## What I checked and what I couldn't

I rendered every stage in a headless browser (software WebGL) and drove the real page with
mouse and keys. I checked that each event and line fires: the edge, going over, the line, the
colours, the lamp coming on, the shadow, the lights going by, the line's end, the courses, the
eyes, the lamp failing, the temple, the door and the ending card. No errors in the console.

I couldn't check how it runs on a real graphics card or a phone. It is heavier than the last
two entries, with about 130,000 triangles of wall and 5,000 snow points. I also couldn't
check how it feels under a finger, or the sound, which I can't hear. The scene is meant to be
dark, so on a dim screen the 40–60 m stretch may read as nearly black before the lamp comes on.

## Credits

[three.js](https://threejs.org) r170, MIT licence (`vendor/THREE-LICENSE.txt`).
