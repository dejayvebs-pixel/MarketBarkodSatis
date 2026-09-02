// Market POS - Checkout Scale Client Manager

class ScaleManager {
    constructor() {
        this.ipcRenderer = null;
        this.utils = null;
        this.pendingManualWeight = null;

        this.state = {
            enabled: false,
            type: 'serial',
            comPort: 'COM1',
            baudRate: 9600,
            model: 'cas',
            host: '192.168.1.100',
            port: 9100,
            simulatedWeight: 0.750,
            weight: 0.000,
            isStable: false,
            isConnected: false,
            statusText: 'Pasif'
        };
    }

    init(ipcRenderer, utils) {
        this.ipcRenderer = ipcRenderer;
        this.utils = utils;

        this.loadSettings();
        this.bindEvents();
        this.setupIpcListeners();

        // Eğer başlangıçta canlı terazi entegrasyonu aktifse otomatik başlat
        if (this.state.enabled) {
            this.startService();
        }

        // Başlangıçta COM portlarını doldur
        this.refreshComPorts();
    }

    loadSettings() {
        this.state.enabled = localStorage.getItem('checkoutScaleEnabled') === 'true';
        this.state.type = localStorage.getItem('checkoutScaleType') || 'serial';
        this.state.comPort = localStorage.getItem('checkoutScaleCom') || 'COM1';
        this.state.baudRate = parseInt(localStorage.getItem('checkoutScaleBaud') || '9600', 10);
        this.state.model = localStorage.getItem('checkoutScaleModel') || 'cas';
        this.state.host = localStorage.getItem('checkoutScaleIp') || '192.168.1.100';
        this.state.port = parseInt(localStorage.getItem('checkoutScalePort') || '9100', 10);
        this.state.simulatedWeight = parseFloat(localStorage.getItem('checkoutSimWeight') || '0.750');

        this.updateSettingsFormUI();
        this.updateLiveStripUI();
    }

    saveSettingsFromUI() {
        const enabled = document.getElementById('settings-checkout-scale-enabled')?.checked || false;
        const type = document.getElementById('settings-checkout-scale-type')?.value || 'serial';
        const comPort = document.getElementById('settings-checkout-scale-com-select')?.value || 'COM1';
        const baudRate = document.getElementById('settings-checkout-scale-baud')?.value || '9600';
        const model = document.getElementById('settings-checkout-scale-model')?.value || 'cas';
        const host = document.getElementById('settings-checkout-scale-ip')?.value || '192.168.1.100';
        const port = document.getElementById('settings-checkout-scale-port')?.value || '9100';
        const simWeight = document.getElementById('settings-sim-weight')?.value || '0.750';

        this.state.enabled = enabled;
        this.state.type = type;
        this.state.comPort = comPort;
        this.state.baudRate = parseInt(baudRate, 10);
        this.state.model = model;
        this.state.host = host;
        this.state.port = parseInt(port, 10);
        this.state.simulatedWeight = parseFloat(simWeight);

        localStorage.setItem('checkoutScaleEnabled', enabled ? 'true' : 'false');
        localStorage.setItem('checkoutScaleType', type);
        localStorage.setItem('checkoutScaleCom', comPort);
        localStorage.setItem('checkoutScaleBaud', baudRate);
        localStorage.setItem('checkoutScaleModel', model);
        localStorage.setItem('checkoutScaleIp', host);
        localStorage.setItem('checkoutScalePort', port);
        localStorage.setItem('checkoutSimWeight', simWeight);

        if (enabled) {
            this.startService();
        } else {
            this.stopService();
        }
    }

    updateSettingsFormUI() {
        const enabledEl = document.getElementById('settings-checkout-scale-enabled');
        const typeEl = document.getElementById('settings-checkout-scale-type');
        const comEl = document.getElementById('settings-checkout-scale-com-select');
        const baudEl = document.getElementById('settings-checkout-scale-baud');
        const modelEl = document.getElementById('settings-checkout-scale-model');
        const ipEl = document.getElementById('settings-checkout-scale-ip');
        const portEl = document.getElementById('settings-checkout-scale-port');
        const simEl = document.getElementById('settings-sim-weight');

        if (enabledEl) enabledEl.checked = this.state.enabled;
        if (typeEl) typeEl.value = this.state.type;
        if (comEl) comEl.value = this.state.comPort;
        if (baudEl) baudEl.value = String(this.state.baudRate);
        if (modelEl) modelEl.value = this.state.model;
        if (ipEl) ipEl.value = this.state.host;
        if (portEl) portEl.value = String(this.state.port);
        if (simEl) simEl.value = String(this.state.simulatedWeight);

        this.toggleConnTypeFields();
    }

    toggleConnTypeFields() {
        const type = document.getElementById('settings-checkout-scale-type')?.value || 'serial';
        const groupCom = document.getElementById('group-checkout-scale-com');
        const groupBaud = document.getElementById('group-checkout-scale-baud');
        const groupIp = document.getElementById('group-checkout-scale-ip');
        const groupSim = document.getElementById('group-checkout-scale-sim');

        if (groupCom) groupCom.style.display = (type === 'serial') ? 'block' : 'none';
        if (groupBaud) groupBaud.style.display = (type === 'serial') ? 'block' : 'none';
        if (groupIp) groupIp.style.display = (type === 'ip') ? 'block' : 'none';
        if (groupSim) groupSim.style.display = (type === 'simulator') ? 'block' : 'none';
    }

    async refreshComPorts() {
        if (!this.ipcRenderer) return;
        try {
            const ports = await this.ipcRenderer.invoke('get-com-ports');
            const selectEl = document.getElementById('settings-checkout-scale-com-select');
            if (selectEl) {
                const currentVal = selectEl.value || this.state.comPort || 'COM1';
                selectEl.innerHTML = '';
                const defaultPorts = ['COM1', 'COM2', 'COM3', 'COM4', 'COM5', 'COM6'];
                const allPorts = [...new Set([...ports, ...defaultPorts])].sort();
                
                allPorts.forEach(port => {
                    const opt = document.createElement('option');
                    opt.value = port;
                    opt.textContent = port + (ports.includes(port) ? ' (Aktif)' : '');
                    selectEl.appendChild(opt);
                });

                selectEl.value = currentVal;
            }
        } catch (e) {
            console.error("Failed to refresh COM ports:", e);
        }
    }

    async startService() {
        if (!this.ipcRenderer) return;
        const config = {
            type: this.state.type,
            comPort: this.state.comPort,
            baudRate: this.state.baudRate,
            host: this.state.host,
            port: this.state.port,
            model: this.state.model,
            simulatedWeight: this.state.simulatedWeight
        };

        try {
            const res = await this.ipcRenderer.invoke('start-checkout-scale', config);
            if (res && res.success) {
                if (this.utils) this.utils.showToast(res.message, "success");
            } else {
                if (this.utils) this.utils.showToast(res ? res.message : "Terazi başlatılamadı", "error");
            }
        } catch (err) {
            console.error("Start scale error:", err);
        }
    }

    async stopService() {
        if (!this.ipcRenderer) return;
        try {
            await this.ipcRenderer.invoke('stop-checkout-scale');
            this.state.isConnected = false;
            this.state.weight = 0.000;
            this.state.isStable = false;
            this.state.statusText = 'Pasif';
            this.updateLiveStripUI();
        } catch (e) {}
    }

    setupIpcListeners() {
        if (!this.ipcRenderer) return;
        this.ipcRenderer.on('scale-weight-update', (event, data) => {
            if (!data) return;
            this.state.isConnected = data.isConnected;
            this.state.weight = parseFloat(data.weight) || 0.000;
            this.state.isStable = !!data.isStable;
            this.state.statusText = data.statusText || '';

            this.updateLiveStripUI();
            this.updateSettingsStatusUI();
        });
    }

    updateLiveStripUI() {
        const stripEl = document.getElementById('live-scale-strip');
        const weightValEl = document.getElementById('scale-weight-val');
        const stableBadgeEl = document.getElementById('scale-stable-badge');
        const statusBadgeEl = document.getElementById('scale-status-badge');

        if (!stripEl) return;

        // Canlı terazi aktiflik durumuna göre göster/gizle
        stripEl.style.display = this.state.enabled ? 'flex' : 'none';

        if (weightValEl) {
            weightValEl.textContent = `${this.state.weight.toFixed(3)} kg`;
        }

        if (stableBadgeEl) {
            if (this.state.isConnected) {
                if (this.state.isStable) {
                    if (this.state.weight > 0) {
                        stableBadgeEl.textContent = '✓ KARARLI';
                        stableBadgeEl.className = 'scale-badge stable';
                    } else {
                        stableBadgeEl.textContent = '✓ HAZIR';
                        stableBadgeEl.className = 'scale-badge stable';
                    }
                } else {
                    stableBadgeEl.textContent = 'TARTILIYOR...';
                    stableBadgeEl.className = 'scale-badge unstable';
                }
            } else {
                stableBadgeEl.textContent = 'BAĞLI DEĞİL';
                stableBadgeEl.className = 'scale-badge unstable';
            }
        }

        if (statusBadgeEl) {
            statusBadgeEl.textContent = this.state.statusText || (this.state.isConnected ? 'Bağlı' : 'Pasif');
        }
    }

    updateSettingsStatusUI() {
        const iconEl = document.getElementById('checkout-scale-live-status-icon');
        const textEl = document.getElementById('checkout-scale-live-status-text');

        if (iconEl && textEl) {
            if (this.state.isConnected) {
                iconEl.style.color = 'var(--primary-color)';
                iconEl.textContent = 'power';
                textEl.style.color = 'var(--primary-color)';
                textEl.textContent = `Aktif: ${this.state.statusText} (${this.state.weight.toFixed(3)} kg)`;
            } else {
                iconEl.style.color = 'var(--text-muted)';
                iconEl.textContent = 'power_off';
                textEl.style.color = 'var(--text-muted)';
                textEl.textContent = `Pasif: ${this.state.statusText}`;
            }
        }
    }

    resetWeight() {
        if (this.state.type === 'simulator') {
            this.state.weight = 0.000;
            this.state.isStable = true;
            this.state.statusText = 'Simülatör Sıfırlandı';
            this.updateLiveStripUI();
            this.updateSettingsStatusUI();
            if (this.ipcRenderer) {
                this.ipcRenderer.invoke('set-simulator-weight', { weight: 0.000, isStable: true }).catch(() => {});
            }
        }
    }

    async triggerQuickWeigh() {
        const weightValEl = document.getElementById('scale-weight-val');
        
        // Ağırlık göstergesinde canlı yeşil parlatma görsel efekti
        if (weightValEl) {
            weightValEl.style.transition = 'all 0.15s ease';
            weightValEl.style.color = '#10b981';
            weightValEl.style.transform = 'scale(1.2)';
            setTimeout(() => {
                weightValEl.style.color = '';
                weightValEl.style.transform = '';
            }, 300);
        }

        let liveWeight = this.state.weight;

        // Doğrudan fiziki seri port donanımından anlık canlı okuma sorması yap
        if (this.ipcRenderer) {
            try {
                const res = await this.ipcRenderer.invoke('get-live-scale-weight');
                if (res && typeof res.weight === 'number') {
                    liveWeight = res.weight;
                    this.state.weight = liveWeight;
                    this.state.isStable = res.isStable;
                    this.updateLiveStripUI();
                    this.updateSettingsStatusUI();
                }
            } catch (e) {}
        }

        if (this.utils) {
            if (liveWeight > 0) {
                this.utils.showToast(`⚖️ Canlı Terazi Ağırlığı Çekildi: ${liveWeight.toFixed(3)} kg`, "success");
                this.utils.playBeep('success');
            } else {
                this.utils.showToast("Terazide ağırlık algılanmadı (0.000 kg). Ürünü teraziye koyup tekrar deneyin.", "warning");
            }
        }
    }

    isWeighedProduct(product) {
        if (!product) return false;
        const u = String(product.unit || '').toLowerCase().trim();
        return u === 'kg' || u === 'kilo' || u === 'kilogram' || u === 'gr' || u === 'gram' || product.isWeighed === true;
    }

    bindEvents() {
        // Ayarlar formundaki tür değiştiğinde göster/gizle
        const typeEl = document.getElementById('settings-checkout-scale-type');
        if (typeEl) {
            typeEl.onchange = () => this.toggleConnTypeFields();
        }

        // COM portları yenile butonu
        const refreshBtn = document.getElementById('btn-refresh-com-ports');
        if (refreshBtn) {
            refreshBtn.onclick = () => this.refreshComPorts();
        }

        // Başlat & Test Et Butonu
        const testBtn = document.getElementById('btn-test-start-checkout-scale');
        if (testBtn) {
            testBtn.onclick = () => {
                this.saveSettingsFromUI();
            };
        }

        // Simülatör Ağırlığı Gönder Butonu
        const applySimBtn = document.getElementById('btn-apply-sim-weight');
        if (applySimBtn) {
            applySimBtn.onclick = async () => {
                const val = parseFloat(document.getElementById('settings-sim-weight')?.value || 0);
                if (this.ipcRenderer) {
                    await this.ipcRenderer.invoke('set-simulator-weight', { weight: val, isStable: true });
                    if (this.utils) this.utils.showToast(`Simülatör ağırlığı ${val.toFixed(3)} kg yapıldı.`, "info");
                }
            };
        }

        // Canlı Ağırlık Al (TART) Butonu (Live Strip)
        const quickWeighBtn = document.getElementById('btn-scale-quick-weigh');
        if (quickWeighBtn) {
            quickWeighBtn.onclick = () => {
                this.triggerQuickWeigh();
            };
        }

        // F8 Kısayol Tuşu İle Canlı Ağırlık Al
        window.addEventListener('keydown', (e) => {
            if (e.key === 'F8') {
                e.preventDefault();
                this.triggerQuickWeigh();
            }
        });

        // Elle Ağırlık Gir Butonu (Live Strip)
        const manualBtn = document.getElementById('btn-scale-manual-entry');
        if (manualBtn) {
            manualBtn.onclick = () => {
                this.openManualWeightModal(null, 1, null);
            };
        }

        // Manuel Gramaj Inputunda Enter Tuşu
        const manualInputEl = document.getElementById('manual-weight-input');
        if (manualInputEl) {
            manualInputEl.onkeydown = (e) => {
                if (e.key === 'Enter') {
                    e.preventDefault();
                    this.submitManualWeight();
                }
            };
        }

        // Manuel Gramaj Modalı İptal & Kapat Butonları
        const cancelModalBtn = document.getElementById('manual-weight-cancel-btn');
        const closeModalBtn = document.getElementById('btn-close-manual-weight-modal');
        if (cancelModalBtn) cancelModalBtn.onclick = () => this.closeManualWeightModal();
        if (closeModalBtn) closeModalBtn.onclick = () => this.closeManualWeightModal();

        // Manuel Gramaj Modalı Ekle/Kaydet Butonu
        const addModalBtn = document.getElementById('manual-weight-add-btn');
        if (addModalBtn) {
            addModalBtn.onclick = () => {
                this.submitManualWeight();
            };
        }
    }

    submitManualWeight() {
        const inputEl = document.getElementById('manual-weight-input');
        const val = parseFloat(inputEl?.value || 0);
        if (isNaN(val) || val <= 0) {
            if (this.utils) this.utils.showToast("Lütfen geçerli bir kg miktarı girin (Örn: 0.750).", "warning");
            return;
        }

        // Terazi anlık kararlı ağırlığını güncelle
        this.state.weight = val;
        this.state.isStable = true;
        this.state.isConnected = true;
        this.state.statusText = 'Manuel Girildi';
        this.updateLiveStripUI();
        this.updateSettingsStatusUI();

        if (this.ipcRenderer) {
            this.ipcRenderer.invoke('set-simulator-weight', { weight: val, isStable: true }).catch(() => {});
        }

        if (this.utils) {
            this.utils.showToast(`Terazi ağırlığı ${val.toFixed(3)} kg olarak ayarlandı.`, "success");
        }

        const callback = this.onConfirmManualWeight;
        this.closeManualWeightModal();

        // Eğer belirli bir ürüne tıklanarak açıldıysa callback ile o ürünü sepete ekle
        if (typeof callback === 'function') {
            callback(val);
        }
    }

    openManualWeightModal(product, activeQty = 1, callback = null) {
        this.onConfirmManualWeight = callback;
        const modal = document.getElementById('manual-weight-modal');
        const titleEl = document.getElementById('manual-weight-product-name');
        const inputEl = document.getElementById('manual-weight-input');

        if (titleEl) {
            titleEl.textContent = product ? `${product.name} (Ağırlık Girin)` : 'Terazi Ağırlığı Girin';
        }

        if (inputEl) {
            inputEl.value = this.state.weight > 0 ? this.state.weight.toString() : '';
            setTimeout(() => {
                inputEl.focus();
                inputEl.select();
            }, 100);
        }

        if (modal) modal.classList.add('active');
    }

    closeManualWeightModal() {
        this.onConfirmManualWeight = null;
        const modal = document.getElementById('manual-weight-modal');
        if (modal) modal.classList.remove('active');
    }
}

const scaleManager = new ScaleManager();
module.exports = scaleManager;
