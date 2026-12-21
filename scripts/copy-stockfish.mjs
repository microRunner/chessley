import fs from 'node:fs';
import path from 'node:path';

const srcDir = path.resolve('node_modules/stockfish/src');
const outDir = path.resolve('public/stockfish');

if (!fs.existsSync(srcDir)) {
  console.error('[copy-stockfish] node_modules/stockfish/src not found. Run npm install first.');
  process.exit(1);
}

const files = fs.readdirSync(srcDir);
const jsFile = files.find((f) => f.includes('lite-single') && f.endsWith('.js'));
const wasmFile = files.find((f) => f.includes('lite-single') && f.endsWith('.wasm'));

if (!jsFile || !wasmFile) {
  console.error('[copy-stockfish] Could not locate lite-single Stockfish JS/WASM files in', srcDir);
  process.exit(1);
}

fs.mkdirSync(outDir, { recursive: true });
fs.copyFileSync(path.join(srcDir, jsFile), path.join(outDir, 'stockfish.js'));
fs.copyFileSync(path.join(srcDir, wasmFile), path.join(outDir, 'stockfish.wasm'));

console.log(`[copy-stockfish] Copied ${jsFile} -> public/stockfish/stockfish.js`);
console.log(`[copy-stockfish] Copied ${wasmFile} -> public/stockfish/stockfish.wasm`);
