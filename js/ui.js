// Market POS - UI Rendering & Management
const { ipcRenderer } = require('electron');
const utils = require('./utils');

function renderQuickButtons(quickItems, dbProducts, containerId) {
    const grid = document.getElementById(containerId);
    if (!grid) return;
    
    grid.innerHTML = quickItems.map(item => {
        const product = dbProducts.find(p => p.barcode === item.barcode);
        const price = product ? product.price.toFixed(2) : '0.00';
        const imgSrc = item.image ? `assets/products/${item.image}` : `assets/products/${item.icon || 'inventory_2'}.png`;
        return `
            <button class="quick-item-btn" data-barcode="${item.barcode}" onclick="window.addByBarcode('${item.barcode}')" title="${item.name}">
                <img src="${imgSrc}" class="q-item-img" onerror="this.src='assets/products/inventory_2.png'" style="width: var(--quick-item-img-size, 38px); height: var(--quick-item-img-size, 38px); object-fit: contain;">
                <div class="q-name-text">${item.name}</div>
                <div class="q-price-text">${price} ₺</div>
            </button>
        `;
    }).join('');
}

function loadSettingsUI() {
    const businessName = localStorage.getItem('businessName') || 'Market POS';
    const businessAddress = localStorage.getItem('businessAddress') || '';
    const userName = localStorage.getItem('userName') || 'Yusuf Bey';
    const kdvRate = localStorage.getItem('kdvRate') || '18';
    const autoPrint = localStorage.getItem('autoPrint') === 'true' || localStorage.getItem('autoPrint') === null;
    const performanceMode = localStorage.getItem('performanceMode') === 'true';
    const backupInterval = localStorage.getItem('backupInterval') || '24';
    const backupPath = localStorage.getItem('backupPath') || '';
    const touchScale = localStorage.getItem('touchScale') || 'medium';
    const quickImageSize = localStorage.getItem('quickItemImageSize') || '64';
    const taxOffice = localStorage.getItem('taxOffice') || '';
    const taxNumber = localStorage.getItem('taxNumber') || '';
    const registerNo = localStorage.getItem('registerNo') || '';
    
    const scalePrefix = localStorage.getItem('scalePrefix') || '27';
    
    // Müşteri Ekranı Ayarlarını Yükle
    const customerWelcome = localStorage.getItem('customerDisplayWelcome') || 'Hoş Geldiniz';
    const customerThankYou = localStorage.getItem('customerDisplayThankYou') || 'Bizi Tercih Ettiğiniz İçin Teşekkür Ederiz';
    const customerColor = localStorage.getItem('customerDisplayColor') || '#10b981';
    
    const customerWelcomeEl = document.getElementById('settings-customer-welcome');
    const customerThankYouEl = document.getElementById('settings-customer-thankyou');
    const customerColorEl = document.getElementById('settings-customer-color');
    if (customerWelcomeEl) customerWelcomeEl.value = customerWelcome;
    if (customerThankYouEl) customerThankYouEl.value = customerThankYou;
    if (customerColorEl) customerColorEl.value = customerColor;

    // Yazdırma Ayarlarını Yükle
    const printPrinter = localStorage.getItem('printPrinter') || '';
    const printSize = localStorage.getItem('printSize') || '80mm';
    const printShowLogo = localStorage.getItem('printShowLogo') !== 'false';
    const printShowTitle = localStorage.getItem('printShowTitle') !== 'false';
    const printShowAddress = localStorage.getItem('printShowAddress') !== 'false';
    const printShowDatetime = localStorage.getItem('printShowDatetime') !== 'false';
    const printShowCashier = localStorage.getItem('printShowCashier') !== 'false';
    const printShowKdv = localStorage.getItem('printShowKdv') !== 'false';
    const printShowBarcode = localStorage.getItem('printShowBarcode') !== 'false';
    const printShowTaxInfo = localStorage.getItem('printShowTaxInfo') !== 'false';
    const printShowRegisterNo = localStorage.getItem('printShowRegisterNo') !== 'false';
    const printMarginLeft = localStorage.getItem('printMarginLeft') || '0';
    const printMarginRight = localStorage.getItem('printMarginRight') || '0';
    const printMarginTop = localStorage.getItem('printMarginTop') || '0';
    const printMarginBottom = localStorage.getItem('printMarginBottom') || '0';
    const printFooter = localStorage.getItem('printFooter') || 'İyi günler dileriz. Yine bekleriz...';
    const printLineStyle = localStorage.getItem('printLineStyle') || 'dashed';
    const printFontFamily = localStorage.getItem('printFontFamily') || 'sans-serif';
    const printFontSizeScale = localStorage.getItem('printFontSizeScale') || '100';
    const printEodShowRefunds = localStorage.getItem('printEodShowRefunds') !== 'false';
    const printEodShowNet = localStorage.getItem('printEodShowNet') !== 'false';
    const printEodShowStats = localStorage.getItem('printEodShowStats') !== 'false';
    const printEodFooter = localStorage.getItem('printEodFooter') || 'DE-JA MARKET POS SİSTEMİ\nRapor Başarıyla Tamamlandı.';
    const printAutoPayment = localStorage.getItem('printAutoPayment') !== 'false';

    const printPrinterEl = document.getElementById('settings-print-printer');
    const printSizeEl = document.getElementById('settings-print-size');
    const printShowLogoEl = document.getElementById('settings-print-show-logo');
    const printShowTitleEl = document.getElementById('settings-print-show-title');
    const printShowAddressEl = document.getElementById('settings-print-show-address');
    const printShowDatetimeEl = document.getElementById('settings-print-show-datetime');
    const printShowCashierEl = document.getElementById('settings-print-show-cashier');
    const printShowKdvEl = document.getElementById('settings-print-show-kdv');
    const printShowBarcodeEl = document.getElementById('settings-print-show-barcode');
    const printShowTaxInfoEl = document.getElementById('settings-print-show-tax-info');
    const printShowRegisterNoEl = document.getElementById('settings-print-show-register-no');
    const printMarginLeftEl = document.getElementById('settings-print-margin-left');
    const printMarginRightEl = document.getElementById('settings-print-margin-right');
    const printMarginTopEl = document.getElementById('settings-print-margin-top');
    const printMarginBottomEl = document.getElementById('settings-print-margin-bottom');
    const printFooterEl = document.getElementById('settings-print-footer');
    const printLineStyleEl = document.getElementById('settings-print-line-style');
    const printFontFamilyEl = document.getElementById('settings-print-font-family');
    const printFontSizeEl = document.getElementById('settings-print-font-size');

    const printEodShowRefundsEl = document.getElementById('settings-print-eod-show-refunds');
    const printEodShowNetEl = document.getElementById('settings-print-eod-show-net');
    const printEodShowStatsEl = document.getElementById('settings-print-eod-show-stats');
    const printEodFooterEl = document.getElementById('settings-print-eod-footer');
    const printAutoPaymentEl = document.getElementById('settings-print-auto-payment');

    if (printSizeEl) printSizeEl.value = printSize;
    if (printShowLogoEl) printShowLogoEl.checked = printShowLogo;
    if (printShowTitleEl) printShowTitleEl.checked = printShowTitle;
    if (printShowAddressEl) printShowAddressEl.checked = printShowAddress;
    if (printShowDatetimeEl) printShowDatetimeEl.checked = printShowDatetime;
    if (printShowCashierEl) printShowCashierEl.checked = printShowCashier;
    if (printShowKdvEl) printShowKdvEl.checked = printShowKdv;
    if (printShowBarcodeEl) printShowBarcodeEl.checked = printShowBarcode;
    if (printShowTaxInfoEl) printShowTaxInfoEl.checked = printShowTaxInfo;
    if (printShowRegisterNoEl) printShowRegisterNoEl.checked = printShowRegisterNo;
    if (printMarginLeftEl) printMarginLeftEl.value = printMarginLeft;
    if (printMarginRightEl) printMarginRightEl.value = printMarginRight;
    if (printMarginTopEl) printMarginTopEl.value = printMarginTop;
    if (printMarginBottomEl) printMarginBottomEl.value = printMarginBottom;
    if (printFooterEl) printFooterEl.value = printFooter;
    if (printLineStyleEl) printLineStyleEl.value = printLineStyle;
    if (printFontFamilyEl) printFontFamilyEl.value = printFontFamily;
    if (printFontSizeEl) printFontSizeEl.value = printFontSizeScale;

    if (printEodShowRefundsEl) printEodShowRefundsEl.checked = printEodShowRefunds;
    if (printEodShowNetEl) printEodShowNetEl.checked = printEodShowNet;
    if (printEodShowStatsEl) printEodShowStatsEl.checked = printEodShowStats;
    if (printEodFooterEl) printEodFooterEl.value = printEodFooter;
    if (printAutoPaymentEl) printAutoPaymentEl.checked = printAutoPayment;

    // Sistem yazıcılarını getir ve select elementini doldur
    ipcRenderer.invoke('get-printers').then(printers => {
        if (printPrinterEl) {
            printPrinterEl.innerHTML = '<option value="">Varsayılan Yazıcı</option>';
            printers.forEach(p => {
                const opt = document.createElement('option');
                opt.value = p.name;
                opt.textContent = p.name + (p.isDefault ? ' (Varsayılan)' : '');
                printPrinterEl.appendChild(opt);
            });
            printPrinterEl.value = printPrinter;
        }
    }).catch(err => {
        console.error("Yazıcılar yüklenirken hata:", err);
    });

    const triggerPreviewUpdate = () => {
        if (typeof window.updateReceiptLivePreview === 'function') {
            window.updateReceiptLivePreview();
        }
    };

    [printSizeEl, printShowLogoEl, printShowTitleEl, printShowAddressEl, printShowDatetimeEl, printShowCashierEl, printShowKdvEl, printShowBarcodeEl, printShowTaxInfoEl, printShowRegisterNoEl, printMarginLeftEl, printMarginRightEl, printMarginTopEl, printMarginBottomEl, printLineStyleEl, printFontFamilyEl, printFontSizeEl, printEodShowRefundsEl, printEodShowNetEl, printEodShowStatsEl, printAutoPaymentEl].forEach(el => {
        if (el) el.onchange = triggerPreviewUpdate;
    });

    if (printFooterEl) printFooterEl.oninput = triggerPreviewUpdate;
    if (printEodFooterEl) printEodFooterEl.oninput = triggerPreviewUpdate;
    if (printMarginLeftEl) printMarginLeftEl.oninput = triggerPreviewUpdate;
    if (printMarginRightEl) printMarginRightEl.oninput = triggerPreviewUpdate;
    if (printMarginTopEl) printMarginTopEl.oninput = triggerPreviewUpdate;
    if (printMarginBottomEl) printMarginBottomEl.oninput = triggerPreviewUpdate;

    const btnTabSale = document.getElementById('btn-preview-tab-sale');
    const btnTabPayment = document.getElementById('btn-preview-tab-payment');
    const btnTabEod = document.getElementById('btn-preview-tab-eod');

    window.currentReceiptPreviewTab = window.currentReceiptPreviewTab || 'sale';

    const updateTabStyles = () => {
        [btnTabSale, btnTabPayment, btnTabEod].forEach(b => {
            if (b) {
                b.classList.remove('active');
                b.style.background = 'transparent';
                b.style.color = 'var(--text-muted, #94a3b8)';
            }
        });

        if (window.currentReceiptPreviewTab === 'eod' && btnTabEod) {
            btnTabEod.classList.add('active');
            btnTabEod.style.background = '#ec4899';
            btnTabEod.style.color = '#ffffff';
        } else if (window.currentReceiptPreviewTab === 'payment' && btnTabPayment) {
            btnTabPayment.classList.add('active');
            btnTabPayment.style.background = '#10b981';
            btnTabPayment.style.color = '#ffffff';
        } else if (btnTabSale) {
            btnTabSale.classList.add('active');
            btnTabSale.style.background = 'var(--primary-color, #10b981)';
            btnTabSale.style.color = '#ffffff';
        }
    };

    if (btnTabSale) {
        btnTabSale.onclick = () => {
            window.currentReceiptPreviewTab = 'sale';
            updateTabStyles();
            triggerPreviewUpdate();
        };
    }

    if (btnTabPayment) {
        btnTabPayment.onclick = () => {
            window.currentReceiptPreviewTab = 'payment';
            updateTabStyles();
            triggerPreviewUpdate();
        };
    }

    if (btnTabEod) {
        btnTabEod.onclick = () => {
            window.currentReceiptPreviewTab = 'eod';
            updateTabStyles();
            triggerPreviewUpdate();
        };
    updateTabStyles();
    }

    updateTabStyles();
    setTimeout(triggerPreviewUpdate, 100);
    let scales = [];
    try {
        scales = JSON.parse(localStorage.getItem('scales')) || [];
    } catch(e) {
        scales = [];
    }

    const nameEl = document.getElementById('settings-business-name');
    const addressEl = document.getElementById('settings-business-address');
    const userEl = document.getElementById('settings-user-name');
    const kdvEl = document.getElementById('settings-kdv-rate');
    const autoPrintEl = document.getElementById('settings-auto-print');
    const performanceModeEl = document.getElementById('settings-performance-mode');
    const backupIntervalEl = document.getElementById('settings-backup-interval');
    const backupPathEl = document.getElementById('settings-backup-path');
    const touchScaleEl = document.getElementById('settings-touch-scale');
    const quickImageSizeEl = document.getElementById('settings-quick-image-size');
    const taxOfficeEl = document.getElementById('settings-tax-office');
    const taxNumberEl = document.getElementById('settings-tax-number');
    const registerNoEl = document.getElementById('settings-register-no');
    
    const scalePrefixEl = document.getElementById('settings-scale-prefix');
    
    if (nameEl) nameEl.value = businessName;
    if (addressEl) addressEl.value = businessAddress;
    if (userEl) userEl.value = userName;
    if (kdvEl) kdvEl.value = kdvRate;
    if (autoPrintEl) autoPrintEl.checked = autoPrint;
    if (performanceModeEl) performanceModeEl.checked = performanceMode;
    if (backupIntervalEl) backupIntervalEl.value = backupInterval;
    if (backupPathEl) backupPathEl.value = backupPath;
    if (touchScaleEl) touchScaleEl.value = touchScale;
    if (quickImageSizeEl) quickImageSizeEl.value = quickImageSize;
    if (taxOfficeEl) taxOfficeEl.value = taxOffice;
    if (taxNumberEl) taxNumberEl.value = taxNumber;
    if (registerNoEl) registerNoEl.value = registerNo;

    if (scalePrefixEl) scalePrefixEl.value = scalePrefix;
    
    // Geçici form için IP/Port veya COM göster/gizle dinleyicisi
    const newScaleConnTypeEl = document.getElementById('new-scale-conn-type');
    const toggleNewScaleFields = (type) => {
        const ipGroup = document.getElementById('new-scale-ip-group');
        const portGroup = document.getElementById('new-scale-port-group');
        const comGroup = document.getElementById('new-scale-com-group');
        if (type === 'ip') {
            if (ipGroup) ipGroup.style.display = 'block';
            if (portGroup) portGroup.style.display = 'block';
            if (comGroup) comGroup.style.display = 'none';
        } else {
            if (ipGroup) ipGroup.style.display = 'none';
            if (portGroup) portGroup.style.display = 'none';
            if (comGroup) comGroup.style.display = 'block';
        }
    };
    if (newScaleConnTypeEl) {
        toggleNewScaleFields(newScaleConnTypeEl.value);
        newScaleConnTypeEl.onchange = (e) => toggleNewScaleFields(e.target.value);
    }
    
    // POS Ayarlarını Yükle
    const posConnType = localStorage.getItem('posConnType') || 'simulator';
    const posIp = localStorage.getItem('posIp') || '192.168.1.150';
    const posPort = localStorage.getItem('posPort') || '4300';
    const posCom = localStorage.getItem('posCom') || 'COM2';

    const posConnTypeEl = document.getElementById('settings-pos-conn-type');
    const posIpEl = document.getElementById('settings-pos-ip');
    const posPortEl = document.getElementById('settings-pos-port');
    const posComEl = document.getElementById('settings-pos-com');

    if (posConnTypeEl) posConnTypeEl.value = posConnType;
    if (posIpEl) posIpEl.value = posIp;
    if (posPortEl) posPortEl.value = posPort;
    if (posComEl) posComEl.value = posCom;

    const togglePosFields = (type) => {
        const ipGroup = document.getElementById('pos-ip-group');
        const comGroup = document.getElementById('pos-com-group');
        if (type === 'ip') {
            if (ipGroup) ipGroup.style.display = 'grid';
            if (comGroup) comGroup.style.display = 'none';
        } else if (type === 'serial') {
            if (ipGroup) ipGroup.style.display = 'none';
            if (comGroup) comGroup.style.display = 'block';
        } else {
            if (ipGroup) ipGroup.style.display = 'none';
            if (comGroup) comGroup.style.display = 'none';
        }
    };

    if (posConnTypeEl) {
        togglePosFields(posConnTypeEl.value);
        posConnTypeEl.onchange = (e) => togglePosFields(e.target.value);
    }

    if (document.getElementById('settings-scale-prefix')) document.getElementById('settings-scale-prefix').value = scalePrefix;

    // Terazileri listele
    renderScalesList(scales);

    return {
        businessName, businessAddress, userName, kdvRate: parseInt(kdvRate), autoPrint,
        performanceMode, backupInterval, backupPath, touchScale, quickImageSize,
        scalePrefix, customerWelcome, customerThankYou, customerColor
    };
}

function renderScalesList(scales) {
    const container = document.getElementById('scales-list-container');
    if (!container) return;

    if (!scales || scales.length === 0) {
        container.innerHTML = `<div id="scales-empty-msg" style="text-align:center; padding:15px; color:var(--text-muted); font-size:12px;">Henüz tanımlı terazi bulunmuyor.</div>`;
        return;
    }

    container.innerHTML = scales.map((scale, index) => {
        const isIp = scale.type === 'ip';
        return `
            <div class="scale-setting-row" data-index="${index}" style="display:flex; flex-direction:column; gap:6px; background:rgba(255,255,255,0.02); padding:8px; border-radius:8px; border:1px solid rgba(255,255,255,0.05); margin-bottom: 4px;">
                <div style="display:grid; grid-template-columns: 1.5fr 1fr 2fr 90px 32px; gap:8px; align-items:center;">
                    <input type="text" class="scale-name" placeholder="Reyon/Terazi Adı" value="${scale.name || ''}" readonly style="padding:5px 8px; border-radius:6px; border:1px solid rgba(255,255,255,0.05); background:rgba(0,0,0,0.15); color:var(--text-muted); font-size:12px; outline:none; height: 28px; box-sizing: border-box;">
                    
                    <select class="scale-conn-type" disabled style="padding:5px 8px; border-radius:6px; border:1px solid rgba(255,255,255,0.05); background:rgba(0,0,0,0.15); color:var(--text-muted); font-size:12px; outline:none; cursor:not-allowed; height: 28px; box-sizing: border-box;">
                        <option value="ip" ${isIp ? 'selected' : ''}>TCP/IP (Ağ)</option>
                        <option value="serial" ${!isIp ? 'selected' : ''}>Seri Port</option>
                    </select>
                    
                    <!-- Dinamik detay alanları (Salt Okunur) -->
                    <div class="scale-details-fields" style="display:flex; gap:4px; align-items:center;">
                        <input type="text" class="scale-ip" placeholder="IP Adresi" value="${scale.ip || ''}" readonly style="display: ${isIp ? 'block' : 'none'}; flex: 2; padding:5px 8px; border-radius:6px; border:1px solid rgba(255,255,255,0.05); background:rgba(0,0,0,0.15); color:var(--text-muted); font-size:12px; outline:none; height: 28px; box-sizing: border-box;">
                        <input type="number" class="scale-port" placeholder="Port" value="${scale.port || ''}" readonly style="display: ${isIp ? 'block' : 'none'}; flex: 1; padding:5px 8px; border-radius:6px; border:1px solid rgba(255,255,255,0.05); background:rgba(0,0,0,0.15); color:var(--text-muted); font-size:12px; outline:none; height: 28px; box-sizing: border-box;">
                        
                        <input type="text" class="scale-com" placeholder="COM" value="${scale.com || ''}" readonly style="display: ${!isIp ? 'block' : 'none'}; width: 100%; padding:5px 8px; border-radius:6px; border:1px solid rgba(255,255,255,0.05); background:rgba(0,0,0,0.15); color:var(--text-muted); font-size:12px; outline:none; height: 28px; box-sizing: border-box;">
                    </div>
                    
                    <button type="button" class="btn btn-secondary test-single-scale-btn" data-index="${index}" style="font-size:11px; padding:0; height:28px; display:flex; align-items:center; justify-content:center; gap:2px; border: 1px solid var(--border-color); background: rgba(255,255,255,0.03);">
                        <span class="material-symbols-rounded" style="font-size:14px;">bolt</span> Test Et
                    </button>
                    
                    <button type="button" class="delete-single-scale-btn" data-index="${index}" style="color:var(--danger); display:flex; align-items:center; justify-content:center; padding:4px; height:28px; border:none; background:none; cursor:pointer;" title="Teraziyi Sil">
                        <span class="material-symbols-rounded" style="font-size:18px;">delete</span>
                    </button>
                </div>
                <div class="scale-status-text" data-index="${index}" style="font-size:10px; color:var(--text-muted); padding-left:4px; font-weight: 500;">Durum: Bağlantı henüz test edilmedi.</div>
            </div>
        `;
    }).join('');
}

function renderQuickItemsSettings(activeGroupItems = [], dbProducts = [], limit = 32) {
    const list = document.getElementById('quick-items-settings-list');
    if (!list) return;

    // Pad activeGroupItems to exactly `limit` elements
    const paddedItems = [...activeGroupItems];
    while (paddedItems.length < limit) {
        paddedItems.push({ barcode: '', name: '', image: '', icon: 'inventory_2' });
    }
    // Make sure we only show up to limit
    const itemsToShow = paddedItems.slice(0, limit);

    list.innerHTML = itemsToShow.map((item, index) => {
        const product = item.barcode ? dbProducts.find(p => p.barcode === item.barcode) : null;
        const displayName = product ? product.name : (item.barcode ? 'Ürün Tanımlanmamış' : 'Boş Slot');
        const imgSrc = item.image ? `assets/products/${item.image}` : `assets/products/${item.icon || 'inventory_2'}.png`;
        return `
            <div class="quick-item-setting-row" style="display:grid; grid-template-columns: 20px 24px 1.5fr 1.2fr 90px 36px 32px; gap:4px; align-items:center; background:rgba(255,255,255,0.02); padding:4px 8px; border-radius:6px; border:1px solid rgba(255,255,255,0.05);">
                <div class="quick-item-seq-num" style="font-size: 11px; font-weight: 700; color: var(--text-muted); text-align: center;">${index + 1}</div>
                <input type="checkbox" class="quick-item-checkbox" data-index="${index}" style="width:13px; height:13px; cursor:pointer;">
                <div class="q-setting-name-display" style="padding:3px 6px; font-size:12px; color:var(--text-main); font-weight:600; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;" title="${displayName}">${displayName}</div>
                <input type="text" class="q-setting-barcode" value="${item.barcode || ''}" placeholder="Barkod" style="padding:3px 6px; border-radius:4px; border:1px solid rgba(255,255,255,0.1); background:var(--bg-color); color:var(--text-main); font-size:12px; outline:none;">
                
                <button type="button" class="btn btn-secondary q-setting-upload-btn" data-index="${index}" style="padding: 4px 6px; font-size: 11px; height: 28px; display: flex; align-items: center; justify-content: center; gap: 4px; border: 1px solid var(--accent-color); background: rgba(99, 102, 241, 0.05); color: var(--accent-color); cursor: pointer; border-radius: 6px; font-weight: 600;">
                    <span class="material-symbols-rounded" style="font-size: 14px;">image</span>
                    Görsel Seç
                </button>
                <img class="q-setting-img-preview" src="${imgSrc}" onerror="this.src='assets/products/inventory_2.png'" style="width: 28px; height: 28px; object-fit: contain; border-radius: 4px; border: 1px solid rgba(255,255,255,0.1); background: rgba(0,0,0,0.2);">

                <input type="hidden" class="q-setting-image" value="${item.image || ''}">
                <input type="hidden" class="q-setting-icon" value="${item.icon || 'inventory_2'}">
                <div style="display: flex; flex-direction: column; gap: 2px; align-items: center; justify-content: center;">
                    <button type="button" class="q-setting-order-up" style="background: none; border: none; color: var(--primary-color); cursor: pointer; padding: 0; display: flex; align-items: center; justify-content: center; height: 14px; width: 20px;" title="Yukarı Taşı">
                        <span class="material-symbols-rounded" style="font-size: 18px; font-weight: 700;">keyboard_arrow_up</span>
                    </button>
                    <button type="button" class="q-setting-order-down" style="background: none; border: none; color: var(--primary-color); cursor: pointer; padding: 0; display: flex; align-items: center; justify-content: center; height: 14px; width: 20px;" title="Aşağı Taşı">
                        <span class="material-symbols-rounded" style="font-size: 18px; font-weight: 700;">keyboard_arrow_down</span>
                    </button>
                </div>
            </div>
        `;
    }).join('');

    const updateQuickItemSettingNumbers = () => {
        const currentRows = list.querySelectorAll('.quick-item-setting-row');
        currentRows.forEach((r, idx) => {
            const numEl = r.querySelector('.quick-item-seq-num');
            if (numEl) numEl.textContent = idx + 1;

            const checkbox = r.querySelector('.quick-item-checkbox');
            if (checkbox) checkbox.setAttribute('data-index', idx);

            const uploadBtn = r.querySelector('.q-setting-upload-btn');
            if (uploadBtn) uploadBtn.setAttribute('data-index', idx);
        });
    };

    // Bind dynamic barcode inputs, upload buttons click, and order buttons click
    const rows = list.querySelectorAll('.quick-item-setting-row');
    rows.forEach(row => {
        const btnUp = row.querySelector('.q-setting-order-up');
        if (btnUp) {
            btnUp.onclick = () => {
                const prev = row.previousElementSibling;
                if (prev) {
                    list.insertBefore(row, prev);
                    updateQuickItemSettingNumbers();
                }
            };
        }

        const btnDown = row.querySelector('.q-setting-order-down');
        if (btnDown) {
            btnDown.onclick = () => {
                const next = row.nextElementSibling;
                if (next) {
                    list.insertBefore(next, row);
                    updateQuickItemSettingNumbers();
                }
            };
        }

        const barcodeInput = row.querySelector('.q-setting-barcode');
        const nameDisplay = row.querySelector('.q-setting-name-display');
        if (barcodeInput && nameDisplay) {
            barcodeInput.oninput = (e) => {
                const barcode = e.target.value.trim();
                const product = dbProducts.find(p => p.barcode === barcode);
                nameDisplay.textContent = product ? product.name : (barcode ? 'Ürün Tanımlanmamış' : 'Boş Slot');
                nameDisplay.title = product ? product.name : (barcode ? 'Ürün Tanımlanmamış' : 'Boş Slot');
            };
        }

        const btn = row.querySelector('.q-setting-upload-btn');
        if (btn) {
            btn.onclick = async () => {
                try {
                    const uniqueName = await ipcRenderer.invoke('upload-quick-item-image');
                    if (uniqueName) {
                        const imgPreview = row.querySelector('.q-setting-img-preview');
                        const imgInput = row.querySelector('.q-setting-image');
                        if (imgPreview) imgPreview.src = `assets/products/${uniqueName}`;
                        if (imgInput) imgInput.value = uniqueName;
                        utils.showToast("Görsel başarıyla seçildi.", "success");
                    }
                } catch (err) {
                    console.error("Görsel yüklenemedi:", err);
                    utils.showToast("Görsel yüklenirken bir hata oluştu.", "error");
                }
            };
        }
    });

    // Checkbox olaylarını bağla (Sil butonu görünürlüğü için)
    const delBtn = document.getElementById('delete-selected-quick-items-btn');
    const selectAllCb = document.getElementById('select-all-quick-items');
    const checkboxes = document.querySelectorAll('.quick-item-checkbox');

    const updateDelBtnVisibility = () => {
        const checkedCount = document.querySelectorAll('.quick-item-checkbox:checked').length;
        if (delBtn) delBtn.style.display = checkedCount > 0 ? 'block' : 'none';
        if (selectAllCb) selectAllCb.checked = checkedCount === checkboxes.length && checkboxes.length > 0;
    };

    checkboxes.forEach(cb => {
        cb.onchange = updateDelBtnVisibility;
    });

    if (selectAllCb) {
        selectAllCb.onchange = (e) => {
            checkboxes.forEach(cb => cb.checked = e.target.checked);
            updateDelBtnVisibility();
        };
    }
}

module.exports = { renderQuickButtons, loadSettingsUI, renderScalesList, renderQuickItemsSettings };
