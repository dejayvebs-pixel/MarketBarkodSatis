const fs = require('fs');
const path = require('path');
const { app } = require('electron');

let dbPath;

function initDb() {
    dbPath = path.join(app.getPath('userData'), 'market_data.json');
    if (!fs.existsSync(dbPath)) {
        fs.writeFileSync(dbPath, JSON.stringify(initialData, null, 4));
    }
    console.log("Database initialized at:", dbPath);
}

const initialData = {
    products: [],
    sales: [],
    customers: [],
    customer_transactions: [],
    invoices: [],
    suppliers: [],
    supplier_transactions: [],
    settings: {}
};

let cachedData = null;
let barcodeIndex = new Map();

function rebuildIndex() {
    barcodeIndex.clear();
    if (!cachedData) return;
    cachedData.products.forEach((p, index) => {
        barcodeIndex.set(p.barcode, index);
        if (p.extraBarcodes && Array.isArray(p.extraBarcodes)) {
            p.extraBarcodes.forEach(eb => {
                const trimmedEb = String(eb).trim();
                if (trimmedEb) {
                    barcodeIndex.set(trimmedEb, index);
                }
            });
        }
    });
}

function tryRecoverFromBackup() {
    try {
        const backupDir = path.join(app.getPath('userData'), 'backups');
        if (!fs.existsSync(backupDir)) return null;
        
        const files = fs.readdirSync(backupDir)
            .filter(f => f.startsWith('market_data_backup_') && f.endsWith('.json'))
            .map(f => ({ name: f, path: path.join(backupDir, f), time: fs.statSync(path.join(backupDir, f)).mtime.getTime() }))
            .sort((a, b) => b.time - a.time);
            
        if (files.length > 0) {
            const newestBackup = files[0];
            const content = fs.readFileSync(newestBackup.path, 'utf8');
            const data = JSON.parse(content);
            
            // Yedek formatı: { db: { products, sales, customers, ... } } veya düz { products, sales, ... }
            let source = null;
            if (data.db && data.db.products) {
                source = data.db;
            } else if (data.products) {
                source = data;
            }
            
            if (source && source.products) {
                const recoveredData = {
                    products:               source.products              || [],
                    sales:                  source.sales                 || [],
                    customers:              source.customers             || [],
                    customer_transactions:  source.customer_transactions || [],
                    invoices:               source.invoices              || [],
                    suppliers:              source.suppliers             || [],
                    supplier_transactions:  source.supplier_transactions || [],
                    settings:               source.settings              || {}
                };
                console.log("Database recovered successfully from backup:", newestBackup.name);
                return recoveredData;
            }
        }
    } catch (err) {
        console.error("Yedekten otomatik kurtarma hatası:", err);
    }
    return null;
}

function loadData() {
    if (cachedData) return cachedData;
    
    if (!dbPath) initDb();
    try {
        if (!fs.existsSync(dbPath)) {
            cachedData = JSON.parse(JSON.stringify(initialData));
            return cachedData;
        }
        const content = fs.readFileSync(dbPath, 'utf8');
        cachedData = JSON.parse(content);
        
        rebuildIndex();

        // Veri Yapısı Güncelleme: Eksik veya hatalı alanları düzelt (Self-healing)
        let updated = false;
        if (!cachedData.customers) {
            cachedData.customers = [];
            updated = true;
        }
        if (!cachedData.customer_transactions) {
            cachedData.customer_transactions = [];
            updated = true;
        }
        if (!cachedData.invoices) {
            cachedData.invoices = [];
            updated = true;
        }
        if (!cachedData.suppliers) {
            cachedData.suppliers = [];
            updated = true;
        }
        if (!cachedData.supplier_transactions) {
            cachedData.supplier_transactions = [];
            updated = true;
        }
        if (!cachedData.settings) {
            cachedData.settings = {};
            updated = true;
        }
        cachedData.products.forEach(p => {
            if (p.kdv === undefined) {
                p.kdv = 0;
                updated = true;
            }
            if (p.buyPrice === undefined) {
                p.buyPrice = 0;
                updated = true;
            }
            if (p.extraBarcodes === undefined || p.extraBarcodes === null) {
                p.extraBarcodes = [];
                updated = true;
            } else if (!Array.isArray(p.extraBarcodes)) {
                if (typeof p.extraBarcodes === 'string') {
                    p.extraBarcodes = p.extraBarcodes.split(',').map(eb => eb.trim()).filter(Boolean);
                } else {
                    p.extraBarcodes = [String(p.extraBarcodes).trim()].filter(Boolean);
                }
                updated = true;
            }
        });
        
        if (updated) {
            saveData(cachedData);
        }

        return cachedData;
    } catch (e) {
        console.error("Database load error (bozulma ihtimali var):", e);
        
        // Bozuk dosyayı kurtarma öncesi inceleme için yedekle
        try {
            const corruptedPath = dbPath + '.corrupted_' + Date.now();
            if (fs.existsSync(dbPath)) {
                fs.copyFileSync(dbPath, corruptedPath);
                console.log("Bozuk veritabanı dosyası yedeklendi:", corruptedPath);
            }
        } catch (backupErr) {
            console.error("Bozuk dosyayı yedekleme hatası:", backupErr);
        }

        // Yedekten kurtarmayı dene
        const recovered = tryRecoverFromBackup();
        if (recovered) {
            cachedData = recovered;
            try {
                fs.writeFileSync(dbPath, JSON.stringify(recovered, null, 4), 'utf8');
            } catch (writeErr) {
                console.error("Kurtarılan veriyi asıl dosyaya yazma hatası:", writeErr);
            }
            rebuildIndex();
            return cachedData;
        }

        cachedData = JSON.parse(JSON.stringify(initialData));
        rebuildIndex();
        return cachedData;
    }
}

let writeQueue = null;

function saveData(data) {
    // Önbelleği hemen güncelle, böylece sonraki okumalar güncel veriyi alır
    cachedData = data;
    
    if (!dbPath) initDb();
    
    const content = JSON.stringify(data, null, 4);
    
    if (writeQueue) clearTimeout(writeQueue);
    
    writeQueue = setTimeout(() => {
        const tempPath = dbPath + '.tmp';
        // Önce geçici bir dosyaya yaz (Atomic Write)
        fs.writeFile(tempPath, content, 'utf8', (err) => {
            if (err) {
                console.error("Geçici dosyaya yazma hatası:", err);
                writeQueue = null;
                return;
            }
            // Başarılı ise asıl dosyanın üzerine taşı/ez (Atomic Rename)
            fs.rename(tempPath, dbPath, (renameErr) => {
                if (renameErr) console.error("Geçici dosyayı asıl dosyaya taşırken hata oluştu:", renameErr);
                writeQueue = null;
            });
        });
    }, 50); 
}

const productOps = {
    getAll: () => loadData().products,
    getByBarcode: (barcode) => {
        const data = loadData();
        const index = barcodeIndex.get(barcode);
        return index !== undefined ? data.products[index] : null;
    },
    addOrUpdate: (product, originalBarcode) => {
        const data = loadData();
        const searchBarcode = originalBarcode || product.barcode;
        const index = data.products.findIndex(p => p.barcode === searchBarcode);
        if (index > -1) {
            // Mevcut ürünü güncelle, tarih kalsın
            data.products[index] = { ...data.products[index], ...product };
        } else {
            // Yeni ürün
            data.products.push({ ...product, createdAt: Date.now() });
        }
        saveData(data);
        rebuildIndex();
        return true;
    },
    bulkAddOrUpdate: (products) => {
        const data = loadData();
        
        // Sütun eşleştirici (Türkçe -> İngilizce)
        const keyMap = {
            'barkod': 'barcode',
            'barcode': 'barcode',
            
            'ürün adı': 'name',
            'urun adi': 'name',
            'urun_adi': 'name',
            'ad': 'name',
            'adı': 'name',
            'name': 'name',
            
            'fiyat': 'price',
            'price': 'price',
            
            'alış fiyatı': 'buyPrice',
            'alis fiyati': 'buyPrice',
            'alis_fiyati': 'buyPrice',
            'alışfiyatı': 'buyPrice',
            'alisfiyati': 'buyPrice',
            'buyprice': 'buyPrice',
            'buy_price': 'buyPrice',
            'purchaseprice': 'buyPrice',
            'maliyet': 'buyPrice',
            'alış': 'buyPrice',
            
            'stok': 'stock',
            'stock': 'stock',
            
            'birim': 'unit',
            'unit': 'unit',
            
            'kdv': 'kdv',
            
            'kategori': 'category',
            'category': 'category',
            
            'kritik stok': 'criticalStock',
            'kritikstok': 'criticalStock',
            'kritik_stok': 'criticalStock',
            'criticalstock': 'criticalStock',
            'critical_stock': 'criticalStock',
            
            'ek barkodlar': 'extraBarcodes',
            'ek barkod': 'extraBarcodes',
            'ekbarkodlar': 'extraBarcodes',
            'ek_barkodlar': 'extraBarcodes',
            'extrabarcodes': 'extraBarcodes'
        };

        products.forEach(rawProd => {
            // Türkçe/harf duyarsız başlıkları normalize et
            const mappedProd = {};
            Object.keys(rawProd).forEach(key => {
                const normalizedKey = key.trim().toLowerCase();
                const targetKey = keyMap[normalizedKey];
                if (targetKey) {
                    mappedProd[targetKey] = rawProd[key];
                }
            });

            // Barkod yoksa ürünü işlemeyi atla
            if (mappedProd.barcode === undefined || mappedProd.barcode === null) {
                return;
            }

            const barcodeStr = String(mappedProd.barcode).trim();
            if (!barcodeStr) return;

            // Normalize edilmiş ürün nesnesi oluştur (sadece gelen alanları içerir)
            const cleanProd = { barcode: barcodeStr };
            
            if (mappedProd.name !== undefined && mappedProd.name !== null) {
                cleanProd.name = String(mappedProd.name).trim();
            }
            if (mappedProd.price !== undefined && mappedProd.price !== null) {
                cleanProd.price = parseFloat(mappedProd.price) || 0;
            }
            if (mappedProd.buyPrice !== undefined && mappedProd.buyPrice !== null) {
                cleanProd.buyPrice = parseFloat(mappedProd.buyPrice) || 0;
            }
            if (mappedProd.stock !== undefined && mappedProd.stock !== null) {
                cleanProd.stock = parseFloat(mappedProd.stock) || 0;
            }
            if (mappedProd.unit !== undefined && mappedProd.unit !== null) {
                cleanProd.unit = String(mappedProd.unit).trim();
            }
            if (mappedProd.kdv !== undefined && mappedProd.kdv !== null) {
                cleanProd.kdv = parseInt(mappedProd.kdv, 10) || 0;
            }
            if (mappedProd.category !== undefined && mappedProd.category !== null) {
                cleanProd.category = String(mappedProd.category).trim();
            }
            if (mappedProd.criticalStock !== undefined && mappedProd.criticalStock !== null) {
                cleanProd.criticalStock = parseFloat(mappedProd.criticalStock) || 0;
            }
            
            if (mappedProd.extraBarcodes !== undefined && mappedProd.extraBarcodes !== null) {
                let extraBarcodes = [];
                if (Array.isArray(mappedProd.extraBarcodes)) {
                    extraBarcodes = mappedProd.extraBarcodes.map(b => String(b).trim()).filter(Boolean);
                } else if (typeof mappedProd.extraBarcodes === 'string') {
                    extraBarcodes = mappedProd.extraBarcodes.split(',').map(b => b.trim()).filter(Boolean);
                } else {
                    extraBarcodes = [String(mappedProd.extraBarcodes).trim()].filter(Boolean);
                }
                cleanProd.extraBarcodes = extraBarcodes.slice(0, 20);
            }

            const index = data.products.findIndex(p => p.barcode === cleanProd.barcode);
            if (index > -1) {
                // Mevcut ürünü güncelle (gelmeyen alanları koru)
                data.products[index] = { ...data.products[index], ...cleanProd };
            } else {
                // Yeni ürün oluşturuluyorsa varsayılanları doldur
                const newProduct = {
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
                data.products.push(newProduct);
            }
        });
        saveData(data);
        rebuildIndex();
        return true;
    },
    delete: (barcode) => {
        const data = loadData();
        data.products = data.products.filter(p => p.barcode !== barcode);
        saveData(data);
        rebuildIndex();
        return true;
    },
    deleteAll: () => {
        const data = loadData();
        data.products = [];
        saveData(data);
        rebuildIndex();
        return true;
    },
    deleteMultiple: (barcodes) => {
        const data = loadData();
        data.products = data.products.filter(p => !barcodes.includes(p.barcode));
        saveData(data);
        rebuildIndex();
        return true;
    }
};

const saleOps = {
    getAll: () => loadData().sales,
    create: (total, items, paymentMethod = 'Nakit', cashierName = '', discount = 0) => {
        const data = loadData();
        const newSale = { 
            id: Date.now(), 
            total_amount: total, 
            timestamp: new Date().toISOString(), 
            items, 
            paymentMethod,
            cashier: cashierName,
            discount: discount || 0
        };
        data.sales.push(newSale);
        items.forEach(item => {
            const product = data.products.find(p => p.barcode === item.barcode);
            if (product) product.stock -= item.quantity;
        });
        saveData(data);
        return newSale.id;
    }
};

const customerOps = {
    getAll: () => loadData().customers || [],
    addOrUpdate: (customer) => {
        const data = loadData();
        if (!data.customers) data.customers = [];
        
        const index = data.customers.findIndex(c => c.id === customer.id);
        if (index > -1) {
            data.customers[index] = { ...data.customers[index], ...customer };
        } else {
            customer.id = customer.id || Date.now().toString();
            customer.createdAt = customer.createdAt || Date.now();
            customer.balance = customer.balance || 0;
            customer.limit = customer.limit || 0;
            data.customers.push(customer);
        }
        saveData(data);
        return true;
    },
    delete: (id) => {
        const data = loadData();
        if (!data.customers) data.customers = [];
        data.customers = data.customers.filter(c => c.id !== id);
        if (data.customer_transactions) {
            data.customer_transactions = data.customer_transactions.filter(t => t.customerId !== id);
        }
        saveData(data);
        return true;
    },
    getTransactions: (customerId) => {
        const data = loadData();
        if (!data.customer_transactions) data.customer_transactions = [];
        return data.customer_transactions.filter(t => t.customerId === customerId);
    },
    addTransaction: (transaction) => {
        const data = loadData();
        if (!data.customer_transactions) data.customer_transactions = [];
        if (!data.customers) data.customers = [];

        transaction.id = transaction.id || Date.now().toString();
        transaction.timestamp = transaction.timestamp || new Date().toISOString();
        data.customer_transactions.push(transaction);

        const customer = data.customers.find(c => c.id === transaction.customerId);
        if (customer) {
            if (transaction.type === 'borc') {
                customer.balance = (customer.balance || 0) + transaction.amount;
            } else if (transaction.type === 'odeme') {
                customer.balance = (customer.balance || 0) - transaction.amount;
            }
        }
        saveData(data);
        return true;
    }
};

const invoiceOps = {
    getAll: () => loadData().invoices || [],
    getById: (id) => {
        const data = loadData();
        if (!data.invoices) return null;
        return data.invoices.find(i => i.id === id) || null;
    },
    create: (invoice) => {
        const data = loadData();
        if (!data.invoices) data.invoices = [];
        
        invoice.id = invoice.id || Date.now().toString();
        invoice.timestamp = invoice.timestamp || new Date().toISOString();
        invoice.paymentMethod = invoice.paymentMethod || 'Peşin';
        data.invoices.push(invoice);
        
        // Ürün stok ve fiyat güncellemeleri
        invoice.items.forEach(item => {
            const product = data.products.find(p => p.barcode === item.barcode);
            if (product) {
                product.stock = (parseFloat(product.stock) || 0) + (parseFloat(item.quantity) || 0);
                product.purchasePrice = parseFloat(item.purchasePrice) || 0;
                if (item.salePrice !== undefined && parseFloat(item.salePrice) > 0) {
                    product.price = parseFloat(item.salePrice) || 0;
                }
            }
        });

        // Toptancı borç yansıtma (Eğer faturada toptancı belirtilmişse ve ödeme yöntemi Veresiye ise)
        if (invoice.supplierId && invoice.paymentMethod === 'Veresiye') {
            const transaction = {
                id: invoice.id + '_inv',
                supplierId: invoice.supplierId,
                type: 'borc',
                amount: parseFloat(invoice.totalAmount) || 0,
                description: `${invoice.invoiceNumber || invoice.id} nolu Fatura ile Borçlanma`,
                timestamp: invoice.timestamp
            };
            if (!data.supplier_transactions) data.supplier_transactions = [];
            data.supplier_transactions.push(transaction);

            if (!data.suppliers) data.suppliers = [];
            const supplier = data.suppliers.find(s => s.id === invoice.supplierId);
            if (supplier) {
                supplier.balance = (supplier.balance || 0) + transaction.amount;
            }
        }
        
        saveData(data);
        return invoice.id;
    },
    delete: (id) => {
        const data = loadData();
        if (!data.invoices) data.invoices = [];
        const invoice = data.invoices.find(i => i.id === id);
        if (!invoice) return false;

        // Revert product stocks
        if (invoice.items) {
            invoice.items.forEach(item => {
                const product = data.products.find(p => p.barcode === item.barcode);
                if (product) {
                    product.stock = (parseFloat(product.stock) || 0) - (parseFloat(item.quantity) || 0);
                }
            });
        }

        // Revert supplier balance and transaction
        if (invoice.supplierId && invoice.paymentMethod === 'Veresiye') {
            const transactionId = id + '_inv';
            const txIndex = data.supplier_transactions ? data.supplier_transactions.findIndex(t => t.id === transactionId) : -1;
            let txAmount = parseFloat(invoice.totalAmount) || 0;
            if (txIndex > -1) {
                txAmount = data.supplier_transactions[txIndex].amount;
                data.supplier_transactions.splice(txIndex, 1);
            } else {
                // Fallback
                const fallbackIndex = data.supplier_transactions ? data.supplier_transactions.findIndex(t => 
                    t.supplierId === invoice.supplierId && 
                    t.type === 'borc' && 
                    (t.description.includes(invoice.invoiceNumber || '') || t.description.includes(invoice.id))
                ) : -1;
                if (fallbackIndex > -1) {
                    txAmount = data.supplier_transactions[fallbackIndex].amount;
                    data.supplier_transactions.splice(fallbackIndex, 1);
                }
            }
            
            if (data.suppliers) {
                const supplier = data.suppliers.find(s => s.id === invoice.supplierId);
                if (supplier) {
                    supplier.balance = (supplier.balance || 0) - txAmount;
                }
            }
        }

        data.invoices = data.invoices.filter(i => i.id !== id);
        saveData(data);
        return true;
    },
    update: (id, updatedInvoice) => {
        const data = loadData();
        if (!data.invoices) data.invoices = [];
        const idx = data.invoices.findIndex(i => i.id === id);
        if (idx === -1) return false;

        const oldInvoice = data.invoices[idx];

        // 1. Revert old invoice stocks
        if (oldInvoice.items) {
            oldInvoice.items.forEach(item => {
                const product = data.products.find(p => p.barcode === item.barcode);
                if (product) {
                    product.stock = (parseFloat(product.stock) || 0) - (parseFloat(item.quantity) || 0);
                }
            });
        }

        // 2. Revert old invoice supplier transaction and balance
        if (oldInvoice.supplierId && oldInvoice.paymentMethod === 'Veresiye') {
            const transactionId = id + '_inv';
            const txIndex = data.supplier_transactions ? data.supplier_transactions.findIndex(t => t.id === transactionId) : -1;
            let txAmount = parseFloat(oldInvoice.totalAmount) || 0;
            if (txIndex > -1) {
                txAmount = data.supplier_transactions[txIndex].amount;
                data.supplier_transactions.splice(txIndex, 1);
            } else {
                const fallbackIndex = data.supplier_transactions ? data.supplier_transactions.findIndex(t => 
                    t.supplierId === oldInvoice.supplierId && 
                    t.type === 'borc' && 
                    (t.description.includes(oldInvoice.invoiceNumber || '') || t.description.includes(oldInvoice.id))
                ) : -1;
                if (fallbackIndex > -1) {
                    txAmount = data.supplier_transactions[fallbackIndex].amount;
                    data.supplier_transactions.splice(fallbackIndex, 1);
                }
            }
            
            if (data.suppliers) {
                const supplier = data.suppliers.find(s => s.id === oldInvoice.supplierId);
                if (supplier) {
                    supplier.balance = (supplier.balance || 0) - txAmount;
                }
            }
        }

        // 3. Apply new updated invoice stocks
        if (updatedInvoice.items) {
            updatedInvoice.items.forEach(item => {
                const product = data.products.find(p => p.barcode === item.barcode);
                if (product) {
                    product.stock = (parseFloat(product.stock) || 0) + (parseFloat(item.quantity) || 0);
                    product.purchasePrice = parseFloat(item.purchasePrice) || 0;
                    if (item.salePrice !== undefined && parseFloat(item.salePrice) > 0) {
                        product.price = parseFloat(item.salePrice) || 0;
                    }
                }
            });
        }

        // 4. Apply new updated invoice supplier transaction and balance
        if (updatedInvoice.supplierId && updatedInvoice.paymentMethod === 'Veresiye') {
            const transaction = {
                id: id + '_inv',
                supplierId: updatedInvoice.supplierId,
                type: 'borc',
                amount: parseFloat(updatedInvoice.totalAmount) || 0,
                description: `${updatedInvoice.number || updatedInvoice.id} nolu Fatura ile Borçlanma`,
                timestamp: updatedInvoice.timestamp || new Date().toISOString()
            };
            if (!data.supplier_transactions) data.supplier_transactions = [];
            data.supplier_transactions.push(transaction);

            if (!data.suppliers) data.suppliers = [];
            const supplier = data.suppliers.find(s => s.id === updatedInvoice.supplierId);
            if (supplier) {
                supplier.balance = (supplier.balance || 0) + transaction.amount;
            }
        }

        // 5. Update invoice entry
        updatedInvoice.id = id;
        updatedInvoice.timestamp = updatedInvoice.timestamp || oldInvoice.timestamp || new Date().toISOString();
        data.invoices[idx] = updatedInvoice;

        saveData(data);
        return true;
    }
};

const supplierOps = {
    getAll: () => loadData().suppliers || [],
    addOrUpdate: (supplier) => {
        const data = loadData();
        if (!data.suppliers) data.suppliers = [];
        
        const index = data.suppliers.findIndex(s => s.id === supplier.id);
        if (index > -1) {
            data.suppliers[index] = { ...data.suppliers[index], ...supplier };
        } else {
            supplier.id = supplier.id || Date.now().toString();
            supplier.createdAt = supplier.createdAt || Date.now();
            supplier.balance = supplier.balance || 0;
            data.suppliers.push(supplier);
        }
        saveData(data);
        return true;
    },
    delete: (id) => {
        const data = loadData();
        if (!data.suppliers) data.suppliers = [];
        data.suppliers = data.suppliers.filter(s => s.id !== id);
        if (data.supplier_transactions) {
            data.supplier_transactions = data.supplier_transactions.filter(t => t.supplierId !== id);
        }
        saveData(data);
        return true;
    },
    getTransactions: (supplierId) => {
        const data = loadData();
        if (!data.supplier_transactions) data.supplier_transactions = [];
        return data.supplier_transactions.filter(t => t.supplierId === supplierId);
    },
    addTransaction: (transaction) => {
        const data = loadData();
        if (!data.supplier_transactions) data.supplier_transactions = [];
        if (!data.suppliers) data.suppliers = [];

        transaction.id = transaction.id || Date.now().toString();
        transaction.timestamp = transaction.timestamp || new Date().toISOString();
        data.supplier_transactions.push(transaction);

        const supplier = data.suppliers.find(s => s.id === transaction.supplierId);
        if (supplier) {
            if (transaction.type === 'borc') {
                supplier.balance = (supplier.balance || 0) + transaction.amount;
            } else if (transaction.type === 'odeme') {
                supplier.balance = (supplier.balance || 0) - transaction.amount;
            }
        }
        saveData(data);
        return true;
    }
};

const settingsOps = {
    get: () => {
        const data = loadData();
        return data.settings || {};
    },
    save: (settings) => {
        const data = loadData();
        data.settings = { ...(data.settings || {}), ...settings };
        saveData(data);
        return true;
    }
};

function clearCache() {
    cachedData = null;
}

function resetDatabase() {
    const currentSettings = cachedData ? (cachedData.settings || {}) : {};
    const newData = {
        products: [],
        sales: [],
        customers: [],
        customer_transactions: [],
        invoices: [],
        suppliers: [],
        supplier_transactions: [],
        settings: currentSettings
    };
    saveData(newData);
    rebuildIndex();
    return true;
}

module.exports = { initDb, productOps, saleOps, customerOps, invoiceOps, supplierOps, settingsOps, clearCache, resetDatabase, getAllData: () => loadData() };
