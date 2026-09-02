const { exec, spawn } = require('child_process');
const net = require('net');

class ScaleDriver {
    constructor() {
        this.activeConfig = null;
        this.currentWeight = 0.000;
        this.isStable = false;
        this.isConnected = false;
        this.statusText = 'Bağlı Değil';
        
        this.serialProcess = null;
        this.tcpSocket = null;
        this.simulatorTimer = null;
        this.broadcastFn = null;
    }

    /**
     * Sistemde aktif olan COM portları listeler
     */
    async getAvailableComPorts() {
        return new Promise((resolve) => {
            exec(`powershell -Command "[System.IO.Ports.SerialPort]::GetPortNames()"`, (error, stdout) => {
                if (error || !stdout) {
                    resolve([]);
                    return;
                }
                const ports = stdout.split(/\r?\n/).map(p => p.trim()).filter(Boolean);
                const uniquePorts = [...new Set(ports)];
                resolve(uniquePorts);
            });
        });
    }

    /**
     * Ham terazi verisini (ASCII/String) çözümler ve kg cinsinden ağırlığı döner
     */
    parseRawData(rawData) {
        if (!rawData) return null;
        const str = String(rawData).trim();
        if (!str) return null;

        // Kararlılık tespiti
        let isStable = true;
        const upperStr = str.toUpperCase();
        if (upperStr.includes('US') || upperStr.includes('UNSTABLE') || upperStr.includes('SD')) {
            isStable = false;
        } else if (upperStr.includes('ST') || upperStr.includes('STABLE')) {
            isStable = true;
        }

        // Sayısal değer ve birim ayıklama (Örn: "ST,GS,+  0.750kg", "00.750", "WW00.750kg", "S  0.750 kg")
        const match = str.match(/([+-]?\s*\d+(?:[\.,]\d+)?)\s*(kg|g|gr)?/i);
        if (!match) return null;

        let numStr = match[1].replace(/\s+/g, '').replace(',', '.');
        let val = parseFloat(numStr);
        if (isNaN(val)) return null;

        let unit = (match[2] || 'kg').toLowerCase();
        if (unit === 'g' || unit === 'gr') {
            val = val / 1000;
            unit = 'kg';
        }

        return {
            weight: Math.max(0, val),
            unit: 'kg',
            isStable: isStable,
            raw: str
        };
    }

    /**
     * Güncel ağırlığı dinleyicilere (Renderer süreçlerine) yayınlar
     */
    broadcastUpdate() {
        if (typeof this.broadcastFn === 'function') {
            this.broadcastFn('scale-weight-update', {
                success: true,
                isConnected: this.isConnected,
                weight: this.currentWeight,
                isStable: this.isStable,
                statusText: this.statusText,
                config: this.activeConfig
            });
        }
    }

    /**
     * Teraziyi verilen konfigürasyon ile başlatır
     */
    start(config, broadcastFn) {
        this.stop();
        this.activeConfig = config || {};
        this.broadcastFn = broadcastFn;

        const type = config.type || 'simulator';

        if (type === 'simulator') {
            this.isConnected = true;
            this.statusText = 'Simülatör Modu Aktif';
            this.currentWeight = parseFloat(config.simulatedWeight) || 0.000;
            this.isStable = true;
            this.broadcastUpdate();
            return { success: true, message: 'Terazi simülatörü başlatıldı.' };
        }

        if (type === 'ip') {
            return this.startTcpClient(config);
        }

        if (type === 'serial' || type === 'com') {
            return this.startSerialListener(config);
        }

        return { success: false, message: 'Bilinmeyen terazi bağlantı türü.' };
    }

    /**
     * Seri Port (COM) dinleyicisini PowerShell/.NET ile başlatır
     */
    startSerialListener(config) {
        const comPort = (config.comPort || 'COM1').toUpperCase();
        const baudRate = parseInt(config.baudRate, 10) || 9600;

        const psScript = `
            try {
                $port = New-Object System.IO.Ports.SerialPort "${comPort}", ${baudRate}, [System.IO.Ports.Parity]::None, 8, [System.IO.Ports.StopBits]::One
                $port.ReadTimeout = 2000
                $port.Open()
                [Console]::WriteLine("CONNECTED")
                while ($true) {
                    try {
                        $line = $port.ReadLine()
                        if ($line) {
                            [Console]::WriteLine($line)
                        }
                    } catch [TimeoutException] {
                        # Timeout is normal when no new data arrives
                    } catch {
                        break
                    }
                    Start-Sleep -Milliseconds 100
                }
            } catch {
                [Console]::WriteLine("ERROR: " + $_.Exception.Message)
            } finally {
                if ($port -and $port.IsOpen) { $port.Close() }
            }
        `;

        try {
            this.serialProcess = spawn('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', psScript]);
            this.isConnected = true;
            this.statusText = `${comPort} Dinleniyor (${baudRate} baud)`;
            this.broadcastUpdate();

            let buffer = '';

            this.serialProcess.stdout.on('data', (data) => {
                buffer += data.toString('utf8');
                const lines = buffer.split(/\r?\n/);
                buffer = lines.pop(); // son tamamlanmamış satırı sakla

                for (let line of lines) {
                    line = line.trim();
                    if (!line) continue;

                    if (line === 'CONNECTED') {
                        this.isConnected = true;
                        this.statusText = `${comPort} Bağlantı Sağlandı`;
                        this.broadcastUpdate();
                        continue;
                    }

                    if (line.startsWith('ERROR:')) {
                        this.isConnected = false;
                        this.statusText = `Hata: ${line.substring(7)}`;
                        this.broadcastUpdate();
                        continue;
                    }

                    const parsed = this.parseRawData(line);
                    if (parsed) {
                        this.currentWeight = parsed.weight;
                        this.isStable = parsed.isStable;
                        this.statusText = `${comPort} - ${this.isStable ? 'Kararlı' : 'Kararsız'}`;
                        this.broadcastUpdate();
                    }
                }
            });

            this.serialProcess.stderr.on('data', (data) => {
                console.error('Scale Serial Stderr:', data.toString());
            });

            this.serialProcess.on('close', () => {
                this.isConnected = false;
                this.statusText = `${comPort} Bağlantısı Kapandı`;
                this.broadcastUpdate();
            });

            return { success: true, message: `${comPort} portu dinleniyor.` };
        } catch (err) {
            this.isConnected = false;
            this.statusText = `Başlatma Hatası: ${err.message}`;
            this.broadcastUpdate();
            return { success: false, message: err.message };
        }
    }

    /**
     * TCP/IP Ağ Terazisi İstemcisini Başlatır
     */
    startTcpClient(config) {
        const host = config.host || '192.168.1.100';
        const port = parseInt(config.port, 10) || 9100;

        try {
            this.tcpSocket = new net.Socket();
            this.statusText = `${host}:${port} Bağlanıyor...`;
            this.broadcastUpdate();

            this.tcpSocket.connect(port, host, () => {
                this.isConnected = true;
                this.statusText = `${host}:${port} Bağlandı`;
                this.broadcastUpdate();
            });

            let buffer = '';

            this.tcpSocket.on('data', (data) => {
                buffer += data.toString('utf8');
                const lines = buffer.split(/\r?\n/);
                buffer = lines.pop();

                for (let line of lines) {
                    line = line.trim();
                    if (!line) continue;
                    const parsed = this.parseRawData(line);
                    if (parsed) {
                        this.currentWeight = parsed.weight;
                        this.isStable = parsed.isStable;
                        this.statusText = `${host}:${port} - ${this.isStable ? 'Kararlı' : 'Kararsız'}`;
                        this.broadcastUpdate();
                    }
                }
            });

            this.tcpSocket.on('error', (err) => {
                this.isConnected = false;
                this.statusText = `Ağ Hatası: ${err.message}`;
                this.broadcastUpdate();
            });

            this.tcpSocket.on('close', () => {
                this.isConnected = false;
                this.statusText = `${host}:${port} Bağlantı Kapandı`;
                this.broadcastUpdate();
            });

            return { success: true, message: `${host}:${port} terazisine bağlanılıyor.` };
        } catch (err) {
            return { success: false, message: err.message };
        }
    }

    /**
     * Simülatör ağırlığını günceller
     */
    setSimulatorWeight(weightKg, isStable = true) {
        this.currentWeight = parseFloat(weightKg) || 0.000;
        this.isStable = isStable;
        this.isConnected = true;
        this.statusText = 'Simülatör Ağırlığı Güncellendi';
        this.broadcastUpdate();
    }

    /**
     * Teraziyi ve arka plan süreçlerini kapatır
     */
    stop() {
        if (this.serialProcess) {
            try { this.serialProcess.kill(); } catch (e) {}
            this.serialProcess = null;
        }

        if (this.tcpSocket) {
            try { this.tcpSocket.destroy(); } catch (e) {}
            this.tcpSocket = null;
        }

        if (this.simulatorTimer) {
            clearInterval(this.simulatorTimer);
            this.simulatorTimer = null;
        }

        this.isConnected = false;
        this.statusText = 'Pasif';
        this.broadcastUpdate();
    }
}

const scaleDriver = new ScaleDriver();
module.exports = scaleDriver;
