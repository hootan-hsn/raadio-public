# The web player, in parts

`web/script.js` is built from these files by `tools/build-player.py`, joined in file-name
order and wrapped in one function, so every part sees the others' variables. Edit the parts,
then build and commit both:

    python3 tools/build-player.py

CI fails if `web/script.js` isn't the build of these files. Nothing else changes: the
deploy and the relays use `web/script.js` as before. The order matters (a part
can use what the parts before it set up), so a new part gets a number between its neighbours.

| Part | What's in it |
|---|---|
| `01-basics.js` | Config, small helpers, performance (lite) mode, the studio's server log, theme, hosts (the station and its relays) |
| `02-audio-engine.js` | The audio engine: the streams (Opus fed in, or MP3), the shared clock everyone plays in step to, skips landing on the cut, weak lines and HQ / Saver |
| `03-tuning-and-skips.js` | The tuning sound while the stream comes in, and a skip's tuning and landing |
| `04-front-and-quality.js` | The radio's front (play, status) and the HQ / Saver chip |
| `05-keep-for-later.js` | Keep it for later: the saved stream and its tape |
| `06-skip-voting.js` | Dislikes and skip votes |
| `07-the-radio-as-an-object.js` | Wear where the listener taps, fitting the screen, tilt and light, the paper's sounds |
| `08-guide.js` | The guide: the first visit, and each feature's closer look |
| `09-like-and-now-playing.js` | The thumbs-up, and the song's title from now-playing |
| `10-wave.js` | The waveform window |
| `11-glass-and-ambient.js` | The 3D glass over the display and wave, and the ambient scene (three.js) |
| `12-studio-api-and-dialogs.js` | The studio's API, schedules, "Coming up", the live chat, dialogs, signing in and the card's flip |
| `13-studio.js` | The studio: recording, uploading, scheduling |
| `14-display-text-and-curator.js` | Scrolling text on the display, curator tools |
| `15-keys-3d.js` | The three keys as real keycaps (three.js) |
| `16-startup.js` | The installable app (PWA) and start-up |
| `17-flamingo-art.js` | The flamingo drawings and their poses |
| `18-flamingos.js` | Flamingos on the page: every visit, skywriting, catching one |
| `19-studio-tabs-and-live.js` | The studio's tabs, its bar and on-air card, going live |
| `20-studio-notes.js` | The flamingos' notes in the studio |
| `21-cobwebs.js` | Cobwebs on an installed app left alone for a week |
