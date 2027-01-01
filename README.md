# Eye Rhythm Studio 

One web app for rhythm-game-style eye animation videos, with two views:

- **Note Studio**: build the notes on a two-lane timeline.
- **Eye Renderer**: turn the notes and music into a video.

Switch with the buttons at the top left. Both views share one project, so your
notes and music are already there when you switch. A render keeps going while you
work in the other view.

## Start it

You need [Node.js](https://nodejs.org) 22.12 or newer (22 or 24 LTS).

- **Windows:** double-click `start.bat`.
- **Mac or Linux:** `npm install`, then `npm start`.

The window then lists the addresses:

| Address | Who can open it |
| --- | --- |
| `http://localhost:5173` | This computer |
| `http://192.168.x.x:5173` | Anything on the same Wi-Fi |
| `https://192.168.x.x:5443` | Same Wi-Fi, needed to **export video** from a phone or another computer |

Keep the window open while you use the app. Ctrl+C stops it.

## Let anyone on the internet open it

A `192.168.x.x` address only works on your own Wi-Fi. For everyone else:

- **Windows:** double-click `share.bat`.
- **Mac or Linux:** `npm run share`.

It prints an `https://….trycloudflare.com` link (the first run downloads
Cloudflare's tunnel tool). Good to know:

- Anyone who has the link can use the app. They cannot see your files or your
  saved work; theirs stays in their own browser.
- The link works only while the window stays open, and changes each time.
- For a permanent link, run `npm run build` and upload the `dist/` folder to a
  static host such as Netlify, Cloudflare Pages or GitHub Pages.

## If another device cannot connect

1. Both devices must be on the same Wi-Fi (guest networks often block this).
2. When Windows asks about Node.js, choose **Allow** for private networks.
   Your Wi-Fi also has to be set as a **Private** network in Windows settings.
3. On the `https` address the browser warns about the certificate, because this
   computer made it itself. Choose **Advanced**, then continue. This is once per
   device.

## Make a video

1. In **Note Studio**, press **Import audio**, or **Demo** to try a built-in song.
2. Set **BPM**. Use **Metronome** to check it and **Set beat 1 at playhead** if
   the first beat is not at 0:00.
3. Add notes:
   - **Draw** tool: click a lane, or drag for a sustained note.
   - **Tap along**: play and press **F** (left) or **J** (right).
   - **Import MIDI**, or **Suggest (estimate)** and then fix by ear.
4. Switch to **Eye Renderer** and choose the look (Scene, Eyes, Blink, Notes).
5. Press **Render video** under the preview. The video plays in the same spot and
   **Save video** appears where Render was.

## Right-click menu

Right-click the timeline, or press and hold on a touch screen.

- **On a note:** delete, cut, copy, paste, duplicate, move to the other eye, swap
  eyes, sustained or short, snap to grid, note type, colour, play from here.
- **On an empty spot:** add a note, paste here, play from here, move the
  playhead, set beat 1, select all, undo and redo.

## Keyboard shortcuts (Note Studio)

| Key | Action |
| --- | --- |
| Space / Home | Play or pause / go to start |
| F, J | Tap a left or right note |
| D, V, H | Draw, Select, Pan |
| Ctrl/Cmd + C, X, V, D, A | Copy, cut, paste, duplicate, select all |
| Ctrl/Cmd + Z, Shift + Z | Undo, redo |
| Delete | Remove selection |
| Arrows | Nudge in time or change lane |
| Q | Snap to grid |
| + / - | Zoom |
| Shift + F10 | Open the menu |

Hold **Alt** while dragging to ignore snapping. **Ctrl + mouse wheel** zooms.

## Sharing projects

**Export JSON** saves the notes and **Open JSON** (or **Import chart**) loads
them. The format is described in [`docs/chart-schema.md`](docs/chart-schema.md).
The JSON does not contain the music, so send the audio file with it.

Work is autosaved in each browser separately. `localhost`, the `192.168`
addresses and the public link each count as a different place, so use JSON to move
a project between them. Import the audio again after a reload.

## Limits

- Video export needs a current Chrome or Edge (recommended), Firefox 130+ or
  Safari 26+. Which sizes work depends on the device; the app checks first.
- 4K uses a lot of memory. On a computer, tick **Write straight to a file on
  disk** for long videos.
- Keep the tab open while exporting.
- At 30 fps a picture lasts 33 ms. Use 60 fps for fast charts.
- Presets do not include uploaded images.
- Audio up to 200 MB, charts 10 MB (20,000 notes), MIDI 5 MB, images 20 MB.

## Without installing anything

`ready-to-open/eye-rhythm-studio.html` is the whole app in one file. Open it in
Chrome or Edge. It has no network address, so it cannot be shared this way.

## For developers

| Command | Result |
| --- | --- |
| `npm run dev` | Development server with live reload |
| `npm test` | Unit tests |
| `npm run typecheck` | TypeScript check |
| `npm run build` | Production site in `dist/` |
| `npm run build:single` | One file in `dist-single/` |

`PORT` and `HTTPS_PORT` change the ports.

```
app/            the shell: view switcher and shared project
note-studio/    timeline editor, MIDI import, waveform, tests
eye-renderer/   3D highway, eyes, video export, tests
shared/         chart format, blink timing, audio, demo song
docs/           chart format, JSON Schema, example chart
server.mjs      local network server and public sharing
```

Built with React, TypeScript, Vite, Tailwind CSS, Three.js, the Web Audio API and
[Mediabunny](https://mediabunny.dev).
