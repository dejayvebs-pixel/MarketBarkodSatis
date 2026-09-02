process.on('uncaughtException', e => { console.error('CRASH:', e); process.exit(1); }); require('./main.js');
