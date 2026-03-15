# EDC Tracker

A very small static PWA for tracking the full **Every.Day.Carry** program.

## What it does

- Includes the whole 18-week program
- Shows the next incomplete workout
- Stores progress locally on the device
- Lets you log weight / reps-distance-time / notes per set
- Works offline after first load
- Can be installed to Android as a home-screen app when hosted

## Easiest Android install path

1. Upload this folder to any static host:
   - Netlify Drop
   - Vercel
   - GitHub Pages
   - Cloudflare Pages
2. Open the hosted URL in Chrome on Android
3. Tap **Add to Home Screen** / **Install App**

## Local testing on a laptop

From this folder run one of:

```bash
python -m http.server 8000
```

Then open `http://localhost:8000`

## Important

This app stores data in browser localStorage. Export a backup JSON from inside the app if you want to keep your progress safe.
