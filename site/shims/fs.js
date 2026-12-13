// "Files" are entries in this browser's own storage.
const key = p => 'daybreak:' + String(p).replace(/^\/app\//, '');
const ls = localStorage;
const fs = {
  mkdirSync() {}, rmSync() {}, readdirSync: () => [],
  existsSync: p => ls.getItem(key(p)) !== null,
  readFileSync(p) { const v = ls.getItem(key(p)); if (v === null) throw new Error('not found'); return v; },
  writeFileSync(p, v) {
    try { ls.setItem(key(p), v); } catch { throw new Error('This browser’s storage is full or switched off, so Daybreak can’t save. Private windows often do this.'); }
  },
  renameSync(a, b) { const v = ls.getItem(key(a)); ls.removeItem(key(a)); fs.writeFileSync(b, v); },
};
export default fs;
