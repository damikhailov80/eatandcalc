// Prints a QR code that opens the dev build on this Metro server (scan with the phone camera).
// Expo prints its own QR only in an interactive terminal; under `npm run dev` (concurrently) it doesn't,
// so this script prints one then. `--force` prints it anyway.
import { networkInterfaces } from 'node:os';
import QRCode from 'qrcode';

const PORT = 8081;
const SCHEME = 'exp+eatandcalc';

const interactive = process.stdin.isTTY && process.stdout.isTTY;
if (interactive && !process.argv.includes('--force')) process.exit(0);

/** The LAN address Metro is reachable at (REACT_NATIVE_PACKAGER_HOSTNAME wins, like in Expo). */
function lanHost() {
  if (process.env.REACT_NATIVE_PACKAGER_HOSTNAME) return process.env.REACT_NATIVE_PACKAGER_HOSTNAME;
  const all = Object.entries(networkInterfaces()).flatMap(([name, list]) =>
    (list ?? []).filter((a) => a.family === 'IPv4' && !a.internal).map((a) => ({ name, address: a.address })),
  );
  return (all.find((a) => a.name === 'en0') ?? all[0])?.address ?? 'localhost';
}

const metro = `http://${lanHost()}:${PORT}`;
const url = `${SCHEME}://expo-development-client/?url=${encodeURIComponent(metro)}`;
const qr = await QRCode.toString(url, { type: 'terminal', small: true });
console.log(`\n${qr}\nDev build: ${url}\nMetro: ${metro}\n`);
