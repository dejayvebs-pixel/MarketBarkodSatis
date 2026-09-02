const fs = require('fs');
const path = require('path');
const Database = require('better-sqlite3');
const crypto = require('crypto');

let electronApp = null;
try {
    const electron = require('electron');
    if (typeof electron === 'object' && electron.app) {
        electronApp = electron.app;
    }
} catch (e) {
    electronApp = null;
}

let dbPath;
let db;

function initDb(customPath) {
    let userDataPath = '';
    if (customPath) {
        dbPath = customPath;
    } else if (process.env.TEST_DB_PATH) {
        dbPath = process.env.TEST_DB_PATH;
    } else if (electronApp && typeof electronApp.getPath === 'function') {
        userDataPath = electronApp.getPath('userData');
        dbPath = path.join(userDataPath, 'market_data.sqlite');
    } else {
        userDataPath = __dirname;
        dbPath = path.join(__dirname, 'market_data.sqlite');
    }

    const isNewDb = !fs.existsSync(dbPath);
    
    db = new Database(dbPath);
    db.pragma('journal_mode = WAL');
    db.pragma('synchronous = NORMAL');
    db.pragma('temp_store = MEMORY');
    db.pragma('mmap_size = 300000000');

    db.exec(`
        CREATE TABLE IF NOT EXISTS products (barcode TEXT PRIMARY KEY, data TEXT);
        CREATE INDEX IF NOT EXISTS idx_products_barcode ON products(barcode);
        CREATE TABLE IF NOT EXISTS sales (id TEXT PRIMARY KEY, data TEXT);
        CREATE TABLE IF NOT EXISTS customers (id TEXT PRIMARY KEY, data TEXT);
        CREATE TABLE IF NOT EXISTS customer_transactions (id TEXT PRIMARY KEY, customerId TEXT, data TEXT);
        CREATE TABLE IF NOT EXISTS invoices (id TEXT PRIMARY KEY, data TEXT);
        CREATE TABLE IF NOT EXISTS suppliers (id TEXT PRIMARY KEY, data TEXT);
        CREATE TABLE IF NOT EXISTS supplier_transactions (id TEXT PRIMARY KEY, supplierId TEXT, data TEXT);
        CREATE TABLE IF NOT EXISTS users (id TEXT PRIMARY KEY, username TEXT, data TEXT);
        CREATE TABLE IF NOT EXISTS settings (id INTEGER PRIMARY KEY CHECK (id = 1), data TEXT);
    `);

    const oldJsonPath = path.join(userDataPath || path.dirname(dbPath), 'market_data.json');
    if (fs.existsSync(oldJsonPath)) {
        try {
            console.log("Eski JSON veritabanı bulundu. SQLite'a göç başlatılıyor...");
            const content = fs.readFileSync(oldJsonPath, 'utf8');
            const data = JSON.parse(content);
            
            const insertProduct = db.prepare('INSERT OR IGNORE INTO products (barcode, data) VALUES (?, ?)');
            const insertSale = db.prepare('INSERT OR IGNORE INTO sales (id, data) VALUES (?, ?)');
            const insertCustomer = db.prepare('INSERT OR IGNORE INTO customers (id, data) VALUES (?, ?)');
            const insertCustTx = db.prepare('INSERT OR IGNORE INTO customer_transactions (id, customerId, data) VALUES (?, ?, ?)');
            const insertInvoice = db.prepare('INSERT OR IGNORE INTO invoices (id, data) VALUES (?, ?)');
            const insertSupplier = db.prepare('INSERT OR IGNORE INTO suppliers (id, data) VALUES (?, ?)');
            const insertSuppTx = db.prepare('INSERT OR IGNORE INTO supplier_transactions (id, supplierId, data) VALUES (?, ?, ?)');
            const insertUser = db.prepare('INSERT OR IGNORE INTO users (id, username, data) VALUES (?, ?, ?)');
            const updateSettings = db.prepare('INSERT OR REPLACE INTO settings (id, data) VALUES (1, ?)');

            db.transaction(() => {
                if (data.products) data.products.forEach(p => insertProduct.run(String(p.barcode), JSON.stringify(p)));
                if (data.sales) data.sales.forEach(s => insertSale.run(String(s.id), JSON.stringify(s)));
                if (data.customers) data.customers.forEach(c => insertCustomer.run(String(c.id), JSON.stringify(c)));
                if (data.customer_transactions) data.customer_transactions.forEach(t => insertCustTx.run(String(t.id), String(t.customerId), JSON.stringify(t)));
                if (data.invoices) data.invoices.forEach(i => insertInvoice.run(String(i.id), JSON.stringify(i)));
                if (data.suppliers) data.suppliers.forEach(s => insertSupplier.run(String(s.id), JSON.stringify(s)));
                if (data.supplier_transactions) data.supplier_transactions.forEach(t => insertSuppTx.run(String(t.id), String(t.supplierId), JSON.stringify(t)));
                if (data.users) data.users.forEach(u => insertUser.run(String(u.id), u.username, JSON.stringify(u)));
                if (data.settings) updateSettings.run(JSON.stringify(data.settings));
            })();
            
            const backupPath = path.join(userDataPath || path.dirname(dbPath), 'market_data_eski_yedek.json');
            fs.renameSync(oldJsonPath, backupPath);
            console.log("Göç tamamlandı. Eski dosya yedeklendi:", backupPath);
        } catch(err) {
            console.error("Göç sırasında hata oluştu!", err);
        }
    } else if (isNewDb) {
        const insertUser = db.prepare('INSERT OR IGNORE INTO users (id, username, data) VALUES (?, ?, ?)');
        const defaultPasswordHash = crypto.createHash('sha256').update('7201908999454321299761692315').digest('hex');
        const adminUser = {
            id: 'master_admin',
            username: 'admin',
            passwordHash: defaultPasswordHash,
            role: 'admin',
            name: 'Master Yönetici',
            permissions: ['settings-group-general', 'settings-group-quick-products', 'settings-group-scale', 'settings-group-pos', 'settings-group-touch', 'settings-group-cashier', 'settings-group-backup', 'inventory-view', 'reports-view', 'customers-view', 'invoices-view'],
            createdAt: Date.now()
        };
        insertUser.run(adminUser.id, adminUser.username, JSON.stringify(adminUser));
        
        const updateSettings = db.prepare('INSERT OR REPLACE INTO settings (id, data) VALUES (1, ?)');
        updateSettings.run("{}");
    }
    
    console.log("SQLite Database initialized at:", dbPath);
}

function ensureDb() {
    if (!db) initDb();
}

const productOps = {
    getAll: () => {
        ensureDb();
        if (!db._getAllProdsStmt) db._getAllProdsStmt = db.prepare('SELECT data FROM products');
        return db._getAllProdsStmt.all().map(r => JSON.parse(r.data));
    },
    getByBarcode: (barcode) => {
        ensureDb();
        if (barcode === undefined || barcode === null) return null;
        
        if (!db._getByBcStmt) db._getByBcStmt = db.prepare('SELECT data FROM products WHERE barcode = ?');
        let row = db._getByBcStmt.get(String(barcode).trim());
        
        if (row) return JSON.parse(row.data);
        
        if (!db._getAllProdsStmt) db._getAllProdsStmt = db.prepare('SELECT data FROM products');
        const products = db._getAllProdsStmt.all().map(r => JSON.parse(r.data));
        const searchBc = String(barcode).trim();
        for (const p of products) {
            if (p.extraBarcodes && p.extraBarcodes.includes(searchBc)) {
                return p;
            }
        }
        return null;
    },
    addOrUpdate: (product, originalBarcode) => {
        ensureDb();
        const searchBarcode = originalBarcode || product.barcode;
        
        if (!db._getByBcStmt) db._getByBcStmt = db.prepare('SELECT data FROM products WHERE barcode = ?');
        const row = db._getByBcStmt.get(String(searchBarcode));
        
        let updatedProduct;
        if (row) {
            updatedProduct = { ...JSON.parse(row.data), ...product };
        } else {
            updatedProduct = { ...product, createdAt: Date.now() };
        }
        
        if (!db._insertProdStmt) db._insertProdStmt = db.prepare('INSERT OR REPLACE INTO products (barcode, data) VALUES (?, ?)');
        db._insertProdStmt.run(String(updatedProduct.barcode), JSON.stringify(updatedProduct));
        
        return true;
    },
    bulkAddOrUpdate: (products) => {
        ensureDb();
        const keyMap = {
            'barkod': 'barcode', 'barcode': 'barcode',
            'ürün adı': 'name', 'urun adi': 'name', 'urun_adi': 'name', 'ad': 'name', 'adı': 'name', 'name': 'name',
            'fiyat': 'price', 'price': 'price',
            'alış fiyatı': 'buyPrice', 'alis fiyati': 'buyPrice', 'alis_fiyati': 'buyPrice', 'alışfiyatı': 'buyPrice', 'alisfiyati': 'buyPrice', 'buyprice': 'buyPrice', 'buy_price': 'buyPrice', 'purchaseprice': 'buyPrice', 'maliyet': 'buyPrice', 'alış': 'buyPrice',
            'stok': 'stock', 'stock': 'stock',
            'birim': 'unit', 'unit': 'unit',
            'kdv': 'kdv',
            'kategori': 'category', 'category': 'category',
            'kritik stok': 'criticalStock', 'kritikstok': 'criticalStock', 'kritik_stok': 'criticalStock', 'criticalstock': 'criticalStock', 'critical_stock': 'criticalStock',
            'ek barkodlar': 'extraBarcodes', 'ek barkod': 'extraBarcodes', 'ekbarkodlar': 'extraBarcodes', 'ek_barkodlar': 'extraBarcodes', 'extrabarcodes': 'extraBarcodes'
        };

        const tx = db.transaction((prods) => {
            const stmtGet = db.prepare('SELECT data FROM products WHERE barcode = ?');
            const stmtInsert = db.prepare('INSERT OR REPLACE INTO products (barcode, data) VALUES (?, ?)');
            
            prods.forEach(rawProd => {
                const mappedProd = {};
                Object.keys(rawProd).forEach(key => {
                    const normalizedKey = key.trim().toLowerCase();
                    const targetKey = keyMap[normalizedKey];
                    if (targetKey) mappedProd[targetKey] = rawProd[key];
                });

                if (mappedProd.barcode === undefined || mappedProd.barcode === null) return;
                const barcodeStr = String(mappedProd.barcode).trim();
                if (!barcodeStr) return;

                const cleanProd = { barcode: barcodeStr };
                if (mappedProd.name !== undefined && mappedProd.name !== null) cleanProd.name = String(mappedProd.name).trim();
                if (mappedProd.price !== undefined && mappedProd.price !== null) cleanProd.price = parseFloat(mappedProd.price) || 0;
                if (mappedProd.buyPrice !== undefined && mappedProd.buyPrice !== null) cleanProd.buyPrice = parseFloat(mappedProd.buyPrice) || 0;
                if (mappedProd.stock !== undefined && mappedProd.stock !== null) cleanProd.stock = parseFloat(mappedProd.stock) || 0;
                if (mappedProd.unit !== undefined && mappedProd.unit !== null) cleanProd.unit = String(mappedProd.unit).trim();
                if (mappedProd.kdv !== undefined && mappedProd.kdv !== null) cleanProd.kdv = parseInt(mappedProd.kdv, 10) || 0;
                if (mappedProd.category !== undefined && mappedProd.category !== null) cleanProd.category = String(mappedProd.category).trim();
                if (mappedProd.criticalStock !== undefined && mappedProd.criticalStock !== null) cleanProd.criticalStock = parseFloat(mappedProd.criticalStock) || 0;
                
                if (mappedProd.extraBarcodes !== undefined && mappedProd.extraBarcodes !== null) {
                    let extraBarcodes = [];
                    if (Array.isArray(mappedProd.extraBarcodes)) extraBarcodes = mappedProd.extraBarcodes.map(b => String(b).trim()).filter(Boolean);
                    else if (typeof mappedProd.extraBarcodes === 'string') extraBarcodes = mappedProd.extraBarcodes.split(',').map(b => b.trim()).filter(Boolean);
                    else extraBarcodes = [String(mappedProd.extraBarcodes).trim()].filter(Boolean);
                    cleanProd.extraBarcodes = extraBarcodes.slice(0, 20);
                }

                const existingRow = stmtGet.get(cleanProd.barcode);
                let newProduct;
                if (existingRow) {
                    newProduct = { ...JSON.parse(existingRow.data), ...cleanProd };
                } else {
                    newProduct = {
                        barcode: cleanProd.barcode,
                        name: cleanProd.name || '',
                        price: cleanProd.price || 0,
                        buyPrice: cleanProd.buyPrice || 0,
                        stock: cleanProd.stock || 0,
                        unit: cleanProd.unit || 'adet',
                        kdv: cleanProd.kdv || 0,
                        category: cleanProd.category || 'Diğer',
                        criticalStock: cleanProd.criticalStock !== undefined ? cleanProd.criticalStock : 10,
                        extraBarcodes: cleanProd.extraBarcodes || [],
                        createdAt: Date.now()
                    };
                }
                stmtInsert.run(newProduct.barcode, JSON.stringify(newProduct));
            });
        });
        tx(products);
        return true;
    },
    delete: (barcode) => {
        ensureDb();
        db.prepare('DELETE FROM products WHERE barcode = ?').run(String(barcode));
        return true;
    },
    deleteAll: () => {
        ensureDb();
        db.prepare('DELETE FROM products').run();
        return true;
    },
    deleteMultiple: (barcodes) => {
        ensureDb();
        const tx = db.transaction((bcs) => {
            const stmt = db.prepare('DELETE FROM products WHERE barcode = ?');
            bcs.forEach(bc => stmt.run(String(bc)));
        });
        tx(barcodes);
        return true;
    }
};

const saleOps = {
    getAll: () => {
        ensureDb();
        return db.prepare('SELECT data FROM sales').all().map(r => JSON.parse(r.data));
    },
    create: (total, items, paymentMethod = 'Nakit', cashierName = '', discount = 0) => {
        ensureDb();
        const newSale = { 
            id: Date.now(), 
            total_amount: total, 
            timestamp: new Date().toISOString(), 
            items, 
            paymentMethod,
            cashier: cashierName,
            discount: discount || 0
        };

        const tx = db.transaction(() => {
            db.prepare('INSERT INTO sales (id, data) VALUES (?, ?)').run(String(newSale.id), JSON.stringify(newSale));
            const stmtGet = db.prepare('SELECT data FROM products WHERE barcode = ?');
            const stmtUpdate = db.prepare('UPDATE products SET data = ? WHERE barcode = ?');
            items.forEach(item => {
                const row = stmtGet.get(String(item.barcode));
                if (row) {
                    const product = JSON.parse(row.data);
                    product.stock -= item.quantity;
                    stmtUpdate.run(JSON.stringify(product), product.barcode);
                }
            });
        });
        tx();
        return newSale.id;
    }
};

const customerOps = {
    getAll: () => {
        ensureDb();
        return db.prepare('SELECT data FROM customers').all().map(r => JSON.parse(r.data));
    },
    addOrUpdate: (customer) => {
        ensureDb();
        customer.id = customer.id || Date.now().toString();
        
        const tx = db.transaction(() => {
            const row = db.prepare('SELECT data FROM customers WHERE id = ?').get(String(customer.id));
            if (row) {
                const updated = { ...JSON.parse(row.data), ...customer };
                db.prepare('UPDATE customers SET data = ? WHERE id = ?').run(JSON.stringify(updated), String(updated.id));
            } else {
                customer.createdAt = customer.createdAt || Date.now();
                customer.balance = customer.balance || 0;
                customer.limit = customer.limit || 0;
                
                if (customer.initialDebt && customer.initialDebt > 0) {
                    customer.balance = customer.initialDebt;
                    const txObj = {
                        id: Date.now().toString() + '_init',
                        customerId: customer.id,
                        type: 'debt',
                        amount: customer.initialDebt,
                        date: Date.now(),
                        description: 'Varolan (Açılış) Borcu',
                        cashier: 'Sistem'
                    };
                    db.prepare('INSERT INTO customer_transactions (id, customerId, data) VALUES (?, ?, ?)').run(txObj.id, txObj.customerId, JSON.stringify(txObj));
                    delete customer.initialDebt;
                }
                db.prepare('INSERT INTO customers (id, data) VALUES (?, ?)').run(String(customer.id), JSON.stringify(customer));
            }
        });
        tx();
        return true;
    },
    delete: (id) => {
        ensureDb();
        const tx = db.transaction(() => {
            db.prepare('DELETE FROM customers WHERE id = ?').run(String(id));
            db.prepare('DELETE FROM customer_transactions WHERE customerId = ?').run(String(id));
        });
        tx();
        return true;
    },
    getTransactions: (customerId) => {
        ensureDb();
        return db.prepare('SELECT data FROM customer_transactions WHERE customerId = ?').all(String(customerId)).map(r => JSON.parse(r.data));
    },
    addTransaction: (transaction) => {
        ensureDb();
        transaction.id = transaction.id || Date.now().toString();
        transaction.timestamp = transaction.timestamp || new Date().toISOString();
        
        const tx = db.transaction(() => {
            db.prepare('INSERT INTO customer_transactions (id, customerId, data) VALUES (?, ?, ?)').run(String(transaction.id), String(transaction.customerId), JSON.stringify(transaction));
            const row = db.prepare('SELECT data FROM customers WHERE id = ?').get(String(transaction.customerId));
            if (row) {
                const customer = JSON.parse(row.data);
                if (transaction.type === 'borc') {
                    customer.balance = (customer.balance || 0) + transaction.amount;
                } else if (transaction.type === 'odeme') {
                    customer.balance = (customer.balance || 0) - transaction.amount;
                }
                db.prepare('UPDATE customers SET data = ? WHERE id = ?').run(JSON.stringify(customer), String(customer.id));
            }
        });
        tx();
        return true;
    }
};

const invoiceOps = {
    getAll: () => {
        ensureDb();
        return db.prepare('SELECT data FROM invoices').all().map(r => JSON.parse(r.data));
    },
    getById: (id) => {
        ensureDb();
        const row = db.prepare('SELECT data FROM invoices WHERE id = ?').get(String(id));
        return row ? JSON.parse(row.data) : null;
    },
    create: (invoice) => {
        ensureDb();
        invoice.id = invoice.id || Date.now().toString();
        invoice.timestamp = invoice.timestamp || new Date().toISOString();
        invoice.paymentMethod = invoice.paymentMethod || 'Peşin';
        
        const tx = db.transaction(() => {
            db.prepare('INSERT INTO invoices (id, data) VALUES (?, ?)').run(String(invoice.id), JSON.stringify(invoice));
            
            const stmtGet = db.prepare('SELECT data FROM products WHERE barcode = ?');
            const stmtUpdate = db.prepare('UPDATE products SET data = ? WHERE barcode = ?');
            
            invoice.items.forEach(item => {
                const row = stmtGet.get(String(item.barcode));
                if (row) {
                    const product = JSON.parse(row.data);
                    product.stock = (parseFloat(product.stock) || 0) + (parseFloat(item.quantity) || 0);
                    product.buyPrice = parseFloat(item.purchasePrice || item.buyPrice) || 0;
                    product.purchasePrice = product.buyPrice;
                    if (item.salePrice !== undefined && parseFloat(item.salePrice) > 0) {
                        product.price = parseFloat(item.salePrice) || 0;
                    }
                    stmtUpdate.run(JSON.stringify(product), product.barcode);
                }
            });

            if (invoice.supplierId && invoice.paymentMethod === 'Veresiye') {
                const txObj = {
                    id: invoice.id + '_inv',
                    supplierId: invoice.supplierId,
                    type: 'borc',
                    amount: parseFloat(invoice.totalAmount) || 0,
                    description: `${invoice.invoiceNumber || invoice.id} nolu Fatura ile Borçlanma`,
                    timestamp: invoice.timestamp
                };
                db.prepare('INSERT INTO supplier_transactions (id, supplierId, data) VALUES (?, ?, ?)').run(txObj.id, txObj.supplierId, JSON.stringify(txObj));

                const sRow = db.prepare('SELECT data FROM suppliers WHERE id = ?').get(String(invoice.supplierId));
                if (sRow) {
                    const supplier = JSON.parse(sRow.data);
                    supplier.balance = (supplier.balance || 0) + txObj.amount;
                    db.prepare('UPDATE suppliers SET data = ? WHERE id = ?').run(JSON.stringify(supplier), String(supplier.id));
                }
            }
        });
        tx();
        return invoice.id;
    },
    delete: (id) => {
        ensureDb();
        const tx = db.transaction(() => {
            const invRow = db.prepare('SELECT data FROM invoices WHERE id = ?').get(String(id));
            if (!invRow) return false;
            const invoice = JSON.parse(invRow.data);

            if (invoice.items) {
                const stmtGet = db.prepare('SELECT data FROM products WHERE barcode = ?');
                const stmtUpdate = db.prepare('UPDATE products SET data = ? WHERE barcode = ?');
                invoice.items.forEach(item => {
                    const row = stmtGet.get(String(item.barcode));
                    if (row) {
                        const product = JSON.parse(row.data);
                        product.stock = (parseFloat(product.stock) || 0) - (parseFloat(item.quantity) || 0);
                        stmtUpdate.run(JSON.stringify(product), product.barcode);
                    }
                });
            }

            if (invoice.supplierId && invoice.paymentMethod === 'Veresiye') {
                const transactionId = id + '_inv';
                let txAmount = parseFloat(invoice.totalAmount) || 0;
                
                const sTxRow = db.prepare('SELECT data FROM supplier_transactions WHERE id = ?').get(transactionId);
                if (sTxRow) {
                    txAmount = JSON.parse(sTxRow.data).amount;
                    db.prepare('DELETE FROM supplier_transactions WHERE id = ?').run(transactionId);
                } else {
                    const fbRows = db.prepare('SELECT data FROM supplier_transactions WHERE supplierId = ? AND data LIKE ?').all(invoice.supplierId, '%borc%');
                    for (const fRow of fbRows) {
                        const t = JSON.parse(fRow.data);
                        if (t.description && (t.description.includes(invoice.invoiceNumber || '') || t.description.includes(invoice.id))) {
                            txAmount = t.amount;
                            db.prepare('DELETE FROM supplier_transactions WHERE id = ?').run(t.id);
                            break;
                        }
                    }
                }
                
                const sRow = db.prepare('SELECT data FROM suppliers WHERE id = ?').get(String(invoice.supplierId));
                if (sRow) {
                    const supplier = JSON.parse(sRow.data);
                    supplier.balance = (supplier.balance || 0) - txAmount;
                    db.prepare('UPDATE suppliers SET data = ? WHERE id = ?').run(JSON.stringify(supplier), String(supplier.id));
                }
            }

            db.prepare('DELETE FROM invoices WHERE id = ?').run(String(id));
            return true;
        });
        return tx();
    },
    update: (id, updatedInvoice) => {
        ensureDb();
        const tx = db.transaction(() => {
            const invRow = db.prepare('SELECT data FROM invoices WHERE id = ?').get(String(id));
            if (!invRow) return false;
            const oldInvoice = JSON.parse(invRow.data);

            const stmtGet = db.prepare('SELECT data FROM products WHERE barcode = ?');
            const stmtUpdate = db.prepare('UPDATE products SET data = ? WHERE barcode = ?');
            
            if (oldInvoice.items) {
                oldInvoice.items.forEach(item => {
                    const row = stmtGet.get(String(item.barcode));
                    if (row) {
                        const product = JSON.parse(row.data);
                        product.stock = (parseFloat(product.stock) || 0) - (parseFloat(item.quantity) || 0);
                        stmtUpdate.run(JSON.stringify(product), product.barcode);
                    }
                });
            }

            if (oldInvoice.supplierId && oldInvoice.paymentMethod === 'Veresiye') {
                const transactionId = id + '_inv';
                let txAmount = parseFloat(oldInvoice.totalAmount) || 0;
                
                const sTxRow = db.prepare('SELECT data FROM supplier_transactions WHERE id = ?').get(transactionId);
                if (sTxRow) {
                    txAmount = JSON.parse(sTxRow.data).amount;
                    db.prepare('DELETE FROM supplier_transactions WHERE id = ?').run(transactionId);
                } else {
                    const fbRows = db.prepare('SELECT data FROM supplier_transactions WHERE supplierId = ? AND data LIKE ?').all(oldInvoice.supplierId, '%borc%');
                    for (const fRow of fbRows) {
                        const t = JSON.parse(fRow.data);
                        if (t.description && (t.description.includes(oldInvoice.invoiceNumber || '') || t.description.includes(oldInvoice.id))) {
                            txAmount = t.amount;
                            db.prepare('DELETE FROM supplier_transactions WHERE id = ?').run(t.id);
                            break;
                        }
                    }
                }
                
                const sRow = db.prepare('SELECT data FROM suppliers WHERE id = ?').get(String(oldInvoice.supplierId));
                if (sRow) {
                    const supplier = JSON.parse(sRow.data);
                    supplier.balance = (supplier.balance || 0) - txAmount;
                    db.prepare('UPDATE suppliers SET data = ? WHERE id = ?').run(JSON.stringify(supplier), String(supplier.id));
                }
            }

            if (updatedInvoice.items) {
                updatedInvoice.items.forEach(item => {
                    const row = stmtGet.get(String(item.barcode));
                    if (row) {
                        const product = JSON.parse(row.data);
                        product.stock = (parseFloat(product.stock) || 0) + (parseFloat(item.quantity) || 0);
                        product.buyPrice = parseFloat(item.purchasePrice || item.buyPrice) || 0;
                        product.purchasePrice = product.buyPrice;
                        if (item.salePrice !== undefined && parseFloat(item.salePrice) > 0) {
                            product.price = parseFloat(item.salePrice) || 0;
                        }
                        stmtUpdate.run(JSON.stringify(product), product.barcode);
                    }
                });
            }

            if (updatedInvoice.supplierId && updatedInvoice.paymentMethod === 'Veresiye') {
                const txObj = {
                    id: id + '_inv',
                    supplierId: updatedInvoice.supplierId,
                    type: 'borc',
                    amount: parseFloat(updatedInvoice.totalAmount) || 0,
                    description: `${updatedInvoice.number || updatedInvoice.id} nolu Fatura ile Borçlanma`,
                    timestamp: updatedInvoice.timestamp || new Date().toISOString()
                };
                db.prepare('INSERT INTO supplier_transactions (id, supplierId, data) VALUES (?, ?, ?)').run(txObj.id, txObj.supplierId, JSON.stringify(txObj));

                const sRow = db.prepare('SELECT data FROM suppliers WHERE id = ?').get(String(updatedInvoice.supplierId));
                if (sRow) {
                    const supplier = JSON.parse(sRow.data);
                    supplier.balance = (supplier.balance || 0) + txObj.amount;
                    db.prepare('UPDATE suppliers SET data = ? WHERE id = ?').run(JSON.stringify(supplier), String(supplier.id));
                }
            }

            updatedInvoice.id = id;
            updatedInvoice.timestamp = updatedInvoice.timestamp || oldInvoice.timestamp || new Date().toISOString();
            db.prepare('UPDATE invoices SET data = ? WHERE id = ?').run(JSON.stringify(updatedInvoice), String(id));
            
            return true;
        });
        return tx();
    }
};

const supplierOps = {
    getAll: () => {
        ensureDb();
        return db.prepare('SELECT data FROM suppliers').all().map(r => JSON.parse(r.data));
    },
    addOrUpdate: (supplier) => {
        ensureDb();
        supplier.id = supplier.id || Date.now().toString();
        const tx = db.transaction(() => {
            const row = db.prepare('SELECT data FROM suppliers WHERE id = ?').get(String(supplier.id));
            if (row) {
                const updated = { ...JSON.parse(row.data), ...supplier };
                db.prepare('UPDATE suppliers SET data = ? WHERE id = ?').run(JSON.stringify(updated), String(updated.id));
            } else {
                supplier.createdAt = supplier.createdAt || Date.now();
                supplier.balance = supplier.balance || 0;
                db.prepare('INSERT INTO suppliers (id, data) VALUES (?, ?)').run(String(supplier.id), JSON.stringify(supplier));
            }
        });
        tx();
        return true;
    },
    delete: (id) => {
        ensureDb();
        const tx = db.transaction(() => {
            db.prepare('DELETE FROM suppliers WHERE id = ?').run(String(id));
            db.prepare('DELETE FROM supplier_transactions WHERE supplierId = ?').run(String(id));
        });
        tx();
        return true;
    },
    getTransactions: (supplierId) => {
        ensureDb();
        return db.prepare('SELECT data FROM supplier_transactions WHERE supplierId = ?').all(String(supplierId)).map(r => JSON.parse(r.data));
    },
    addTransaction: (transaction) => {
        ensureDb();
        transaction.id = transaction.id || Date.now().toString();
        transaction.timestamp = transaction.timestamp || new Date().toISOString();
        
        const tx = db.transaction(() => {
            db.prepare('INSERT INTO supplier_transactions (id, supplierId, data) VALUES (?, ?, ?)').run(String(transaction.id), String(transaction.supplierId), JSON.stringify(transaction));
            
            const row = db.prepare('SELECT data FROM suppliers WHERE id = ?').get(String(transaction.supplierId));
            if (row) {
                const supplier = JSON.parse(row.data);
                if (transaction.type === 'borc') {
                    supplier.balance = (supplier.balance || 0) + transaction.amount;
                } else if (transaction.type === 'odeme') {
                    supplier.balance = (supplier.balance || 0) - transaction.amount;
                }
                db.prepare('UPDATE suppliers SET data = ? WHERE id = ?').run(JSON.stringify(supplier), String(supplier.id));
            }
        });
        tx();
        return true;
    }
};

const settingsOps = {
    get: () => {
        ensureDb();
        const row = db.prepare('SELECT data FROM settings WHERE id = 1').get();
        return row ? JSON.parse(row.data) : {};
    },
    save: (settings) => {
        ensureDb();
        const row = db.prepare('SELECT data FROM settings WHERE id = 1').get();
        const current = row ? JSON.parse(row.data) : {};
        const updated = { ...current, ...settings };
        db.prepare('INSERT OR REPLACE INTO settings (id, data) VALUES (1, ?)').run(JSON.stringify(updated));
        return true;
    }
};

const userOps = {
    getAll: () => {
        ensureDb();
        return db.prepare('SELECT data FROM users').all().map(r => JSON.parse(r.data));
    },
    addOrUpdate: (user) => {
        ensureDb();
        if (user.password) {
            user.passwordHash = crypto.createHash('sha256').update(user.password).digest('hex');
            delete user.password;
        }

        user.id = user.id || Date.now().toString();
        
        const tx = db.transaction(() => {
            const row = db.prepare('SELECT data FROM users WHERE id = ?').get(String(user.id));
            if (row) {
                const updated = { ...JSON.parse(row.data), ...user };
                db.prepare('UPDATE users SET username = ?, data = ? WHERE id = ?').run(updated.username, JSON.stringify(updated), String(updated.id));
            } else {
                user.createdAt = user.createdAt || Date.now();
                db.prepare('INSERT INTO users (id, username, data) VALUES (?, ?, ?)').run(String(user.id), user.username, JSON.stringify(user));
            }
        });
        tx();
        return true;
    },
    delete: (id) => {
        ensureDb();
        const users = db.prepare('SELECT id FROM users').all();
        if (users.length > 1) {
            db.prepare('DELETE FROM users WHERE id = ?').run(String(id));
            return true;
        }
        return false;
    },
    verifyUser: (username, password, role) => {
        ensureDb();
        const hash = crypto.createHash('sha256').update(password).digest('hex');
        const row = db.prepare('SELECT data FROM users WHERE username = ?').get(username);
        if (row) {
            const user = JSON.parse(row.data);
            if (user.passwordHash === hash) {
                if (role && user.role !== role) return null;
                return { id: user.id, username: user.username, role: user.role, name: user.name, permissions: user.permissions || [] };
            }
        }
        return null;
    }
};

function clearCache() {
    // No-op in sqlite
}

function resetDatabase() {
    ensureDb();
    const currentSettings = settingsOps.get();
    const currentUsers = userOps.getAll();
    
    const tx = db.transaction(() => {
        db.prepare('DELETE FROM products').run();
        db.prepare('DELETE FROM sales').run();
        db.prepare('DELETE FROM customers').run();
        db.prepare('DELETE FROM customer_transactions').run();
        db.prepare('DELETE FROM invoices').run();
        db.prepare('DELETE FROM suppliers').run();
        db.prepare('DELETE FROM supplier_transactions').run();
        db.prepare('DELETE FROM users').run();
        db.prepare('DELETE FROM settings').run();
        
        const insertUser = db.prepare('INSERT INTO users (id, username, data) VALUES (?, ?, ?)');
        currentUsers.forEach(u => insertUser.run(String(u.id), u.username, JSON.stringify(u)));
        
        db.prepare('INSERT INTO settings (id, data) VALUES (1, ?)').run(JSON.stringify(currentSettings));
    });
    tx();
    return true;
}

function getAllData() {
    ensureDb();
    return {
        products: productOps.getAll(),
        sales: saleOps.getAll(),
        customers: customerOps.getAll(),
        customer_transactions: db.prepare('SELECT data FROM customer_transactions').all().map(r=>JSON.parse(r.data)),
        invoices: invoiceOps.getAll(),
        suppliers: supplierOps.getAll(),
        supplier_transactions: db.prepare('SELECT data FROM supplier_transactions').all().map(r=>JSON.parse(r.data)),
        users: userOps.getAll(),
        settings: settingsOps.get()
    };
}

module.exports = { initDb, productOps, saleOps, customerOps, invoiceOps, supplierOps, settingsOps, userOps, clearCache, resetDatabase, getAllData };
