const fs = require('fs');
const src = fs.readFileSync('D:/Yazılım Dosyaları/Projeler/MarketBarkodSatis/temp_asar/renderer.js', 'utf8');
const startIdx = src.indexOf('let dbCustomers = [];');
const endIdx = src.indexOf('function setupSupplierFeatures() {');
const snippet = src.substring(startIdx, endIdx);

const destPath = 'D:/Yazılım Dosyaları/Projeler/MarketBarkodSatis/renderer.js';
const dest = fs.readFileSync(destPath, 'utf8');
const targetStr = '// Start\nif (document.readyState === \'loading\') {';
const targetIdx = dest.indexOf(targetStr);

const newDest = dest.substring(0, targetIdx) + snippet + '\n' + dest.substring(targetIdx);
fs.writeFileSync(destPath, newDest, 'utf8');
console.log('Successfully injected recovered code');
