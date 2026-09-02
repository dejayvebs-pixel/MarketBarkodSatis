const { app, BrowserWindow, ipcMain, dialog, Menu, screen } = require('electron');
app.name = "De-Ja Market Yazılımları";

// Windows Görev Çubuğu ve Kısayol Simge Bağlantısı (AppUserModelID)
if (process.platform === 'win32') {
    app.setAppUserModelId('com.dejayazilim.marketpos');
}

const { autoUpdater } = require('electron-updater');
const path = require('path');
const fs = require('fs');

function getAppIcon() {
    const icoPath = path.join(__dirname, 'build/icon.ico');
    const pngPath = path.join(__dirname, 'build/icon.png');
    if (fs.existsSync(icoPath)) return icoPath;
    return pngPath;
}

// File logger for main process
let logFile = null;
try {
    logFile = path.join(app.getPath('userData'), 'app_runtime.log');
    fs.writeFileSync(logFile, '--- App Start ---\n', 'utf8');
} catch (e) {
    // Silently ignore if writing is not possible (e.g. startup timing/permissions)
}

const originalLog = console.log;
const originalError = console.error;

// Asenkron dosya günlüğü (Main process event-loop'unu kitlemez)
console.log = (...args) => {
    originalLog(...args);
    if (logFile) {
        fs.appendFile(logFile, args.map(a => typeof a === 'object' ? JSON.stringify(a) : String(a)).join(' ') + '\n', () => {});
    }
};

console.error = (...args) => {
    originalError(...args);
    if (logFile) {
        fs.appendFile(logFile, '[ERROR] ' + args.map(a => typeof a === 'object' ? JSON.stringify(a) : String(a)).join(' ') + '\n', () => {});
    }
};

// Global hata yakalayıcıları (Üretim aşamasında oluşan çökmeleri görmek için)
process.on('uncaughtException', (error) => {
    const errMsg = error.stack || error.message || String(error);
    if (logFile) {
        fs.appendFile(logFile, '[CRASH] Uncaught Exception: ' + errMsg + '\n', () => {});
    }
    dialog.showErrorBox(
        'Ana Süreç Hatası (Uncaught Exception)',
        errMsg
    );
});

process.on('unhandledRejection', (reason, promise) => {
    const errMsg = String(reason);
    if (logFile) {
        fs.appendFile(logFile, '[CRASH] Unhandled Rejection: ' + errMsg + '\n', () => {});
    }
    dialog.showErrorBox(
        'Ana Süreç Hatası (Unhandled Rejection)',
        errMsg
    );
});

// Menü çubuğunu tamamen kaldır
Menu.setApplicationMenu(null);

const db = require('./database');
const scaleDriver = require('./js/scale_driver');

const XLSX = require('xlsx');
const express = require('express');
const cors = require('cors');
const http = require('http');
const { Server } = require('socket.io');

let io;
let server;
let mainWindow;
let touchWindow = null;
let customerDisplayWindow = null;

function broadcastToAll(channel, data) {
    BrowserWindow.getAllWindows().forEach(win => {
        if (!win.isDestroyed()) {
            win.webContents.send(channel, data);
        }
    });
}

function createWindow() {
    mainWindow = new BrowserWindow({
        width: 1280,
        height: 800,
        minWidth: 1000,
        minHeight: 700,
        autoHideMenuBar: true, // Menüyü gizle
        webPreferences: {
            nodeIntegration: true,
            contextIsolation: false,
        },
        title: "DE-JA POS",
        backgroundColor: '#0f172a',
        show: true,
        icon: getAppIcon()
    });

    mainWindow.loadFile(path.join(__dirname, 'index.html'));
    // mainWindow.webContents.openDevTools(); // Sadece geliştirme sırasında açık
}

// Tekil Örnek Kilidi (Single Instance Lock)
// Uygulamanın birden fazla kez açılıp veri çakışması ve port kilitlenmelerine (EADDRINUSE) yol açmasını engeller
const gotTheLock = app.requestSingleInstanceLock();

if (!gotTheLock) {
    console.log("Uygulama zaten açık. İkinci örnek sonlandırılıyor.");
    app.quit();
} else {
    app.on('second-instance', (event, commandLine, workingDirectory) => {
        // İkinci bir örnek açılmaya çalışıldığında mevcut pencereye odaklan ve uyarı ver
        if (mainWindow) {
            if (mainWindow.isMinimized()) mainWindow.restore();
            mainWindow.focus();
            if (mainWindow.webContents) {
                mainWindow.webContents.send('show-toast', { 
                    message: 'Uygulama zaten açık! Mevcut çalışmakta olan pencereye geçildi.', 
                    type: 'warning' 
                });
            }
        }
    });
}

// Veritabanını başlat
app.whenReady().then(() => {
    db.initDb();
    createWindow();

    // Ayarlar Güncellendiğinde Diğer Pencerelere Bildir
    ipcMain.on('settings-updated', () => {
        broadcastToAll('refresh-data');
    });

    // Müşteri Ekranı (2. Ekran) Yönetimi
    ipcMain.on('toggle-customer-display', (event) => {
        if (customerDisplayWindow && !customerDisplayWindow.isDestroyed()) {
            customerDisplayWindow.close();
            customerDisplayWindow = null;
            return;
        }

        const displays = screen.getAllDisplays();
        const externalDisplay = displays.find((display) => {
            return display.bounds.x !== 0 || display.bounds.y !== 0;
        });

        const windowOptions = {
            width: 1024,
            height: 768,
            autoHideMenuBar: true,
            webPreferences: {
                nodeIntegration: true,
                contextIsolation: false
            },
            title: "Müşteri Ekranı",
            show: false,
            icon: getAppIcon()
        };

        if (externalDisplay) {
            windowOptions.x = externalDisplay.bounds.x;
            windowOptions.y = externalDisplay.bounds.y;
            windowOptions.fullscreen = true;
        }

        customerDisplayWindow = new BrowserWindow(windowOptions);
        customerDisplayWindow.loadFile(path.join(__dirname, 'customer-display.html'));
        
        // Eğer ikinci monitörde tam ekran açılıyorsa veya tek monitör varsa
        customerDisplayWindow.once('ready-to-show', () => {
            customerDisplayWindow.show();
            if (externalDisplay) {
                customerDisplayWindow.setFullScreen(true);
            }
        });

        customerDisplayWindow.on('closed', () => {
            customerDisplayWindow = null;
        });
    });

    ipcMain.on('update-customer-display', (event, data) => {
        if (customerDisplayWindow && !customerDisplayWindow.isDestroyed()) {
            customerDisplayWindow.webContents.send('customer-display-update', data);
        }
    });

    ipcMain.on('customer-display-success', () => {
        if (customerDisplayWindow && !customerDisplayWindow.isDestroyed()) {
            customerDisplayWindow.webContents.send('customer-display-success');
        }
    });

    // Dokunmatik Ekran Penceresini Açma Dinleyicisi
    ipcMain.on('open-touch-window', (event, userId) => {
        if (touchWindow && !touchWindow.isDestroyed()) {
            touchWindow.focus();
            return;
        }

        touchWindow = new BrowserWindow({
            width: 1280,
            height: 800,
            minWidth: 1000,
            minHeight: 700,
            autoHideMenuBar: true,
            webPreferences: {
                nodeIntegration: true,
                contextIsolation: false,
            },
            title: "Dokunmatik Ekran Modu",
            backgroundColor: '#0f172a',
            icon: getAppIcon(),
            show: false
        });

        touchWindow.loadFile(path.join(__dirname, 'index.html'), { query: { mode: 'touch', userId: userId || '' } });
        touchWindow.once('ready-to-show', () => touchWindow.show());
        touchWindow.on('closed', () => {
            touchWindow = null;
        });
    });

    // IPC Handlers
    ipcMain.handle('get-db-settings', async () => {
        try {
            return db.settingsOps.get();
        } catch (e) {
            console.error("Main: get-db-settings error:", e);
            return {};
        }
    });

    ipcMain.handle('save-db-settings', async (e, settings) => {
        try {
            const res = db.settingsOps.save(settings);
            if (res) broadcastToAll('refresh-data');
            return res;
        } catch (e) {
            console.error("Main: save-db-settings error:", e);
            return false;
        }
    });

    ipcMain.handle('get-products', async () => {
        try {
            return db.productOps.getAll();
        } catch (e) {
            console.error("Main: get-products error:", e);
            return [];
        }
    });

    ipcMain.handle('get-product', (event, barcode) => db.productOps.getByBarcode(barcode));

    ipcMain.handle('save-product', async (e, product, originalBarcode) => {
        try {
            const res = db.productOps.addOrUpdate(product, originalBarcode);
            if (res) {
                broadcastToAll('refresh-data', { type: 'products' });
                if (io) io.emit('product-updated', product);
            }
            return res;
        } catch (e) {
            console.error("Main: save-product error:", e);
            return false;
        }
    });

    ipcMain.handle('bulk-save-products', (event, products) => {
        const res = db.productOps.bulkAddOrUpdate(products);
        if (res) {
            broadcastToAll('refresh-data', { type: 'products' });
            if (io) io.emit('products-reloaded');
        }
        return res;
    });

    ipcMain.handle('delete-product', async (e, barcode) => {
        try {
            const res = db.productOps.delete(barcode);
            if (res) {
                broadcastToAll('refresh-data', { type: 'products' });
                if (io) io.emit('product-deleted', { barcode });
            }
            return res;
        } catch (e) {
            console.error("Main: delete-product error:", e);
            return false;
        }
    });

    ipcMain.handle('delete-all-products', () => {
        const res = db.productOps.deleteAll();
        if (res) {
            broadcastToAll('refresh-data');
            if (io) io.emit('products-reloaded');
        }
        return res;
    });
    ipcMain.handle('delete-multiple-products', (event, barcodes) => {
        const res = db.productOps.deleteMultiple(barcodes);
        if (res) {
            broadcastToAll('refresh-data', { type: 'products' });
            if (io) io.emit('products-reloaded');
        }
        return res;
    });

    ipcMain.handle('get-sales', async () => {
        try {
            const sales = db.saleOps.getAll();
            console.log(`Main: Returning ${sales.length} sales.`);
            return sales;
        } catch (e) {
            console.error("Main: get-sales error:", e);
            return [];
        }
    });

    ipcMain.handle('get-all-db-data', async () => {
        try {
            if (typeof db.getAllData === 'function') {
                return db.getAllData();
            }
            return null;
        } catch (e) {
            console.error("Main: get-all-db-data error:", e);
            return null;
        }
    });

    ipcMain.handle('complete-sale', async (e, data) => {
        try {
            console.log("Main: Processing sale of", data.total);
            const saleId = db.saleOps.create(data.total, data.items, data.paymentMethod, data.cashier, data.discount || 0);
            console.log("Main: Sale completed with ID:", saleId);
            if (saleId) {
                broadcastToAll('refresh-data', { type: 'products' });
                if (io) io.emit('sale-completed', { saleId, ...data });
            }
            return saleId;
        } catch (e) {
            console.error("Main: complete-sale error:", e);
            return null;
        }
    });

    ipcMain.handle('get-customers', async () => {
        try {
            return db.customerOps.getAll();
        } catch (e) {
            console.error("Main: get-customers error:", e);
            return [];
        }
    });

    ipcMain.handle('save-customer', async (e, customer) => {
        try {
            const res = db.customerOps.addOrUpdate(customer);
            if (res) broadcastToAll('refresh-data', { type: 'customers' });
            return res;
        } catch (e) {
            console.error("Main: save-customer error:", e);
            return false;
        }
    });

    ipcMain.handle('delete-customer', async (e, id) => {
        try {
            const res = db.customerOps.delete(id);
            if (res) broadcastToAll('refresh-data', { type: 'customers' });
            return res;
        } catch (e) {
            console.error("Main: delete-customer error:", e);
            return false;
        }
    });

    ipcMain.handle('get-customer-transactions', async (e, customerId) => {
        try {
            return db.customerOps.getTransactions(customerId);
        } catch (e) {
            console.error("Main: get-customer-transactions error:", e);
            return [];
        }
    });

    ipcMain.handle('add-customer-transaction', async (e, transaction) => {
        try {
            const res = db.customerOps.addTransaction(transaction);
            if (res) broadcastToAll('refresh-data', { type: 'customers' });
            return res;
        } catch (e) {
            console.error("Main: add-customer-transaction error:", e);
            return false;
        }
    });

    ipcMain.handle('get-invoices', async () => {
        try {
            return db.invoiceOps.getAll();
        } catch (e) {
            console.error("Main: get-invoices error:", e);
            return [];
        }
    });

    ipcMain.handle('save-invoice', async (e, invoice) => {
        try {
            let res;
            const existing = invoice.id ? db.invoiceOps.getById(invoice.id) : null;
            if (existing) {
                res = db.invoiceOps.update(invoice.id, invoice);
            } else {
                res = db.invoiceOps.create(invoice);
            }
            if (res) broadcastToAll('refresh-data', { type: 'invoices' });
            return res;
        } catch (e) {
            console.error("Main: save-invoice error:", e);
            return null;
        }
    });

    ipcMain.handle('delete-invoice', async (e, id) => {
        try {
            const res = db.invoiceOps.delete(id);
            if (res) broadcastToAll('refresh-data', { type: 'invoices' });
            return res;
        } catch (e) {
            console.error("Main: delete-invoice error:", e);
            return false;
        }
    });

    ipcMain.handle('get-printers', async (event) => {
        try {
            return await event.sender.getPrintersAsync();
        } catch (e) {
            console.error("Main: get-printers error:", e);
            return [];
        }
    });

    ipcMain.handle('get-suppliers', async () => {
        try {
            return db.supplierOps.getAll();
        } catch (e) {
            console.error("Main: get-suppliers error:", e);
            return [];
        }
    });

    ipcMain.handle('save-supplier', async (e, supplier) => {
        try {
            const res = db.supplierOps.addOrUpdate(supplier);
            if (res) broadcastToAll('refresh-data', { type: 'suppliers' });
            return res;
        } catch (e) {
            console.error("Main: save-supplier error:", e);
            return false;
        }
    });

    ipcMain.handle('delete-supplier', async (e, id) => {
        try {
            const res = db.supplierOps.delete(id);
            if (res) broadcastToAll('refresh-data', { type: 'suppliers' });
            return res;
        } catch (e) {
            console.error("Main: delete-supplier error:", e);
            return false;
        }
    });

    ipcMain.handle('get-supplier-transactions', async (e, supplierId) => {
        try {
            return db.supplierOps.getTransactions(supplierId);
        } catch (e) {
            console.error("Main: get-supplier-transactions error:", e);
            return [];
        }
    });

    ipcMain.handle('add-supplier-transaction', async (e, transaction) => {
        try {
            const res = db.supplierOps.addTransaction(transaction);
            if (res) broadcastToAll('refresh-data', { type: 'suppliers' });
            return res;
        } catch (e) {
            console.error("Main: add-supplier-transaction error:", e);
            return false;
        }
    });

    // Excel Dışarı Aktarma
    ipcMain.handle('export-excel', async (event, { data, fileName }) => {
        try {
            const { filePath } = await dialog.showSaveDialog({
                defaultPath: fileName,
                filters: [{ name: 'Excel Dosyaları', extensions: ['xlsx'] }]
            });

            if (filePath) {
                const worksheet = XLSX.utils.json_to_sheet(data);
                const workbook = XLSX.utils.book_new();
                XLSX.utils.book_append_sheet(workbook, worksheet, "Sayfa1");
                XLSX.writeFile(workbook, filePath);
                return true;
            }
            return false;
        } catch (err) {
            console.error("Excel dışarı aktarma hatası:", err);
            throw err;
        }
    });

    // Excel İçeri Aktarma
    ipcMain.handle('import-excel', async (event) => {
        try {
            const result = await dialog.showOpenDialog({
                properties: ['openFile'],
                filters: [{ name: 'Excel Files', extensions: ['xlsx', 'xls', 'csv'] }],
                title: 'İçerü Aktarılacak Excel Dosyasını Seçin'
            });

            if (result.canceled || result.filePaths.length === 0) return null;

            const filePath = result.filePaths[0];
            const workbook = XLSX.readFile(filePath);
            const sheetName = workbook.SheetNames[0];
            const sheet = workbook.Sheets[sheetName];
            const data = XLSX.utils.sheet_to_json(sheet);

            if (data && data.length > 0) {
                db.productOps.bulkAddOrUpdate(data);
                broadcastToAll('refresh-data');
                return { success: true, count: data.length };
            }
            return { success: false, error: 'Dosya boş veya geçersiz.' };
        } catch (err) {
            console.error("Excel import error:", err);
            throw err;
        }
    });

    // PDF Export
    ipcMain.handle('save-to-pdf', async (event, { html, fileName, landscape }) => {
        let tempWin = null;
        try {
            const { filePath } = await dialog.showSaveDialog({
                defaultPath: fileName,
                filters: [{ name: 'PDF Dosyaları', extensions: ['pdf'] }]
            });

            if (filePath) {
                const tempDir = app.getPath('temp');
                const tempHtmlPath = path.join(tempDir, 'temp-print.html');
                
                fs.writeFileSync(tempHtmlPath, html, 'utf8');

                tempWin = new BrowserWindow({ show: false, webPreferences: { nodeIntegration: true } });
                await tempWin.loadURL(`file://${tempHtmlPath}`);
                
                await new Promise(resolve => setTimeout(resolve, 300));
                
                const data = await tempWin.webContents.printToPDF({
                    printBackground: true,
                    landscape: !!landscape,
                    pageSize: 'A4',
                    marginsType: 0
                });
                
                fs.writeFileSync(filePath, data);

                try { fs.unlinkSync(tempHtmlPath); } catch(e) {}
                
                return true;
            }
            return false;
        } catch (err) {
            console.error("PDF kaydetme hatası:", err);
            throw err;
        } finally {
            if (tempWin && !tempWin.isDestroyed()) tempWin.close();
        }
    });

    // Fiş / Etiket Yazdırma
    ipcMain.handle('print-label-sheet', async (event, { html, silent, printerName, printSize }) => {
        let printWin = null;
        try {
            const tempDir = app.getPath('temp');
            const tempHtmlPath = path.join(tempDir, 'temp-print.html');
            
            fs.writeFileSync(tempHtmlPath, html, 'utf8');

            const winWidth = printSize === '58mm' ? 220 : (printSize === 'A4' ? 800 : 300);
            printWin = new BrowserWindow({ show: false, width: winWidth, height: 800, webPreferences: { nodeIntegration: true } });
            await printWin.loadURL(`file://${tempHtmlPath}`);
            
            await new Promise(resolve => setTimeout(resolve, 300));
 
            const printOptions = { 
                silent: !!silent, 
                printBackground: true, 
                deviceName: printerName || '',
                margins: { marginType: 'custom', top: 0, bottom: 0, left: 0, right: 0 }
            };

            if (printSize === 'A4') {
                printOptions.pageSize = 'A4';
            }

            printWin.webContents.print(printOptions, (success, failureReason) => {
                if (!success) console.error("Yazdırma başarısız:", failureReason);
                if (printWin && !printWin.isDestroyed()) printWin.close();
                try { fs.unlinkSync(tempHtmlPath); } catch(e) {}
            });
            return true;
        } catch (err) {
            console.error("Yazdırma hatası:", err);
            if (printWin && !printWin.isDestroyed()) printWin.close();
            throw err;
        }
    });

    ipcMain.handle('select-folder-dialog', async () => {
        try {
            const result = await dialog.showOpenDialog({
                properties: ['openDirectory'],
                title: 'Yedekleme Klasörünü Seçin'
            });
            if (result.canceled || result.filePaths.length === 0) return null;
            return result.filePaths[0];
        } catch (err) {
            console.error("Select folder error:", err);
            throw err;
        }
    });

    ipcMain.handle('save-backup-file', async (event, backupStr, customDir = null) => {
        try {
            const fs = require('fs');
            const userDataPath = app.getPath('userData');
            const backupDir = customDir || path.join(userDataPath, 'backups');
            
            if (!fs.existsSync(backupDir)) {
                fs.mkdirSync(backupDir, { recursive: true });
            }
            
            const dateNow = new Date();
            const fileDateStr = dateNow.toISOString().replace(/T/, '_').replace(/:/g, '-').split('.')[0];
            const fileName = `market_data_backup_${fileDateStr}.json`;
            const filePath = path.join(backupDir, fileName);
            
            fs.writeFileSync(filePath, backupStr, 'utf8');

            // --- DOUBLE BACKUP SAFETY ---
            try {
                const docsPath = path.join(app.getPath('documents'), 'MarketYedekler');
                if (!fs.existsSync(docsPath)) {
                    fs.mkdirSync(docsPath, { recursive: true });
                }
                const doubleBackupPath = path.join(docsPath, fileName);
                fs.writeFileSync(doubleBackupPath, backupStr, 'utf8');
                
                // Clean up old backups in Documents (keep last 10)
                const docFiles = fs.readdirSync(docsPath).filter(f => f.startsWith('market_data_backup_') && f.endsWith('.json'));
                if (docFiles.length > 10) {
                    docFiles.sort((a, b) => fs.statSync(path.join(docsPath, a)).mtime.getTime() - fs.statSync(path.join(docsPath, b)).mtime.getTime());
                    const toDeleteDocs = docFiles.slice(0, docFiles.length - 10);
                    toDeleteDocs.forEach(file => {
                        try { fs.unlinkSync(path.join(docsPath, file)); } catch(e){}
                    });
                }
            } catch (doubleBackupErr) {
                console.error("Double backup error:", doubleBackupErr);
            }
            // ----------------------------
            
            // Clean up old backups (keep last 10)
            const files = fs.readdirSync(backupDir)
                .filter(f => f.startsWith('market_data_backup_') && f.endsWith('.json'))
                .map(f => ({ name: f, time: fs.statSync(path.join(backupDir, f)).mtime.getTime() }))
                .sort((a, b) => b.time - a.time);
            
            if (files.length > 10) {
                files.slice(10).forEach(f => fs.unlinkSync(path.join(backupDir, f.name)));
            }
            
            return true;
        } catch (err) {
            console.error("Save backup file error:", err);
            throw err;
        }
    });

    ipcMain.handle('get-backups-list', async (event, customDir = null) => {
        try {
            const fs = require('fs');
            const userDataPath = app.getPath('userData');
            const backupDir = customDir || path.join(userDataPath, 'backups');
            
            if (!fs.existsSync(backupDir)) {
                return [];
            }
            
            const files = fs.readdirSync(backupDir);
            const list = [];
            
            for (const file of files) {
                if (file.startsWith('market_data_backup_') && file.endsWith('.json')) {
                    const filePath = path.join(backupDir, file);
                    const stats = fs.statSync(filePath);
                    const sizeText = (stats.size / 1024).toFixed(2) + ' KB';
                    
                    // Parse filename to extract readable date: market_data_backup_YYYY-MM-DD_HH-MM-SS.json
                    const rawDateStr = file.replace('market_data_backup_', '').replace('.json', '');
                    const parts = rawDateStr.split('_');
                    const datePart = parts[0];
                    const timePart = parts[1] ? parts[1].replace(/-/g, ':') : '';
                    const formattedDate = `${datePart.split('-').reverse().join('.')} ${timePart}`;
                    
                    list.push({
                        id: file,
                        name: file,
                        date: formattedDate,
                        type: 'file',
                        path: filePath,
                        size: sizeText
                    });
                }
            }
            
            // Sort by file name descending (newest first)
            list.sort((a, b) => b.name.localeCompare(a.name));
            return list;
        } catch (err) {
            console.error("Get backups list error:", err);
            return [];
        }
    });

    ipcMain.handle('delete-backup-file', async (event, fileName, customDir = null) => {
        try {
            const fs = require('fs');
            const userDataPath = app.getPath('userData');
            const backupDir = customDir || path.join(userDataPath, 'backups');
            const filePath = path.join(backupDir, fileName);
            if (fs.existsSync(filePath)) {
                fs.unlinkSync(filePath);
                return true;
            }
            return false;
        } catch (err) {
            console.error("Delete backup file error:", err);
            throw err;
        }
    });

    ipcMain.handle('restore-db-data', async (event, dbData) => {
        try {
            const userDataPath = app.getPath('userData');
            const targetFile = path.join(userDataPath, 'market_data.json');
            
            // Geri yükleme öncesi güvenlik yedeği al
            const tempBackup = path.join(userDataPath, 'pre_restore_backup.json');
            if (fs.existsSync(targetFile)) {
                fs.copyFileSync(targetFile, tempBackup);
            }
            
            // Gönderilen veriden tüm tabloları çıkar
            const restoredDb = {
                products:               dbData.products              || [],
                sales:                  dbData.sales                 || [],
                customers:              dbData.customers             || [],
                customer_transactions:  dbData.customer_transactions || [],
                invoices:               dbData.invoices              || [],
                suppliers:              dbData.suppliers             || [],
                supplier_transactions:  dbData.supplier_transactions || [],
                settings:               dbData.settings              || {}
            };
            
            fs.writeFileSync(targetFile, JSON.stringify(restoredDb, null, 4), 'utf8');
            db.clearCache();
            broadcastToAll('refresh-data');
            return true;
        } catch (e) {
            console.error("Restore db data error:", e);
            return false;
        }
    });

    ipcMain.handle('reset-system-data', async () => {
        try {
            if (typeof db.resetDatabase === 'function') {
                const res = db.resetDatabase();
                broadcastToAll('refresh-data');
                return res;
            }
            return false;
        } catch (e) {
            console.error("Reset system data error:", e);
            return false;
        }
    });

    ipcMain.handle('restore-backup-file-dialog', async () => {
        try {
            const fs = require('fs');
            const result = await dialog.showOpenDialog({
                properties: ['openFile'],
                filters: [{ name: 'JSON Yedek Dosyaları', extensions: ['json'] }],
                title: 'Geri Yüklenecek Yedek Dosyasını Seçin'
            });

            if (result.canceled || result.filePaths.length === 0) return null;

            const backupFile = result.filePaths[0];
            const content = fs.readFileSync(backupFile, 'utf8');
            return JSON.parse(content);
        } catch (err) {
            console.error("Restore backup dialog error:", err);
            throw err;
        }
    });

    ipcMain.handle('export-backup-file', async (event, { name, path: sourcePath }) => {
        try {
            const fs = require('fs');
            const { filePath } = await dialog.showSaveDialog({
                defaultPath: name,
                filters: [{ name: 'JSON Yedek Dosyaları', extensions: ['json'] }]
            });

            if (filePath) {
                fs.copyFileSync(sourcePath, filePath);
                return true;
            }
            return false;
        } catch (err) {
            console.error("Export backup file error:", err);
            throw err;
        }
    });

    ipcMain.handle('save-json-dialog', async (event, { data, fileName }) => {
        try {
            const fs = require('fs');
            const { filePath } = await dialog.showSaveDialog({
                defaultPath: fileName,
                filters: [{ name: 'JSON Yedek Dosyaları', extensions: ['json'] }]
            });

            if (filePath) {
                fs.writeFileSync(filePath, data, 'utf8');
                return true;
            }
            return false;
        } catch (err) {
            console.error("Save JSON dialog error:", err);
            throw err;
        }
    });

    ipcMain.handle('save-txt-dialog', async (event, { data, fileName }) => {
        try {
            const fs = require('fs');
            const { filePath } = await dialog.showSaveDialog({
                defaultPath: fileName,
                filters: [{ name: 'TXT Dosyaları', extensions: ['txt'] }]
            });

            if (filePath) {
                fs.writeFileSync(filePath, data, 'utf8');
                return true;
            }
            return false;
        } catch (err) {
            console.error("Save TXT dialog error:", err);
            throw err;
        }
    });

    ipcMain.handle('test-scale-connection', async (event, config) => {
        const { type, host, port, comPort } = config;
        if (type === 'ip') {
            const net = require('net');
            return new Promise((resolve) => {
                const socket = new net.Socket();
                socket.setTimeout(2500); // 2.5 saniye timeout
                
                socket.on('connect', () => {
                    socket.destroy();
                    resolve({ success: true, message: `Bağlantı başarılı: ${host}:${port} terazisine bağlanıldı.` });
                });
                
                socket.on('error', (err) => {
                    socket.destroy();
                    resolve({ success: false, message: `Bağlantı hatası: ${err.message}` });
                });
                
                socket.on('timeout', () => {
                    socket.destroy();
                    resolve({ success: false, message: 'Bağlantı zaman aşımına uğradı.' });
                });
                
                socket.connect(port, host);
            });
        } else {
            const fs = require('fs');
            const targetPort = (comPort || 'COM1').toUpperCase();
            const deviceName = `\\\\.\\${targetPort}`;
            try {
                const fd = fs.openSync(deviceName, 'r+');
                fs.closeSync(fd);
                return { success: true, message: `Bağlantı başarılı: ${targetPort} portu erişilebilir ve hazır.` };
            } catch (fsErr) {
                const ports = await scaleDriver.getAvailableComPorts();
                if (ports.some(p => p.toUpperCase() === targetPort)) {
                    return { success: true, message: `Bağlantı başarılı: ${targetPort} portu sistemde aktif.` };
                } else {
                    return { success: false, message: `Bağlantı hatası: ${targetPort} portu bulunamadı. Mevcut portlar: ${ports.join(', ') || 'Yok'}` };
                }
            }
        }
    });

    // Masaüstü Kasa Terazisi Canlı Dinleme IPC İşleyicileri
    ipcMain.handle('get-com-ports', async () => {
        return await scaleDriver.getAvailableComPorts();
    });

    ipcMain.handle('start-checkout-scale', async (event, config) => {
        return scaleDriver.start(config, broadcastToAll);
    });

    ipcMain.handle('stop-checkout-scale', async () => {
        scaleDriver.stop();
        return { success: true, message: 'Terazi dinlemesi durduruldu.' };
    });

    ipcMain.handle('set-simulator-weight', async (event, { weight, isStable }) => {
        scaleDriver.setSimulatorWeight(weight, isStable);
        return { success: true };
    });

    // Kullanıcı Yönetimi IPC İşleyicileri
    ipcMain.handle('login-user', async (event, { username, password, role }) => {
        const user = db.userOps.verifyUser(username, password, role);
        if (user) {
            return { valid: true, user: user };
        } else {
            return { valid: false, message: "Kullanıcı adı veya şifre hatalı!" };
        }
    });

    ipcMain.handle('get-all-users', async () => {
        return db.userOps.getAll();
    });

    ipcMain.handle('add-update-user', async (event, user) => {
        const res = db.userOps.addOrUpdate(user);
        if (res) broadcastToAll('refresh-data');
        return res;
    });

    ipcMain.handle('delete-user', async (event, id) => {
        const res = db.userOps.delete(id);
        if (res) broadcastToAll('refresh-data');
        return res;
    });

    ipcMain.handle('get-live-scale-weight', async () => {
        return scaleDriver.getLiveWeight();
    });

    ipcMain.handle('test-pos-connection', async (event, config) => {
        const { type, host, port, comPort } = config;
        if (type === 'simulator') {
            return { success: true, message: 'Bağlantı başarılı: Simülatör modunda çalışılıyor.' };
        } else if (type === 'ip') {
            const net = require('net');
            return new Promise((resolve) => {
                const socket = new net.Socket();
                socket.setTimeout(2500); // 2.5 saniye timeout
                
                socket.on('connect', () => {
                    socket.destroy();
                    resolve({ success: true, message: `Bağlantı başarılı: ${host}:${port} POS cihazına bağlanıldı.` });
                });
                
                socket.on('error', (err) => {
                    socket.destroy();
                    resolve({ success: false, message: `Bağlantı hatası: ${err.message}` });
                });
                
                socket.on('timeout', () => {
                    socket.destroy();
                    resolve({ success: false, message: 'Bağlantı zaman aşımına uğradı.' });
                });
                
                socket.connect(port, host);
            });
        } else {
            const { exec } = require('child_process');
            return new Promise((resolve) => {
                exec(`powershell -Command "[System.IO.Ports.SerialPort]::GetPortNames()"`, (error, stdout, stderr) => {
                    if (error) {
                        resolve({ success: false, message: `Seri port taraması yapılamadı: ${error.message}` });
                        return;
                    }
                    const ports = stdout.split('\r\n').map(p => p.trim()).filter(Boolean);
                    if (ports.some(p => p.toUpperCase() === comPort.toUpperCase())) {
                        resolve({ success: true, message: `Bağlantı başarılı: ${comPort} portu sistemde aktif.` });
                    } else {
                        resolve({ success: false, message: `Bağlantı hatası: ${comPort} portu bulunamadı. Mevcut portlar: ${ports.join(', ') || 'Yok'}` });
                    }
                });
            });
        }
    });

    ipcMain.handle('send-to-pos', async (event, { amount, config }) => {
        const { type, host, port, comPort } = config;
        console.log(`Main: Sending ${amount} ₺ to POS via ${type}`);
        
        if (type === 'simulator') {
            return { success: true, message: 'İşlem Başarılı (Simülatör)' };
        } else if (type === 'ip') {
            const net = require('net');
            return new Promise((resolve) => {
                const socket = new net.Socket();
                socket.setTimeout(5000); // 5 saniye timeout
                
                socket.on('connect', () => {
                    const command = JSON.stringify({ action: 'sale', amount: amount }) + '\n';
                    socket.write(command);
                });
                
                socket.on('data', (data) => {
                    socket.destroy();
                    resolve({ success: true, message: 'İşlem Başarılı' });
                });
                
                socket.on('error', (err) => {
                    socket.destroy();
                    resolve({ success: false, message: `Cihaz Hatası: ${err.message}` });
                });
                
                socket.on('timeout', () => {
                    socket.destroy();
                    resolve({ success: false, message: 'POS cihazından yanıt alınamadı (Zaman aşımı).' });
                });
                
                socket.connect(port, host);
            });
        } else {
            // Seri port (COM) bağlantısı şu an desteklenmiyor
            return { 
                success: false, 
                message: `Seri Port (${comPort}) bağlantısı şu an desteklenmiyor. Lütfen TCP/IP veya Simülatör modunu kullanın.` 
            };
        }
    });

    // Manuel / Modül yedekleme için IPC kanalı (actions.js'den çağrılır)
    ipcMain.handle('perform-backup', async () => {
        // Renderer tarafındaki window.runBackup() çalıştırılmalı.
        // Bu kanal sadece renderer'daki window.runBackup'u tetiklemek için
        // vardır; asıl iş renderer'da yapılır (IPC invoke ile yapılan
        // save-backup-file zaten var). Bu handler "başarılı" döndürerek
        // renderer tarafında window.runBackup() çağrılmasını sağlar.
        broadcastToAll('trigger-manual-backup', {});
        return true;
    });

    ipcMain.handle('upload-quick-item-image', async () => {
        try {
            const result = await dialog.showOpenDialog({
                properties: ['openFile'],
                filters: [{ name: 'Resim Dosyaları', extensions: ['png', 'jpg', 'jpeg'] }],
                title: 'Ürün Görseli Seçin'
            });

            if (result.canceled || result.filePaths.length === 0) return null;

            const sourcePath = result.filePaths[0];
            const ext = path.extname(sourcePath);
            const uniqueName = `quick_item_${Date.now()}${ext}`;
            const destPath = path.join(__dirname, 'assets', 'products', uniqueName);

            fs.copyFileSync(sourcePath, destPath);
            return uniqueName;
        } catch (err) {
            console.error("Görsel yükleme hatası:", err);
            throw err;
        }
    });

    ipcMain.handle('upload-business-logo', async () => {
        try {
            const result = await dialog.showOpenDialog({
                properties: ['openFile'],
                filters: [{ name: 'Resim Dosyaları', extensions: ['png', 'jpg', 'jpeg', 'webp'] }],
                title: 'Mağaza Logosu Seçin'
            });

            if (result.canceled || result.filePaths.length === 0) return null;

            const sourcePath = result.filePaths[0];
            const ext = path.extname(sourcePath);

            // assets/logo klasörü yoksa oluştur
            const logoDir = path.join(__dirname, 'assets', 'logo');
            if (!fs.existsSync(logoDir)) fs.mkdirSync(logoDir, { recursive: true });

            const destName = `business_logo${ext}`;
            const destPath = path.join(logoDir, destName);
            fs.copyFileSync(sourcePath, destPath);

            // Base64 olarak döndür (termal yazıcı embed için)
            const imageData = fs.readFileSync(destPath);
            const mimeType = ext.toLowerCase() === '.png' ? 'image/png' : 'image/jpeg';
            const base64 = `data:${mimeType};base64,${imageData.toString('base64')}`;

            return { fileName: destName, base64 };
        } catch (err) {
            console.error("Logo yükleme hatası:", err);
            throw err;
        }
    });

    ipcMain.handle('delete-business-logo', async () => {
        try {
            const logoDir = path.join(__dirname, 'assets', 'logo');
            if (fs.existsSync(logoDir)) {
                const files = fs.readdirSync(logoDir).filter(f => f.startsWith('business_logo'));
                files.forEach(f => {
                    try { fs.unlinkSync(path.join(logoDir, f)); } catch(e) {}
                });
            }
            return true;
        } catch (err) {
            console.error("Logo silme hatası:", err);
            return false;
        }
    });

    ipcMain.handle('get-business-logo', async () => {
        try {
            const logoDir = path.join(__dirname, 'assets', 'logo');
            if (!fs.existsSync(logoDir)) return null;
            const files = fs.readdirSync(logoDir).filter(f => f.startsWith('business_logo'));
            if (files.length === 0) return null;
            const logoPath = path.join(logoDir, files[0]);
            const imageData = fs.readFileSync(logoPath);
            const ext = path.extname(files[0]).toLowerCase();
            const mimeType = ext === '.png' ? 'image/png' : 'image/jpeg';
            return `data:${mimeType};base64,${imageData.toString('base64')}`;
        } catch (err) {
            console.error("Logo okuma hatası:", err);
            return null;
        }
    });


    app.on('activate', () => {
        if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });

    // --- SYNC SERVER LOGIC ---
    async function startSyncServer() {
        const expressApp = express();
        expressApp.use(cors());
        server = http.createServer(expressApp);
        io = new Server(server, {
            cors: { origin: "*" }
        });

        expressApp.use(express.json());

        // API endpoints for mobile
        expressApp.get('/api/products', (req, res) => {
            res.json(db.productOps.getAll());
        });

        expressApp.post('/api/products/update', (req, res) => {
            const product = req.body;
            if (product && product.barcode) {
                db.productOps.addOrUpdate(product);
                // Diğer tüm istemcilere (telefonlara) bildir
                io.emit('product-updated', product);
                // Tüm açık pencereleri güncelle
                broadcastToAll('refresh-data');
                res.json({ success: true });
            } else {
                res.status(400).json({ error: 'Geçersiz ürün verisi' });
            }
        });

        expressApp.post('/api/products/delete', (req, res) => {
            const { barcode } = req.body;
            if (barcode) {
                db.productOps.delete(barcode);
                io.emit('product-deleted', { barcode });
                broadcastToAll('refresh-data');
                res.json({ success: true });
            } else {
                res.status(400).json({ error: 'Geçersiz barkod' });
            }
        });

        // Mobilden Gelen Satışları Karşılama
        expressApp.post('/api/sales/complete', (req, res) => {
            const saleData = req.body;
            if (saleData && saleData.items && saleData.items.length > 0) {
                // Nakit, Mobil Şube üzerinden satışı PC veritabanına işle
                const saleId = db.saleOps.create(saleData.total, saleData.items, saleData.paymentMethod || 'Nakit', saleData.cashier || 'Mobil Şube', saleData.discount || 0);
                if (saleId) {
                    io.emit('sale-completed', { saleId, ...saleData });
                    broadcastToAll('refresh-data');
                    res.json({ success: true, saleId: saleId });
                } else {
                    res.status(500).json({ error: 'Satış kaydedilemedi' });
                }
            } else {
                res.status(400).json({ error: 'Geçersiz satış verisi' });
            }
        });

        // Mobilden Tedarikçileri / Firmaları Çekme
        expressApp.get('/api/suppliers', (req, res) => {
            res.json(db.supplierOps.getAll());
        });

        // Mobilden Gelen Fatura Kaydı
        expressApp.post('/api/invoices/create', (req, res) => {
            const invoiceData = req.body;
            if (invoiceData && invoiceData.items && invoiceData.items.length > 0) {
                const resId = db.invoiceOps.create(invoiceData);
                if (resId) {
                    io.emit('invoice-created', { invoiceId: resId, ...invoiceData });
                    broadcastToAll('refresh-data');
                    res.json({ success: true, invoiceId: resId });
                } else {
                    res.status(500).json({ error: 'Fatura kaydedilemedi' });
                }
            } else {
                res.status(400).json({ error: 'Geçersiz fatura verisi' });
            }
        });

        let registeredMobileDevices = [];
        try {
            const savedDevs = db.settingsOps.get('registeredMobileDevices');
            if (savedDevs) registeredMobileDevices = JSON.parse(savedDevs) || [];
        } catch (e) {
            registeredMobileDevices = [];
        }

        function saveMobileDevicesToStorage() {
            try {
                db.settingsOps.set('registeredMobileDevices', JSON.stringify(registeredMobileDevices));
            } catch (e) {}
        }

        function broadcastMobileDevicesList() {
            broadcastToAll('mobile-devices-list', { devices: registeredMobileDevices });
        }

        function broadcastMobileClientsCount() {
            const onlineCount = registeredMobileDevices.filter(d => d.status === 'online' && !d.blocked).length;
            const socketCount = io ? (io.engine ? io.engine.clientsCount : 0) : 0;
            broadcastToAll('mobile-clients-count', { count: Math.max(onlineCount, socketCount) });
        }

        // Middleware: Otomatik cihaz kaydı ve Engelli cihaz kontrolü
        expressApp.use((req, res, next) => {
            const devId = req.headers['x-device-id'];
            const rawIp = req.headers['x-forwarded-for'] || req.socket.remoteAddress || '';
            const clientIp = rawIp.replace(/^.*:/, '') || '127.0.0.1';

            let dev = registeredMobileDevices.find(d => (devId && d.deviceId === devId) || (d.ip && d.ip === clientIp));
            if (!dev && clientIp && clientIp !== '127.0.0.1') {
                const autoDevId = devId || ('dev_' + Date.now().toString(36) + '_' + Math.random().toString(36).substr(2, 4));
                dev = {
                    deviceId: autoDevId,
                    name: `Mobil Cihaz (${clientIp})`,
                    ip: clientIp,
                    platform: 'android',
                    status: 'online',
                    blocked: false,
                    lastSeen: new Date().toISOString(),
                    socketId: null
                };
                registeredMobileDevices.push(dev);
                saveMobileDevicesToStorage();
                broadcastMobileDevicesList();
                broadcastMobileClientsCount();
            } else if (dev) {
                dev.status = 'online';
                if (clientIp) dev.ip = clientIp;
                dev.lastSeen = new Date().toISOString();
            }

            if (dev && dev.blocked) {
                return res.status(403).json({ error: 'Cihaz engellenmiştir.' });
            }
            next();
        });

        io.on('connection', (socket) => {
            console.log('Mobile device connected:', socket.id);
            const rawIp = socket.handshake.address || '';
            const clientIp = rawIp.replace(/^.*:/, '') || '127.0.0.1';

            let dev = registeredMobileDevices.find(d => d.ip === clientIp || d.socketId === socket.id);
            if (!dev && clientIp && clientIp !== '127.0.0.1') {
                const autoDevId = 'dev_' + Date.now().toString(36) + '_' + Math.random().toString(36).substr(2, 4);
                dev = {
                    deviceId: autoDevId,
                    name: `Mobil Cihaz (${clientIp})`,
                    ip: clientIp,
                    platform: 'android',
                    status: 'online',
                    blocked: false,
                    lastSeen: new Date().toISOString(),
                    socketId: socket.id
                };
                registeredMobileDevices.push(dev);
            } else if (dev) {
                dev.status = 'online';
                dev.ip = clientIp;
                dev.socketId = socket.id;
                dev.lastSeen = new Date().toISOString();
            }

            if (dev && dev.blocked) {
                socket.emit('device-blocked', { message: 'Bu cihaz kasa tarafından engellenmiştir.' });
                socket.disconnect(true);
                return;
            }

            saveMobileDevicesToStorage();
            broadcastMobileDevicesList();
            broadcastMobileClientsCount();

            socket.on('register-device', (info) => {
                const { deviceId, name, platform } = info || {};
                if (deviceId) {
                    let existing = registeredMobileDevices.find(d => d.deviceId === deviceId || d.socketId === socket.id);
                    if (existing) {
                        existing.deviceId = deviceId;
                        if (name) existing.name = name;
                        if (platform) existing.platform = platform;
                        existing.status = 'online';
                        existing.socketId = socket.id;
                        existing.lastSeen = new Date().toISOString();
                    } else {
                        existing = {
                            deviceId,
                            name: name || `Mobil Cihaz (${deviceId.slice(-4)})`,
                            ip: clientIp,
                            platform: platform || 'android',
                            status: 'online',
                            blocked: false,
                            lastSeen: new Date().toISOString(),
                            socketId: socket.id
                        };
                        registeredMobileDevices.push(existing);
                    }
                    saveMobileDevicesToStorage();
                    broadcastMobileDevicesList();
                    broadcastMobileClientsCount();
                }
            });

            socket.on('disconnect', () => {
                console.log('Mobile device disconnected:', socket.id);
                const dev = registeredMobileDevices.find(d => d.socketId === socket.id);
                if (dev) {
                    dev.status = 'offline';
                    dev.socketId = null;
                    dev.lastSeen = new Date().toISOString();
                    saveMobileDevicesToStorage();
                    broadcastMobileDevicesList();
                }
                broadcastMobileClientsCount();
            });

            socket.on('update-product', (product) => {
                db.productOps.addOrUpdate(product);
                socket.broadcast.emit('product-updated', product);
                broadcastToAll('refresh-data');
            });

            socket.on('delete-product', (data) => {
                if (data && data.barcode) {
                    db.productOps.delete(data.barcode);
                    socket.broadcast.emit('product-deleted', { barcode: data.barcode });
                    broadcastToAll('refresh-data');
                }
            });

            socket.on('complete-sale', (saleData) => {
                if (saleData && saleData.items && saleData.items.length > 0) {
                    const devName = saleData.deviceName || 'Mobil Şube';
                    const saleId = db.saleOps.create(saleData.total, saleData.items, saleData.paymentMethod || 'Nakit', devName, saleData.discount || 0);
                    if (saleId) {
                        socket.broadcast.emit('sale-completed', { saleId, ...saleData });
                        broadcastToAll('refresh-data');
                    }
                }
            });
        });

        const port = 3000;
        
        function sendSyncServerInfo() {
            const { networkInterfaces } = require('os');
            const nets = networkInterfaces();
            let addresses = [];
            
            for (const name of Object.keys(nets)) {
                for (const net of nets[name]) {
                    if (net.family === 'IPv4' && !net.internal) {
                        addresses.push(net.address);
                    }
                }
            }

            broadcastToAll('sync-server-info', { addresses, port });
            broadcastMobileDevicesList();
            broadcastMobileClientsCount();
        }

        // IPC Handlers for Mobile Device Management
        ipcMain.on('get-sync-server-info', () => {
            sendSyncServerInfo();
        });

        ipcMain.on('get-mobile-clients-count', () => {
            broadcastMobileClientsCount();
        });

        ipcMain.on('get-mobile-devices', (event) => {
            event.reply('mobile-devices-list', { devices: registeredMobileDevices });
        });

        ipcMain.on('rename-mobile-device', (event, { deviceId, name }) => {
            const dev = registeredMobileDevices.find(d => d.deviceId === deviceId);
            if (dev && name) {
                dev.name = name.trim();
                saveMobileDevicesToStorage();
                broadcastMobileDevicesList();
            }
        });

        ipcMain.on('disconnect-mobile-device', (event, { deviceId }) => {
            const dev = registeredMobileDevices.find(d => d.deviceId === deviceId);
            if (dev) {
                if (dev.socketId && io && io.sockets) {
                    const socket = io.sockets.sockets.get(dev.socketId);
                    if (socket) {
                        socket.emit('device-disconnected', { message: 'Bağlantınız masaüstü kasa tarafından kesildi.' });
                        socket.disconnect(true);
                    }
                }
                dev.status = 'offline';
                dev.socketId = null;
                dev.lastSeen = new Date().toISOString();
                saveMobileDevicesToStorage();
                broadcastMobileDevicesList();
                broadcastMobileClientsCount();
            }
        });

        ipcMain.on('toggle-block-mobile-device', (event, { deviceId }) => {
            const dev = registeredMobileDevices.find(d => d.deviceId === deviceId);
            if (dev) {
                dev.blocked = !dev.blocked;
                if (dev.blocked && dev.socketId && io && io.sockets) {
                    const socket = io.sockets.sockets.get(dev.socketId);
                    if (socket) {
                        socket.emit('device-blocked', { message: 'Cihazınız kasa yöneticisi tarafından engellendi.' });
                        socket.disconnect(true);
                    }
                    dev.status = 'offline';
                    dev.socketId = null;
                }
                saveMobileDevicesToStorage();
                broadcastMobileDevicesList();
                broadcastMobileClientsCount();
            }
        });

        ipcMain.on('delete-mobile-device', (event, { deviceId }) => {
            const dev = registeredMobileDevices.find(d => d.deviceId === deviceId);
            if (dev) {
                if (dev.socketId && io && io.sockets) {
                    const socket = io.sockets.sockets.get(dev.socketId);
                    if (socket) {
                        socket.emit('device-disconnected', { message: 'Cihazınız kayıtlardan silindi.' });
                        socket.disconnect(true);
                    }
                }
                registeredMobileDevices = registeredMobileDevices.filter(d => d.deviceId !== deviceId);
                saveMobileDevicesToStorage();
                broadcastMobileDevicesList();
                broadcastMobileClientsCount();
            }
        });
        
        server.listen(port, '0.0.0.0', () => {
            console.log(`Sync server running on port ${port}`);
            if (mainWindow) {
                if (!mainWindow.webContents.isLoading()) {
                    sendSyncServerInfo();
                }
                mainWindow.webContents.on('did-finish-load', () => {
                    sendSyncServerInfo();
                });
            }
        });
    }

    startSyncServer();
    setupAutoUpdater();
});

function setupAutoUpdater() {
    autoUpdater.autoDownload = true; // Automatically download the update

    autoUpdater.on('checking-for-update', () => {
        broadcastToAll('update-status', { status: 'checking', message: 'Güncellemeler denetleniyor...' });
    });
    
    autoUpdater.on('update-available', (info) => {
        let releaseNotes = '';
        if (info.releaseNotes) {
            releaseNotes = typeof info.releaseNotes === 'string' ? info.releaseNotes : info.releaseNotes.map(n => n.note).join('<br>');
        }
        broadcastToAll('update-status', { 
            status: 'available', 
            version: info.version, 
            message: `Yeni sürüm bulundu: v${info.version}. İndiriliyor...`,
            releaseNotes: releaseNotes
        });
    });
    
    autoUpdater.on('update-not-available', () => {
        broadcastToAll('update-status', { status: 'not-available', message: 'Yazılımınız güncel.' });
    });
    
    autoUpdater.on('error', (err) => {
        broadcastToAll('update-status', { status: 'error', message: `Güncelleme hatası: ${err.message}` });
    });
    
    autoUpdater.on('download-progress', (progressObj) => {
        const speedKbs = (progressObj.bytesPerSecond / 1024).toFixed(2);
        broadcastToAll('update-progress', {
            percent: Math.round(progressObj.percent),
            speed: speedKbs + ' KB/s',
            transferred: (progressObj.transferred / (1024 * 1024)).toFixed(2) + ' MB',
            total: (progressObj.total / (1024 * 1024)).toFixed(2) + ' MB'
        });
    });
    
    autoUpdater.on('update-downloaded', (info) => {
        broadcastToAll('update-status', { status: 'downloaded', version: info.version, message: 'Güncelleme indirildi. Kurulum için hazır.' });
    });

    // IPC listeners
    ipcMain.on('check-for-updates', () => {
        if (!app.isPackaged) {
            broadcastToAll('update-status', { status: 'checking', message: 'Güncellemeler denetleniyor...' });
            setTimeout(() => {
                broadcastToAll('update-status', { status: 'not-available', message: 'Yazılımınız güncel.' });
            }, 1500);
            return;
        }

        autoUpdater.checkForUpdatesAndNotify().catch(err => {
            broadcastToAll('update-status', { status: 'error', message: `Hata: ${err.message}` });
        });
    });

    ipcMain.on('install-update-now', () => {
        autoUpdater.quitAndInstall();
    });

    // Automatically check for updates 5 seconds after startup
    setTimeout(() => {
        broadcastToAll('update-status', { status: 'checking', message: 'Güncellemeler denetleniyor...' });
        
        // If in development mode (unpackaged), autoUpdater usually fails or behaves unpredictably.
        if (!app.isPackaged) {
            setTimeout(() => {
                broadcastToAll('update-status', { status: 'not-available', message: 'Yazılımınız güncel.' });
            }, 1500);
            return;
        }

        autoUpdater.checkForUpdatesAndNotify().catch(err => {
            console.error("Auto updater check failed on startup:", err);
        });
    }, 5000);
}

app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') {
        app.quit();
    }
});
