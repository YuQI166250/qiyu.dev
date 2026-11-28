// 用暗号加密圣诞礼物页里的支付宝口令，结果写进 site/gifts/christmas/config.js。
// 仓库是公开的：config.js 里只留加密后的字符串，暗号和口令本身都不写进任何文件。
// 用法：node scripts/lock-gift-code.mjs   （按提示输入暗号和口令）
import { webcrypto as crypto } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { createInterface } from 'node:readline/promises';
import { stdin, stdout } from 'node:process';

const CONFIG = new URL('../site/gifts/christmas/config.js', import.meta.url);
const ITERATIONS = 300000; // 和礼物页里的解密参数保持一致

async function deriveKey(pass, salt) {
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(pass), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt, iterations: ITERATIONS, hash: 'SHA-256' },
    base,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

const rl = createInterface({ input: stdin });
const lines = rl[Symbol.asyncIterator]();
const ask = async (label) => {
  stdout.write(label);
  const { value } = await lines.next();
  return String(value ?? '').trim();
};
const pass = await ask('暗号：');
const code = await ask('支付宝口令：');
rl.close();
if (!pass || !code) {
  console.error('暗号和口令都不能为空。');
  process.exit(1);
}

const salt = crypto.getRandomValues(new Uint8Array(16));
const iv = crypto.getRandomValues(new Uint8Array(12));
const key = await deriveKey(pass, salt);
const data = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(code)));
const locked = 'v1.' + Buffer.concat([salt, iv, data]).toString('base64');

// 立刻解一遍，确认能还原
const raw = Buffer.from(locked.slice(3), 'base64');
const back = new TextDecoder().decode(
  await crypto.subtle.decrypt({ name: 'AES-GCM', iv: raw.subarray(16, 28) }, await deriveKey(pass, raw.subarray(0, 16)), raw.subarray(28)),
);
if (back !== code) {
  console.error('自检失败，没有写入。');
  process.exit(1);
}

let text = await readFile(CONFIG, 'utf8');
if (!/alipayLocked:\s*"[^"]*"/.test(text) || !/alipayCode:\s*"[^"]*"/.test(text)) {
  console.error('config.js 里没找到 alipayLocked / alipayCode 这两项，没有写入。');
  process.exit(1);
}
text = text
  .replace(/alipayLocked:\s*"[^"]*"/, `alipayLocked: "${locked}"`)
  .replace(/alipayCode:\s*"[^"]*"/, 'alipayCode: ""');
await writeFile(CONFIG, text);
console.log('已加密并写入 config.js（明文口令已清空）。她在信封上输入暗号后才会看到口令。');
