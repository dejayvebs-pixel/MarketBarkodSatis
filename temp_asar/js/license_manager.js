const crypto = require('crypto');
const { execSync } = require('child_process');
const os = require('os');

const MASTER_KEY = "7201908999454321299761692315";
const SECRET_SALT = "DeJaMarket_MasterSecuritySalt_2026_KeyGen";

class LicenseManager {
    constructor() {
        this.cachedHwid = null;
    }

    /**
     * Bilgisayarın benzersiz Donanım İmzası (HWID / Cihaz Kodu) üretir
     * Format: DEJA-XXXX-XXXX-XXXX
     */
    getHardwareId() {
        if (this.cachedHwid) return this.cachedHwid;

        let hardwareRaw = '';

        try {
            // Windows Anakart ve BIOS Seri No
            if (os.platform() === 'win32') {
                const baseboard = execSync('powershell -Command "(Get-CimInstance Win32_BaseBoard).SerialNumber"', { timeout: 3000 }).toString().trim();
                const bios = execSync('powershell -Command "(Get-CimInstance Win32_BIOS).SerialNumber"', { timeout: 3000 }).toString().trim();
                hardwareRaw += `${baseboard}-${bios}`;
            }
        } catch (e) {}

        // Fallback bilgileri (CPU, Hostname, Platform)
        try {
            const cpus = os.cpus().map(c => c.model).join('|');
            const hostname = os.hostname();
            const totalmem = os.totalmem();
            hardwareRaw += `|${cpus}|${hostname}|${totalmem}`;
        } catch (e) {}

        if (!hardwareRaw) {
            hardwareRaw = 'DEJA-DEFAULT-FALLBACK-HWID';
        }

        // Hash üretimi
        const hash = crypto.createHash('sha256').update(hardwareRaw).digest('hex').toUpperCase();
        const formatted = `DEJA-${hash.substring(0, 4)}-${hash.substring(4, 8)}-${hash.substring(8, 12)}`;
        
        this.cachedHwid = formatted;
        return formatted;
    }

    /**
     * Cihaz Koduna göre Müşteri Lisans Anahtarı üretir (HMAC-SHA256)
     * Format: XXXX-XXXX-XXXX-XXXX
     */
    generateCustomerLicenseKey(hwid) {
        if (!hwid) return '';
        const cleanHwid = String(hwid).toUpperCase().replace(/[^A-Z0-9]/g, '');
        const hmac = crypto.createHmac('sha256', SECRET_SALT);
        hmac.update(cleanHwid);
        const hash = hmac.digest('hex').toUpperCase();
        return `${hash.substring(0, 4)}-${hash.substring(4, 8)}-${hash.substring(8, 12)}-${hash.substring(12, 16)}`;
    }

    /**
     * Lisans anahtarını doğrular
     */
    verifyLicenseKey(inputKey, currentHwid) {
        if (!inputKey) return { valid: false, message: 'Lisans anahtarı boş olamaz.' };

        const cleanInput = String(inputKey).trim();

        // 1. Yönetici Master Kod Kontrolü ("7201908999454321299761692315")
        if (cleanInput === MASTER_KEY) {
            return {
                valid: true,
                isMaster: true,
                type: 'Sınırsız Yönetici Lisansı',
                message: 'Yönetici Master Kodu ile tam erişim sağlandı.'
            };
        }

        // 2. Müşteriye Özel Lisans Kontrolü
        const hwid = currentHwid || this.getHardwareId();
        const expectedKey = this.generateCustomerLicenseKey(hwid);

        const formattedInput = cleanInput.toUpperCase().replace(/[^A-Z0-9-]/g, '');
        if (formattedInput === expectedKey) {
            return {
                valid: true,
                isMaster: false,
                type: 'Müşteri Lisansı (Donanıma Bağlı)',
                message: 'Müşteri lisansı başarıyla doğrulandı.'
            };
        }

        return {
            valid: false,
            isMaster: false,
            message: 'Geçersiz lisans anahtarı! Bu lisans anahtarı bu cihaza ait değil.'
        };
    }

    getMasterKey() {
        return MASTER_KEY;
    }
}

const licenseManager = new LicenseManager();
module.exports = licenseManager;
