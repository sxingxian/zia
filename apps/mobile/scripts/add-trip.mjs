// What stands beside the web app: the page of a shared trip (apps/trip) under /trip/, and /join, which is the web app with
// a picture and words of its own for the preview in a chat app. The code itself comes after #, so no server ever sees it.
import { cpSync, readFileSync, writeFileSync } from 'node:fs';
const dist = new URL('../dist/', import.meta.url);
cpSync(new URL('../../trip/dist/', import.meta.url), new URL('trip/', dist), { recursive: true });

const plain = readFileSync(new URL('index.html', dist), 'utf8');
if (!plain.includes('</head>')) throw new Error('index.html has no head');
// For when the app is open inside Superior Niko (public/niko-frame.js)
const page = plain.replace('</head>', '<script src="/niko-frame.js" defer></script></head>');
writeFileSync(new URL('index.html', dist), page);
const meta = [['og:type', 'website'], ['og:site_name', 'Zia'], ['og:title', 'You are invited to Zia'], ['og:description', 'See each other on a live 3D map.'],
  ['og:image', 'https://ziaapp.midnightpoetry.studio/trip/preview.jpg'], ['og:image:width', '1200'], ['og:image:height', '630']]
  .map(([p, c]) => `<meta property="${p}" content="${c}">`).join('');
writeFileSync(new URL('join.html', dist), page.replace('</head>', `<meta name="robots" content="noindex"><meta name="referrer" content="no-referrer"><meta name="twitter:card" content="summary_large_image">${meta}</head>`));
