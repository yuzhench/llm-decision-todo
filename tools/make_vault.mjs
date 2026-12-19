// node tools/make_vault.mjs <password file>   Creates data/vault.json from tools/content.mjs. Refuses to overwrite an existing vault.
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { derive, seal, b64 } from '../vault.js';
import content from './content.mjs';
const out = new URL('../data/vault.json', import.meta.url); if (existsSync(out) && !process.argv.includes('--force')) throw Error('data/vault.json exists. Use --force to replace it.');
const pw = readFileSync(process.argv[2], 'utf8').trim(); if (pw.length < 8) throw Error('Password is too short.');
const salt = b64(crypto.getRandomValues(new Uint8Array(16))); writeFileSync(out, JSON.stringify(await seal(content, await derive(pw, salt), salt)));
console.log('wrote data/vault.json');
