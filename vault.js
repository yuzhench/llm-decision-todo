// Encryption and merging. Used by the page and by tools/make_vault.mjs.
const enc = new TextEncoder(), dec = new TextDecoder(), C = globalThis.crypto;
export const b64 = a => { let s = ''; const u = new Uint8Array(a); for (let i = 0; i < u.length; i += 32768) s += String.fromCharCode(...u.subarray(i, i + 32768)); return btoa(s); };
export const un64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
export const id = () => b64(C.getRandomValues(new Uint8Array(9))).replace(/[+/]/g, 'x');
export async function derive(password, salt) {
  const k = await C.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveKey']);
  return C.subtle.deriveKey({ name: 'PBKDF2', salt: un64(salt), iterations: 600000, hash: 'SHA-256' }, k, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}
export async function seal(obj, key, salt) {
  const iv = C.getRandomValues(new Uint8Array(12));
  return { version: 1, salt, iv: b64(iv), ciphertext: b64(await C.subtle.encrypt({ name: 'AES-GCM', iv }, key, enc.encode(JSON.stringify(obj)))) };
}
// files kept next to the list (for example the prompt folder): 12-byte IV, then the AES-GCM ciphertext, same key as the list
export async function sealBytes(bytes, key) {
  const iv = C.getRandomValues(new Uint8Array(12)), c = new Uint8Array(await C.subtle.encrypt({ name: 'AES-GCM', iv }, key, bytes)), o = new Uint8Array(12 + c.length);
  o.set(iv); o.set(c, 12); return o;
}
export const openBytes = (u, key) => C.subtle.decrypt({ name: 'AES-GCM', iv: u.subarray(0, 12) }, key, u.subarray(12));
export const open = async (v, key) => JSON.parse(dec.decode(await C.subtle.decrypt({ name: 'AES-GCM', iv: un64(v.iv) }, key, un64(v.ciphertext))));
// Two people can edit at the same time: for each task the newer edit of each field wins, and notes from both are kept.
export function merge(a, b) {
  const out = structuredClone(a);
  if ((b.tokenAt || 0) > (a.tokenAt || 0)) { out.token = b.token; out.tokenAt = b.tokenAt; }
  for (const bp of b.parts) {
    const ap = out.parts.find(p => p.id === bp.id); if (!ap) { out.parts.push(structuredClone(bp)); continue; }
    for (const bg of bp.groups) {
      const ag = ap.groups.find(g => g.id === bg.id); if (!ag) { ap.groups.push(structuredClone(bg)); continue; }
      for (const bt of bg.tasks) {
        const at = ag.tasks.find(t => t.id === bt.id); if (!at) { ag.tasks.push(structuredClone(bt)); continue; }
        for (const f of ['title', 'status', 'owner', 'deleted']) if ((bt.at?.[f] || 0) > (at.at?.[f] || 0)) { at[f] = bt[f]; at.at = { ...at.at, [f]: bt.at[f] }; }
        for (const n of bt.notes || []) if (!(at.notes ||= []).some(x => x.id === n.id)) at.notes.push(n);
        at.notes?.sort((x, y) => x.at - y.at);
      }
      ag.tasks.sort((x, y) => (x.order || 0) - (y.order || 0));
    }
  }
  return out;
}
