import fs from 'fs';
const html = fs.readFileSync('Index.html', 'utf8');
const re = /<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/g;
let m, i = 0, bad = 0;
while ((m = re.exec(html))) { i++; const code = m[1]; if (!code.trim()) continue; try { new Function(code); } catch (e) { bad++; console.log('script #' + i + ' SYNTAX ERROR: ' + e.message); } }
console.log(bad ? 'FAIL' : 'inline JS OK');
process.exit(bad ? 1 : 0);
