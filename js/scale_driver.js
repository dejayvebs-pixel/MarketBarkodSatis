const { exec, spawn } = require('child_process');
const net = require('net');
const fs = require('fs');

class ScaleDriver {
    constructor() {
        this.activeConfig = null;
        this.currentWeight = 0.000;
        this.isStable = false;
        this.isConnected = false;
        this.statusText = 'Bağlı Değil';
        
        this.serialProcess = null;
        this.nodeSerialFd = null;
        this.nodeSerialTimer = null;
        this.tcpSocket = null;
        this.simulatorTimer = null;
        this.broadcastFn = null;
        this.rawBuffer = '';
    }

    /**
     * Sistemde aktif olan COM portları listeler
     */
    async getAvailableComPorts() {
        return new Promise((resolve) => {
            exec(`powershell -NoProfile -Command "[System.IO.Ports.SerialPort]::GetPortNames()"`, (error, stdout) => {
                if (error || !stdout) {
                    resolve(['COM1', 'COM2', 'COM3', 'COM4']);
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

        const upperStr = str.toUpperCase();

        // Fiyat, Tutar, Toplam vb. tutar satırlarını terazi ağırlık verisinden süz
        if (upperStr.includes('TL') || upperStr.includes('₺') || upperStr.includes('TOTAL') || upperStr.includes('TUTAR') || upperStr.includes('FIYAT') || upperStr.includes('PRICE') || upperStr.includes('SUM')) {
            return null;
        }

        // Kararlılık tespiti (CAS ER formatları: "S  0.000kg" -> Kararlı, "US  0.500kg" -> Kararsız)
        let isStable = true;
        if (upperStr.startsWith('U') || upperStr.includes('US') || upperStr.includes('UNSTABLE') || upperStr.includes('SD')) {
            isStable = false;
        } else if (upperStr.startsWith('S') || upperStr.includes('ST') || upperStr.includes('STABLE')) {
            isStable = true;
        }

        // Ağırlık birimli (kg / g / gr) ifade arama (Örn: "0.750 kg", "NET: 0.750kg", "ST,GS,+  0.750kg")
        let match = str.match(/([+-]?\s*\d+(?:[\.,]\d+)?)\s*(kg|g|gr)\b/i);

        // Birimsiz ise sayısal ağırlık kalıbını dene (Örn: "ST,GS,+  0.750", "S  0.750")
        if (!match) {
            match = str.match(/([+-]?\s*\d+(?:[\.,]\d+)?)/i);
        }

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
     * Seri Port (COM) dinleyicisini Başlatır
     * Önce yerel Node.js Windows handle okuyucusunu dener (CH340/USB uyumluluğu için), başaramazsa PowerShell fall back kullanır.
     */
    startSerialListener(config) {
        const comPort = (config.comPort || 'COM1').toUpperCase();
        const baudRate = parseInt(config.baudRate, 10) || 9600;
        const deviceName = `\\\\.\\${comPort}`;

        let attempts = 0;
        const maxAttempts = 3;

        const tryOpenNative = () => {
            attempts++;
            exec(`mode ${comPort} baud=${baudRate} parity=N data=8 stop=1`, (modeErr) => {
                if (modeErr) {
                    console.warn(`[ScaleDriver] mode command warning on ${comPort}:`, modeErr.message);
                }

                fs.open(deviceName, 'r+', (openErr, fd) => {
                    if (openErr) {
                        console.warn(`[ScaleDriver] Node async open attempt ${attempts}/${maxAttempts} failed on ${comPort}: ${openErr.message}`);
                        if (attempts < maxAttempts) {
                            setTimeout(tryOpenNative, 400);
                            return;
                        }
                        this.isConnected = false;
                        this.statusText = `${comPort} Açılamadı (${openErr.message})`;
                        this.broadcastUpdate();
                        return;
                    }

                    this.nodeSerialFd = fd;
                    this.isConnected = true;
                    this.statusText = `${comPort} Dinleniyor (${baudRate} baud)`;
                    this.broadcastUpdate();

                    const readBuf = Buffer.alloc(2048);
                    this.rawBuffer = '';
                    let isReading = false;
                    let lastBroadcastWeight = -1;
                    let lastBroadcastStable = null;

                    const readLoop = () => {
                        if (this.nodeSerialFd === null) return;
                        if (isReading) return;

                        isReading = true;
                        fs.read(this.nodeSerialFd, readBuf, 0, readBuf.length, null, (readErr, bytesRead) => {
                            isReading = false;
                            if (this.nodeSerialFd === null) return;

                            if (!readErr && bytesRead > 0) {
                                const chunk = readBuf.subarray(0, bytesRead).toString('utf8');
                                this.rawBuffer += chunk;
                                const lines = this.rawBuffer.split(/[\r\n]+/);
                                this.rawBuffer = lines.pop() || '';

                                for (let line of lines) {
                                    line = line.trim();
                                    if (!line) continue;

                                    const parsed = this.parseRawData(line);
                                    if (parsed) {
                                        this.currentWeight = parsed.weight;
                                        this.isStable = parsed.isStable;
                                        this.statusText = `${comPort} - ${this.isStable ? 'Kararlı' : 'Kararsız'}`;
                                        this.broadcastUpdate();
                                    }
                                }
                            }

                            if (this.nodeSerialFd !== null) {
                                this.nodeSerialTimer = setTimeout(readLoop, 50);
                            }
                        });
                    };

                    readLoop();
                    console.log(`[ScaleDriver] ${comPort} portuna Asenkron Node handle ile bağlandı.`);
                });
            });
        };

        tryOpenNative();
        return { success: true, message: `${comPort} portu dinleniyor.` };
    }

    getLiveWeight() {
        return {
            weight: this.currentWeight,
            isStable: this.isStable,
            isConnected: this.isConnected,
            statusText: this.statusText
        };
    }

    startPowerShellSerialListener(comPort, baudRate) {
        const psScript = `
            $ErrorActionPreference = 'Stop'
            try {
                $port = New-Object System.IO.Ports.SerialPort
                $port.PortName = "${comPort}"
                $port.BaudRate = ${baudRate}
                $port.Parity = [System.IO.Ports.Parity]::None
                $port.DataBits = 8
                $port.StopBits = [System.IO.Ports.StopBits]::One
                $port.DtrEnable = $true
                $port.RtsEnable = $true
                $port.ReadTimeout = 1000
                $port.Open()
                [Console]::WriteLine("CONNECTED")
                
                $buf = New-Object byte[] 4096
                while ($true) {
                    try {
                        if ($port.BytesToRead -gt 0) {
                            $readCount = $port.Read($buf, 0, $buf.Length)
                            if ($readCount -gt 0) {
                                $text = [System.Text.Encoding]::ASCII.GetString($buf, 0, $readCount)
                                [Console]::Write($text)
                            }
                        }
                    } catch {
                        break
                    }
                    Start-Sleep -Milliseconds 50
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
                buffer = lines.pop();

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

        } catch (err) {
            this.isConnected = false;
            this.statusText = `Başlatma Hatası: ${err.message}`;
            this.broadcastUpdate();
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
        if (this.nodeSerialTimer) {
            clearTimeout(this.nodeSerialTimer);
            this.nodeSerialTimer = null;
        }

        if (this.nodeSerialFd !== null) {
            const fdToClose = this.nodeSerialFd;
            this.nodeSerialFd = null;
            try { fs.closeSync(fdToClose); } catch (e) {}
        }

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
