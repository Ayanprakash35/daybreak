const join = (...a) => { const out = []; for (const s of a.join('/').split('/')) { if (s === '..') out.pop(); else if (s && s !== '.') out.push(s); } return '/' + out.join('/'); };
export default { join, resolve: join, dirname: p => p.replace(/\/[^/]*$/, '') || '/' };
