'use strict';

const fs = require('fs');
const path = require('path');

const ROOT = __dirname;
const APP_NAME = 'Flux π';
const DIST_DIR = path.join(ROOT, 'dist');
const DIST_INDEX = path.join(DIST_DIR, 'index.html');

async function build() {
  if (!fs.existsSync(DIST_INDEX)) {
    throw new Error(`Missing Vite build output: ${DIST_INDEX}. Run "vite build" before build.js.`);
  }

  fs.mkdirSync(path.join(DIST_DIR, 'privacy'), { recursive: true });
  fs.mkdirSync(path.join(DIST_DIR, 'terms'), { recursive: true });

  const logoSrc = path.join(ROOT, 'logo.jpg');
  if (fs.existsSync(logoSrc)) {
    fs.copyFileSync(logoSrc, path.join(DIST_DIR, 'logo.jpg'));
  }

  fs.writeFileSync(
    path.join(DIST_DIR, 'privacy', 'index.html'),
    `<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${APP_NAME} — Privacy Policy</title><style>body{background:#050816;color:#e8f7ff;font-family:system-ui,sans-serif;max-width:680px;margin:40px auto;padding:0 20px;line-height:1.6}h1,h2{color:#00f0ff}a{color:#00f0ff}</style></head><body><h1>${APP_NAME} Privacy Policy</h1><p>Last updated: 2026</p><h2>1. Data We Access</h2><p>When you sign in with Pi Network inside ${APP_NAME}, we receive your public Pi username and app-scoped Pioneer identifier (<code>uid</code>) solely to display your handle, submit leaderboard distances, and associate optional in-app unlocks.</p><h2>2. Local Storage &amp; Leaderboards</h2><p>Best scores, unlocked orb skins, and verified grant IDs are stored locally in your browser's <code>localStorage</code> and optionally synced to the game leaderboard. We do not sell, rent, or share personal information with third parties.</p><h2>3. Contact</h2><p>Questions regarding ${APP_NAME} privacy may be directed to the developer via the Pi Ecosystem listing page. <a href="/">Return to ${APP_NAME}</a>.</p></body></html>`,
    'utf8'
  );

  fs.writeFileSync(
    path.join(DIST_DIR, 'terms', 'index.html'),
    `<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${APP_NAME} — Terms of Service</title><style>body{background:#050816;color:#e8f7ff;font-family:system-ui,sans-serif;max-width:680px;margin:40px auto;padding:0 20px;line-height:1.6}h1,h2{color:#00f0ff}a{color:#00f0ff}</style></head><body><h1>${APP_NAME} Terms of Service</h1><p>Last updated: 2026</p><h2>1. Use of the App</h2><p>${APP_NAME} is provided "as is" for entertainment within the Pi Network ecosystem.</p><h2>2. Fair Use &amp; In-App Items</h2><p>Scores, checkpoint revives, and cosmetic orb skins have no cash redemption value outside ${APP_NAME}. Abuse, tampering, or automated exploitation of endpoints is prohibited.</p><h2>3. Updates</h2><p>Features and optional Pi integrations may be updated over time. <a href="/">Return to ${APP_NAME}</a>.</p></body></html>`,
    'utf8'
  );

  if (process.env.PI_VALIDATION_KEY && process.env.PI_VALIDATION_KEY.trim()) {
    fs.writeFileSync(path.join(DIST_DIR, 'validation-key.txt'), process.env.PI_VALIDATION_KEY.trim(), 'utf8');
  }

  let totalBytes = 0;
  function walk(dir) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else totalBytes += fs.statSync(full).size;
    }
  }
  walk(DIST_DIR);
  console.log(`Finalized ${APP_NAME} production bundle in dist/ (${(totalBytes / 1024).toFixed(1)} KB total).`);
}

build().catch((err) => {
  console.error(err);
  process.exit(1);
});
