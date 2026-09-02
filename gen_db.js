const fs = require('fs'); const oldCode = fs.readFileSync('db_dump.js', 'utf8'); console.log(oldCode.length);
