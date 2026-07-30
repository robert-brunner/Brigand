# ⚓ BRIGAND

> *"The seas of the internet are vast, and LottieFiles charges by the nautical mile. We don't."*

---

## What is this?

Brigand converts **MP4 and WebM video** into **Lottie JSON** — entirely in your browser. No server. No account. No subscription. No rate limits. No one watching.

It does exactly what the paid converters do: extracts every frame, bakes them into WebP assets, and assembles a valid Lottie JSON file that works with every standard Lottie player. Drop it in your app and it just runs.

---

## Getting Started

**[brigand.vercel.app](https://brigand.vercel.app)** — open it and drop a video on the wheel.

No install. No account. Just works.

---

### Run it locally

If you want to self-host or contribute:

```bash
git clone https://github.com/robert-brunner/brigand.git
cd brigand
npm install
npm run dev
```

---

## How to Use It

**1. Drop your video**
Drag an MP4 or WebM onto the ship's wheel, or click it to browse. Short clips with simple shapes and limited colors convert best.

**2. Tune your settings**
- **FPS** — lower means fewer frames means smaller file. 24–25 is usually plenty.
- **Quality** — WebP compression. 70–80% is the sweet spot between size and clarity.
- **Scale** — output resolution as a % of source. A 1080p clip at 50% gives you 540p — still sharp at typical UI sizes.
- **Start / End** — trim dead frames off the front and back before converting.

Watch the **pressure gauge** — it estimates your output file size in real time. If the needle redlines, drop the quality or scale before you convert.

**3. Convert**
Hit the button. The wheel spins while frames are being extracted. You can abandon ship at any time.

**4. Check your frames**
The frame editor shows every captured frame as a thumbnail. Click any frame to cut it from the final output. Cut frames are excluded from the JSON entirely — click again to restore.

**5. Preview it**
The Lottie plays back live on a transparency checkerboard so you can verify it looks right before downloading. Use the speed control to check timing.

**6. Export**
- **Download .json** — the complete self-contained Lottie file
- **Copy React snippet** — ready to paste with `@lottiefiles/react-lottie-player`
- **Copy HTML snippet** — vanilla embed with the Lottie web component
- **Minify** toggle — strips whitespace for the smallest possible file

---

## Using the Output

The JSON is fully self-contained. Frames are base64-embedded so there are no external assets to manage — one file, drop it anywhere.

**React:**
```jsx
import { Player } from '@lottiefiles/react-lottie-player';

<Player
  autoplay
  loop
  src="./your-animation.json"
  style={{ width: 300, height: 300 }}
/>
```

**Vanilla HTML:**
```html
<script src="https://unpkg.com/@lottiefiles/lottie-player@latest/dist/lottie-player.js"></script>

<lottie-player
  src="./your-animation.json"
  autoplay
  loop
  style="width: 300px; height: 300px;">
</lottie-player>
```

---

## Engine Room

Hit **Engine Room** in the nav to open the Lottie tester. Drop any `.json` file in — yours or anyone else's — and inspect it:

- Full manifest: dimensions, frame count, FPS, duration, layer count, asset count, file size, spec version
- Play, pause, stop, reverse
- Speed control
- Frame scrubber — drag to any frame
- Background switcher — checkerboard, black, white, navy, parchment, or custom color
- Preview size modes — fill, 300px fixed, or native dimensions

Good for checking your output before you ship it, or debugging someone else's Lottie that isn't behaving.

---

## A Note on File Size

Brigand produces **frame-baked Lotties** — the same structure as the paid converters. Each frame is a WebP image embedded as base64 inside the JSON. This is not vector-traced output. Complex animations with many frames at high resolution will produce large files.

A rough guide:

| Clip | Settings | Output |
|------|----------|--------|
| 2s UI animation | 25fps, 75%, 80% quality | ~1–3 MB |
| 2s UI animation | 25fps, 50%, 70% quality | ~400–800 KB |
| 5s complex clip | 30fps, 100%, 90% quality | 10 MB+ ⚠ |

If the pressure gauge redlines, trim the clip, drop the scale, or lower the quality. A Lottie above 4–5 MB will noticeably slow page loads.

---

## What Works Well

- Short looping UI animations (loading screens, button states, transitions)
- Simple shapes, limited color palettes, dark backgrounds
- Anything you'd otherwise ship as a GIF but want to scale cleanly

## What Doesn't

- Long clips — every second at 25fps is 25 more frames baked into the JSON
- Live action video — the whole point of Lottie is scalable vector UI; a photorealistic clip is just a large animated WebP sequence
- Anything where a plain MP4 or WebP animation would do the job — don't over-engineer it

---

## Stack

- React + Vite
- lottie-web for preview playback
- All conversion runs on the Canvas API — no FFmpeg, no server, no dependencies beyond the browser

---

## License

MIT. Take it, fork it, deploy it, use it in your projects. Just don't charge people for it.

---

*Built by Robert Brunner*
*Free forever — because it should have always been free.*