const db = require('./database.js'); db.initDb(); console.log('Products:', db.productOps.getAll().length);
