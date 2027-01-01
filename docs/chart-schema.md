# Chart format 1.0

A chart is a UTF-8 JSON file. Note Studio writes it and Eye Renderer reads it.
The code in [`shared/chart-schema.ts`](../shared/chart-schema.ts) is the source
of truth for both apps. [`chart.schema.json`](chart.schema.json) is a JSON Schema
for other tools, and [`examples/demo-chart.json`](examples/demo-chart.json) is a
complete chart.

```json
{
  "version": "1.0",
  "projectName": "My Eye Animation",
  "bpm": 120,
  "timeSignature": { "numerator": 4, "denominator": 4 },
  "offset": 0,
  "audio": { "filename": "song.mp3", "duration": 93.4 },
  "notes": [
    { "id": "note-1", "time": 1.5, "lane": "left", "duration": 0, "type": "candy-cane" },
    { "id": "note-2", "time": 2.0, "lane": "right", "duration": 0.75, "type": "sphere", "color": "#ffd166", "scale": 1.3 }
  ]
}
```

## Top level

| Field | Required | Meaning |
| --- | --- | --- |
| `version` | yes | `"1.0"`. Readers accept any `1.x`. |
| `bpm` | yes | 20 to 400. Used for the editing grid, not for note times. |
| `notes` | yes | Up to 20,000 notes. |
| `projectName` | no | Up to 120 characters. Default `"Untitled"`. |
| `timeSignature` | no | `numerator` 1–32; `denominator` 1, 2, 4, 8 or 16. Default 4/4. |
| `offset` | no | Time in seconds of beat 1 of bar 1. Default 0. |
| `audio` | no | `filename` and optional `duration`. The audio itself is **not** embedded. |

## Notes

| Field | Required | Meaning |
| --- | --- | --- |
| `time` | yes | Seconds from the start of the audio at which the note reaches the activation line. 0 to 7200. |
| `lane` | yes | `"left"` (red, left eye) or `"right"` (green, right eye). Left and right are as seen on screen. |
| `duration` | no | Hold length in seconds, 0 to 600. 0 (default) is a short note. |
| `type` | no | `candy-cane` (default), `sphere`, `cube`, `cylinder`, `arrow`, `custom`. |
| `color` | no | `#rrggbb`. Overrides the lane colour. |
| `scale` | no | Size multiplier, 0.25 to 4. |
| `id` | no | Unique string. Missing or repeated ids are replaced on import. |

Times are absolute seconds, so changing `bpm` never moves a note. `offset` only
positions the grid.

When exporting, notes are sorted by time and times are rounded to 0.1 ms.

In Eye Renderer, **Notes → Shape** can either follow each note's `type` or draw
every note with one shape.

## Exporting and importing

Inside the app the two views already share the chart, so this file is only needed
to back up a project or move it to another browser or person.

1. In Note Studio press **Export JSON**.
2. In Eye Renderer press **Import chart** (or drop the file on the page), then
   **Import audio** with the same song.
3. To edit again, use **Open JSON** in Note Studio.

An invalid file is rejected with a list of problems, for example
`Note 3: "lane" must be "left" or "right" (got "middle").`
The chart already loaded stays as it was.

## Changing the format

Add optional fields and raise the minor version (`1.1`). Readers ignore fields
they do not know, and **this also means an older app drops them when it
re-exports**. A change that old readers would misread needs a new major version,
which they refuse.
