// Market POS - License UI Controller

class LicenseUIController {
    constructor() {
        this.ipcRenderer = null;
        this.utils = null;
        this.hwid = '';
        this.isLicensed = false;
    }

    async init(ipcRenderer, utils) {
        this.ipcRenderer = ipcRenderer;
        this.utils = utils;

        try {
            this.hwid = await this.ipcRenderer.invoke('get-hwid');
        } catch (e) {
            this.hwid = 'DEJA-UNKNOWN-HWID';
        }

        this.bindEvents();
        await this.checkLicenseOnStartup();
    }

    bindEvents() {
        const copyBtn = document.getElementById('btn-copy-hwid');
        const whatsappBtn = document.getElementById('btn-send-hwid-whatsapp');
        const activateBtn = document.getElementById('btn-activate-license');
        const inputKey = document.getElementById('license-key-input');

        if (copyBtn) {
            copyBtn.onclick = () => {
                if (this.hwid) {
                    navigator.clipboard.writeText(this.hwid);
                    if (this.utils) this.utils.showToast("Cihaz Kodu kopyalandı!", "info");
                }
            };
        }

        if (whatsappBtn) {
            whatsappBtn.onclick = () => {
                const msg = `Merhaba, De-Ja Market POS Yazılımı için Cihaz Kodum:\n💻 Cihaz Kodu: ${this.hwid}\n\nLisans anahtarımı rica ederim.`;
                const url = `https://api.whatsapp.com/send?text=${encodeURIComponent(msg)}`;
                try {
                    require('electron').shell.openExternal(url);
                } catch (e) {
                    window.open(url, '_blank');
                }
            };
        }

        if (activateBtn) {
            activateBtn.onclick = () => this.activateLicense();
        }

        if (inputKey) {
            inputKey.onkeydown = (e) => {
                if (e.key === 'Enter') {
                    e.preventDefault();
                    this.activateLicense();
                }
            };
        }

        const settingsLicenseBtn = document.getElementById('btn-show-license-modal-settings');
        if (settingsLicenseBtn) {
            settingsLicenseBtn.onclick = () => {
                this.showLicenseModal();
            };
        }

        const closeLicenseBtn = document.getElementById('btn-close-license-modal');
        if (closeLicenseBtn) {
            closeLicenseBtn.onclick = () => {
                this.hideLicenseModal();
            };
        }
    }

    async checkLicenseOnStartup() {
        const savedKey = localStorage.getItem('deja_license_key');
        
        const hwidDisplay = document.getElementById('license-hwid-display');
        if (hwidDisplay) hwidDisplay.value = this.hwid;
        
        // QR Kodu Oluştur
        const qrContainer = document.getElementById('license-hwid-qr');
        if (qrContainer && window.QRCodeHelper) {
            qrContainer.innerHTML = '';
            window.QRCodeHelper.render(qrContainer, this.hwid, 140);
        }
        
        const settingsHwidDisplay = document.getElementById('settings-hwid-text');
        if (settingsHwidDisplay) settingsHwidDisplay.textContent = this.hwid;

        if (savedKey) {
            const result = await this.ipcRenderer.invoke('verify-license', savedKey);
            if (result && result.valid) {
                this.isLicensed = true;
                this.hideLicenseModal();
                return;
            }
        }

        // Lisanssız durum -> Modalı göster
        this.isLicensed = false;
        this.showLicenseModal();
    }

    async activateLicense() {
        const inputKeyEl = document.getElementById('license-key-input');
        const statusMsgEl = document.getElementById('license-status-msg');
        const key = inputKeyEl?.value?.trim();

        if (!key) {
            if (statusMsgEl) {
                statusMsgEl.textContent = "Lütfen lisans anahtarınızı veya Yönetici Kodunuzu girin.";
                statusMsgEl.style.color = "var(--danger)";
            }
            return;
        }

        const res = await this.ipcRenderer.invoke('verify-license', key);
        if (res && res.valid) {
            localStorage.setItem('deja_license_key', key);
            this.isLicensed = true;
            if (this.utils) this.utils.showToast(res.message, "success");
            this.hideLicenseModal();
        } else {
            if (statusMsgEl) {
                statusMsgEl.textContent = res ? res.message : "Geçersiz lisans anahtarı!";
                statusMsgEl.style.color = "var(--danger)";
            }
            if (this.utils) this.utils.showToast("Geçersiz lisans anahtarı!", "error");
        }
    }

    showLicenseModal() {
        const modal = document.getElementById('license-modal');
        if (modal) {
            modal.classList.add('active');
            const closeBtn = document.getElementById('btn-close-license-modal');
            if (closeBtn) {
                closeBtn.style.display = this.isLicensed ? 'block' : 'none';
            }
        }
    }

    hideLicenseModal() {
        const modal = document.getElementById('license-modal');
        if (modal) modal.classList.remove('active');
    }
}

const licenseUIController = new LicenseUIController();
module.exports = licenseUIController;
