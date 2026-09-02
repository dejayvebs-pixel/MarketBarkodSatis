// Market POS - Business Actions (Checkout, Product Management, Excel, Backup)
const { ipcRenderer } = require('electron');
const { showToast, showCustomConfirm } = require('./utils');
const { addNotification } = require('./notifications');

async function checkout(cart, total, paymentMethod = 'Nakit', cashierName = '', discount = 0) {
    if (cart.length === 0) return false;
    
    try {
        const saleId = await ipcRenderer.invoke('complete-sale', { total, items: cart, paymentMethod, cashier: cashierName, discount: discount || 0 });
        if (saleId) {
            addNotification(`Satış Tamamlandı: ${total.toFixed(2)} ₺`, "sale");
            return saleId;
        }
    } catch (err) {
        console.error("Checkout error:", err);
        showToast("Satış kaydedilirken hata oluştu.", "error");
    }
    return false;
}

async function saveProduct(productData, originalBarcode) {
    try {
        const result = await ipcRenderer.invoke('save-product', productData, originalBarcode);
        if (result) {
            showToast("Ürün başarıyla kaydedildi.");
            addNotification(`Ürün güncellendi/eklendi: ${productData.name}`, "info");
            return true;
        }
    } catch (err) {
        console.error("Save product error:", err);
        showToast("Ürün kaydedilemedi.", "error");
    }
    return false;
}

async function deleteProduct(barcode) {
    return new Promise((resolve) => {
        showCustomConfirm(
            "Ürün Silme",
            "Bu ürünü silmek istediğinize emin misiniz?",
            async () => {
                try {
                    const result = await ipcRenderer.invoke('delete-product', barcode);
                    if (result) {
                        showToast("Ürün silindi.");
                        addNotification(`Ürün silindi: ${barcode}`, "delete");
                        resolve(true);
                    }
                } catch (err) {
                    console.error("Delete error:", err);
                    showToast("Ürün silinemedi.", "error");
                    resolve(false);
                }
            }
        );
    });
}

async function exportToExcel(products) {
    const timestamp = new Date().toISOString().split('T')[0];
    const fileName = `Stok_Listesi_${timestamp}.xlsx`;
    
    // Map products to ensure extraBarcodes is formatted as a comma-separated string
    const mappedProducts = products.map(p => {
        const copy = { ...p };
        if (Array.isArray(copy.extraBarcodes)) {
            copy.extraBarcodes = copy.extraBarcodes.join(', ');
        }
        return copy;
    });

    try {
        const result = await ipcRenderer.invoke('export-excel', { data: mappedProducts, fileName });
        if (result) showToast("Excel başarıyla dışa aktarıldı.");
    } catch (err) {
        showToast("Dışa aktarma hatası.", "error");
    }
}

async function importExcel() {
    try {
        const result = await ipcRenderer.invoke('import-excel');
        if (result && result.success) {
            showToast(`${result.count} ürün başarıyla içe aktarıldı.`);
            addNotification(`${result.count} ürün Excel'den eklendi/güncellendi.`, "sync");
            return true;
        }
    } catch (err) {
        console.error("Import error:", err);
        showToast("İçe aktarma hatası oluştu.", "error");
    }
    return false;
}

async function performBackup() {
    try {
        // perform-backup IPC kanalı kaldırıldı; doğrudan renderer'daki runBackup kullanılıyor
        if (typeof window.runBackup === 'function') {
            const result = await window.runBackup(true);
            if (result) {
                showToast("Yedekleme başarılı.");
                addNotification("Sistem yedeği alındı.", "sync");
            } else {
                showToast("Yedekleme sırasında bir sorun oluştu.", "error");
            }
        } else {
            showToast("Yedekleme fonksiyonu bulunamadı.", "error");
        }
    } catch (err) {
        console.error("performBackup error:", err);
        showToast("Yedekleme hatası.", "error");
    }
}

module.exports = { 
    checkout, 
    saveProduct, 
    deleteProduct, 
    exportToExcel,
    importExcel,
    performBackup
};
