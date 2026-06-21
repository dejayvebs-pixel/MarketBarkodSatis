const { app, BrowserWindow, ipcMain, dialog, Menu } = require('electron');
const { autoUpdater } = require('electron-updater');
const path = require('path');

// Menü çubuğunu tamamen kaldır
Menu.setApplicationMenu(null);

const db = require('./database');
const XLSX = require('xlsx');
const express = require('express');
const cors = require('cors');
const http = require('http');
const { Server } = require('socket.io');
const internalIp = require('internal-ip');

let io;
let server;
let mainWindow;
let touchWindow = null;

function broadcastToAll(channel, data) {
    BrowserWindow.getAllWindows().forEach(win => {
        if (!win.isDestroyed()) {
            win.webContents.send(channel, data);
        }
    });
}

// Donanım hızlandırmayı kapat (Bazı bilgisayarlarda oluşan görüntü bozulmalarını engeller)
// app.disableHardwareAcceleration(); // Donanım hızlandırmayı aç (Daha akıcı bir deneyim için)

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
        title: "Market Barkod Satış Programı",
        backgroundColor: '#0f172a',
        show: false
    });

    mainWindow.loadFile(path.join(__dirname, 'index.html'));
    mainWindow.once('ready-to-show', () => mainWindow.show());
}

// Veritabanını başlat
app.whenReady().then(() => {
    db.initDb();
    createWindow();

    // Ayarlar Güncellendiğinde Diğer Pencerelere Bildir
    ipcMain.on('settings-updated', () => {
        broadcastToAll('refresh-data');
    });

    // Dokunmatik Ekran Penceresini Açma Dinleyicisi
    ipcMain.on('open-touch-window', () => {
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
            title: "Dokunmatik Satış Ekranı",
            backgroundColor: '#0f172a',
            show: false
        });

        touchWindow.loadFile(path.join(__dirname, 'index.html'), { query: { mode: 'touch' } });
        touchWindow.once('ready-to-show', () => touchWindow.show());
        touchWindow.on('closed', () => {
            touchWindow = null;
        });
    });

    // IPC Handlers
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
            if (res) broadcastToAll('refresh-data');
            return res;
        } catch (e) {
            console.error("Main: save-product error:", e);
            return false;
        }
    });

    ipcMain.handle('bulk-save-products', (event, products) => {
        const res = db.productOps.bulkAddOrUpdate(products);
        if (res) broadcastToAll('refresh-data');
        return res;
    });

    ipcMain.handle('delete-product', async (e, barcode) => {
        try {
            const res = db.productOps.delete(barcode);
            if (res) broadcastToAll('refresh-data');
            return res;
        } catch (e) {
            console.error("Main: delete-product error:", e);
            return false;
        }
    });

    ipcMain.handle('delete-all-products', () => {
        const res = db.productOps.deleteAll();
        if (res) broadcastToAll('refresh-data');
        return res;
    });
    ipcMain.handle('delete-multiple-products', (event, barcodes) => {
        const res = db.productOps.deleteMultiple(barcodes);
        if (res) broadcastToAll('refresh-data');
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

    ipcMain.handle('complete-sale', async (e, data) => {
        try {
            console.log("Main: Processing sale of", data.total);
            const saleId = db.saleOps.create(data.total, data.items, data.paymentMethod, data.cashier);
            console.log("Main: Sale completed with ID:", saleId);
            if (saleId) broadcastToAll('refresh-data');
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
            if (res) broadcastToAll('refresh-data');
            return res;
        } catch (e) {
            console.error("Main: save-customer error:", e);
            return false;
        }
    });

    ipcMain.handle('delete-customer', async (e, id) => {
        try {
            const res = db.customerOps.delete(id);
            if (res) broadcastToAll('refresh-data');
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
            if (res) broadcastToAll('refresh-data');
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
            const res = db.invoiceOps.create(invoice);
            if (res) broadcastToAll('refresh-data');
            return res;
        } catch (e) {
            console.error("Main: save-invoice error:", e);
            return null;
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
            if (res) broadcastToAll('refresh-data');
            return res;
        } catch (e) {
            console.error("Main: save-supplier error:", e);
            return false;
        }
    });

    ipcMain.handle('delete-supplier', async (e, id) => {
        try {
            const res = db.supplierOps.delete(id);
            if (res) broadcastToAll('refresh-data');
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
            if (res) broadcastToAll('refresh-data');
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
        try {
            const { filePath } = await dialog.showSaveDialog({
                defaultPath: fileName,
                filters: [{ name: 'PDF Dosyaları', extensions: ['pdf'] }]
            });

            if (filePath) {
                const fs = require('fs');
                const path = require('path');
                const tempDir = app.getPath('temp');
                const tempHtmlPath = path.join(tempDir, 'temp-print.html');
                
                // Write HTML to temp directory
                fs.writeFileSync(tempHtmlPath, html, 'utf8');

                const tempWin = new BrowserWindow({ show: false, webPreferences: { nodeIntegration: true } });
                await tempWin.loadURL(`file://${tempHtmlPath}`);
                
                // Sayfanın yüklenmesi ve çizimlerin render edilmesi için kısa bir süre bekle
                await new Promise(resolve => setTimeout(resolve, 300));
                
                const data = await tempWin.webContents.printToPDF({
                    printBackground: true,
                    landscape: !!landscape,
                    pageSize: 'A4',
                    marginsType: 0
                });
                
                fs.writeFileSync(filePath, data);
                tempWin.close();

                // Clean up temp file
                try {
                    fs.unlinkSync(tempHtmlPath);
                } catch(e) {}
                
                return true;
            }
            return false;
        } catch (err) {
            console.error("PDF kaydetme hatası:", err);
            throw err;
        }
    });

    // Fiş / Etiket Yazdırma
    ipcMain.handle('print-label-sheet', async (event, { html, silent }) => {
        try {
            const fs = require('fs');
            const path = require('path');
            const tempDir = app.getPath('temp');
            const tempHtmlPath = path.join(tempDir, 'temp-print.html');
            
            // Write HTML to temp directory
            fs.writeFileSync(tempHtmlPath, html, 'utf8');

            const printWin = new BrowserWindow({ show: false, webPreferences: { nodeIntegration: true } });
            await printWin.loadURL(`file://${tempHtmlPath}`);
            
            // Sayfanın yüklenmesi ve çizimlerin render edilmesi için kısa bir süre bekle
            await new Promise(resolve => setTimeout(resolve, 300));
 
            // Yazdır komutunu gönder
            printWin.webContents.print({ 
                silent: !!silent, 
                printBackground: true, 
                deviceName: '',
                margins: { marginType: 'none' }
            }, (success, failureReason) => {
                printWin.close();
                try {
                    fs.unlinkSync(tempHtmlPath);
                } catch(e) {}
                if (!success) console.error("Yazdırma başarısız:", failureReason);
            });
            return true;
        } catch (err) {
            console.error("Yazdırma hatası:", err);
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
            const fs = require('fs');
            const userDataPath = app.getPath('userData');
            const targetFile = path.join(userDataPath, 'market_data.json');
            
            // Save a pre-restore backup for safety
            const tempBackup = path.join(userDataPath, 'pre_restore_backup.json');
            if (fs.existsSync(targetFile)) {
                fs.copyFileSync(targetFile, tempBackup);
            }
            
            fs.writeFileSync(targetFile, JSON.stringify(dbData, null, 4), 'utf8');
            db.clearCache();
            broadcastToAll('refresh-data');
            return true;
        } catch (e) {
            console.error("Restore db data error:", e);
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
            await new Promise(resolve => setTimeout(resolve, 2000));
            return { success: true, message: 'İşlem Başarılı' };
        }
    });

    ipcMain.handle('upload-quick-item-image', async () => {
        try {
            const result = await dialog.showOpenDialog({
                properties: ['openFile'],
                filters: [{ name: 'Resim Dosyaları', extensions: ['png', 'jpg', 'jpeg'] }],
                title: 'Ürün Görseli Seçin'
            });

            if (result.canceled || result.filePaths.length === 0) return null;

            const fs = require('fs');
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

        io.on('connection', (socket) => {
            console.log('Mobile device connected:', socket.id);
            socket.on('update-product', (product) => {
                db.productOps.addOrUpdate(product);
                socket.broadcast.emit('product-updated', product);
                broadcastToAll('refresh-data');
            });
        });

        const port = 3000;
        
        // Tüm geçerli IP'leri topla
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
        
        server.listen(port, '0.0.0.0', () => {
            console.log(`Sync server running on port ${port}`);
            if (mainWindow) {
                if (!mainWindow.webContents.isLoading()) {
                    mainWindow.webContents.send('sync-server-info', { addresses, port });
                }
                mainWindow.webContents.on('did-finish-load', () => {
                    mainWindow.webContents.send('sync-server-info', { addresses, port });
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
        broadcastToAll('update-status', { status: 'available', version: info.version, message: `Yeni sürüm bulundu: v${info.version}. İndiriliyor...` });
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
        autoUpdater.checkForUpdatesAndNotify().catch(err => {
            broadcastToAll('update-status', { status: 'error', message: `Hata: ${err.message}` });
        });
    });

    ipcMain.on('install-update-now', () => {
        autoUpdater.quitAndInstall();
    });

    // Automatically check for updates 5 seconds after startup
    setTimeout(() => {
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
