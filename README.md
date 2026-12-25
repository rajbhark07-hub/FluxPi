# Flux π — Synthwave Hyperspace Tunnel Arcade for Pi Network

A lightweight, 60 FPS mobile-first synthwave tunnel runner inspired by *Smash Hit*, built with **React + Vite + Tailwind CSS + HTML5 2D Pseudo-3D Canvas** and integrated with **Pi Network SDK v2** (`Pi.authenticate`, `Pi.createPayment` U2A, and `Pi.openShareDialog`).

## Gameplay Mechanics
- **Tap to Aim & Fire:** Tap/click anywhere to launch an **EMP Energy Orb** directly toward the tapped 3D coordinates.
- **Health = Ammo:** Start with **25 Energy Orbs**. Firing costs `-1` orb; crashing into an unshattered barrier costs `-10` orbs with screen shake and red glitch flash. Game over at `0` orbs.
- **Cyan Energy Crystals & Multishot (`x1`–`x5`):** Hitting crystals grants `+3` orbs. Chaining **10 crystal hits in a row** without missing upgrades Multishot (`x2`, `x3`, `x4`, `x5` orbs per tap). Missing a crystal or crashing resets to `x1`.
- **Shattering Physics & Procedural Audio:** Holographic glass walls, spinning laser gates, and moving pillars shatter into glowing polygonal shards with gravity physics and Web Audio API synthwave sound synthesis.
- **Sector Progression:** Automatic speed and color-palette transitions every **1,000m** (*Sector 1: Midnight Grid*, *Sector 2: Solar Flare*, *Sector 3: Quantum Void*).

## Local Development
```bash
npm install
npm run dev       # Vite HMR preview at http://localhost:5173
```
To test the full Node/Pi API backend locally with the production bundle:
```bash
npm run build
npm start         # Serves built dist/ + /api/* at http://localhost:3000
npm test          # Runs production build + all 8 automated verification suites
```

## Deploying to Vercel & Pi Developer Portal
1. Push this isolated folder (`FluxPi/`) to a **Private** GitHub repository.
2. Import the repository at **https://vercel.com/new** (keep defaults — `vercel.json` configures `"framework": null`, `npm run build`, `dist/` output, `/api/*` serverless routing, and Pi Browser CSP headers).
3. In **Pi Developer Portal** (`https://developers.minepi.com/devconsole`), set your deployed `https://<project>.vercel.app` URL as the app's **Frontend URL**.
4. Copy the domain verification key from Pi Developers into Vercel Environment Variables as `PI_VALIDATION_KEY`, redeploy, and complete domain verification to provision your `https://<subdomain>.pinet.com` URL.
5. Link your **Mainnet App Wallet** in Pi Developers (`Settings → App wallets`), generate your server `PI_NETWORK_API_KEY`, and set `PI_NETWORK_API_KEY` + `PI_PAYMENTS_ENABLED=true` in Vercel Environment Variables (never commit secrets or expose them in client code).
6. *(Optional)* Add `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` in Vercel to switch the leaderboard from localStorage fallback to a live Supabase table (`flux_leaderboard` with columns `id`, `username`, `distance`, `sector`).
