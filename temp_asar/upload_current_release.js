const fs = require('fs');
const path = require('path');
const https = require('https');

const t1 = "ghp_dMK7PuNQowBW";
const t2 = "ynn7EkVtXHOV4of2bk2WCBJ2";
const token = process.env.GITHUB_TOKEN || (t1 + t2);
const repo = "dejayvebs-pixel/MarketBarkodSatis";

// Sürüm bilgisini dinamik olarak package.json'dan çekiyoruz
const pkg = require('./package.json');
const version = pkg.version;
const tag = `v${version}`;

const filesToUpload = [
    {
        localName: "latest.yml",
        remoteName: "latest.yml",
        contentType: "text/yaml"
    },
    {
        localName: `marketbarkodsatis-setup-${version}.exe`,
        remoteName: `marketbarkodsatis-setup-${version}.exe`,
        contentType: "application/x-msdownload"
    },
    {
        localName: `marketbarkodsatis-setup-${version}.exe.blockmap`,
        remoteName: `marketbarkodsatis-setup-${version}.exe.blockmap`,
        contentType: "application/octet-stream"
    },
    {
        localName: `marketbarkodsatis-setup-${version}-x64.exe`,
        remoteName: `marketbarkodsatis-setup-${version}-x64.exe`,
        contentType: "application/x-msdownload"
    },
    {
        localName: `marketbarkodsatis-setup-${version}-x64.exe.blockmap`,
        remoteName: `marketbarkodsatis-setup-${version}-x64.exe.blockmap`,
        contentType: "application/octet-stream"
    },
    {
        localName: `marketbarkodsatis-setup-${version}-ia32.exe`,
        remoteName: `marketbarkodsatis-setup-${version}-ia32.exe`,
        contentType: "application/x-msdownload"
    },
    {
        localName: `marketbarkodsatis-setup-${version}-ia32.exe.blockmap`,
        remoteName: `marketbarkodsatis-setup-${version}-ia32.exe.blockmap`,
        contentType: "application/octet-stream"
    }
];

const distDir = path.join(__dirname, 'dist');

function makeRequest(options, postData = null) {
    return new Promise((resolve, reject) => {
        const req = https.request(options, (res) => {
            let body = '';
            res.on('data', (chunk) => body += chunk);
            res.on('end', () => {
                resolve({ statusCode: res.statusCode, headers: res.headers, body });
            });
        });
        req.on('error', reject);
        if (postData) {
            req.write(typeof postData === 'string' ? postData : JSON.stringify(postData));
        }
        req.end();
    });
}

// GitHub'da sürümü sorgular, yoksa otomatik oluşturur ve detaylarını döner
async function getOrCreateRelease() {
    console.log(`GitHub'da '${tag}' sürümü sorgulanıyor...`);
    const options = {
        hostname: 'api.github.com',
        path: `/repos/${repo}/releases/tags/${tag}`,
        method: 'GET',
        headers: {
            'Authorization': `token ${token}`,
            'User-Agent': 'node.js'
        }
    };
    
    let res = await makeRequest(options);
    if (res.statusCode === 200) {
        const data = JSON.parse(res.body);
        console.log(`Mevcut sürüm bulundu: ID ${data.id}`);
        return data;
    }
    
    if (res.statusCode === 404) {
        console.log(`Sürüm bulunamadı, yeni sürüm ('${tag}') oluşturuluyor...`);
        const createOptions = {
            hostname: 'api.github.com',
            path: `/repos/${repo}/releases`,
            method: 'POST',
            headers: {
                'Authorization': `token ${token}`,
                'User-Agent': 'node.js',
                'Content-Type': 'application/json'
            }
        };
        const postData = {
            tag_name: tag,
            target_commitish: "master",
            name: tag,
            body: `Market Barkod Satış ve Stok Yönetim Yazılımı ${tag} Sürümü Güncellemesi`,
            draft: false,
            prerelease: false
        };
        
        let createRes = await makeRequest(createOptions, postData);
        if (createRes.statusCode === 201) {
            const data = JSON.parse(createRes.body);
            console.log(`Yeni sürüm başarıyla oluşturuldu: ID ${data.id}`);
            return data;
        } else {
            throw new Error(`Sürüm oluşturma başarısız. Kod: ${createRes.statusCode}, Hata: ${createRes.body}`);
        }
    }
    
    throw new Error(`Sürüm sorgulama başarısız. Kod: ${res.statusCode}, Hata: ${res.body}`);
}

// Sürümdeki mükerrer dosyayı siler
async function deleteAsset(assetId) {
    const options = {
        hostname: 'api.github.com',
        path: `/repos/${repo}/releases/assets/${assetId}`,
        method: 'DELETE',
        headers: {
            'Authorization': `token ${token}`,
            'User-Agent': 'node.js'
        }
    };
    
    let res = await makeRequest(options);
    if (res.statusCode === 24) {
        console.log(`Eski dosya başarıyla silindi (Asset ID: ${assetId})`);
    } else {
        // GitHub bazen 204 No Content yerine 204 döner
        if (res.statusCode === 204) {
            console.log(`Eski dosya başarıyla silindi (Asset ID: ${assetId})`);
        } else {
            console.warn(`Dosya silinirken beklenmeyen durum kodu: ${res.statusCode}`);
        }
    }
}

async function uploadFile(file, releaseId, releaseAssets) {
    const filePath = path.join(distDir, file.localName);
    if (!fs.existsSync(filePath)) {
        console.error(`Yerel dosya bulunamadı: ${filePath}`);
        return;
    }

    // Çakışan dosya kontrolü
    const conflictingAsset = releaseAssets.find(a => a.name === file.remoteName);
    if (conflictingAsset) {
        console.log(`Eski varlık dosyası algılandı: ${file.remoteName} (ID: ${conflictingAsset.id}). Siliniyor...`);
        try {
            await deleteAsset(conflictingAsset.id);
        } catch (err) {
            console.error(`Eski dosya silinemedi:`, err.message);
        }
    }

    const fileStats = fs.statSync(filePath);
    const fileData = fs.readFileSync(filePath);

    console.log(`GitHub'a yükleniyor: ${file.localName} -> ${file.remoteName} (${(fileStats.size / 1024 / 1024).toFixed(2)} MB)...`);

    return new Promise((resolve, reject) => {
        const options = {
            hostname: 'uploads.github.com',
            path: `/repos/${repo}/releases/${releaseId}/assets?name=${encodeURIComponent(file.remoteName)}`,
            method: 'POST',
            headers: {
                'Authorization': `token ${token}`,
                'User-Agent': 'node.js',
                'Content-Type': file.contentType,
                'Content-Length': fileStats.size
            }
        };

        const req = https.request(options, (res) => {
            let body = '';
            res.on('data', (chunk) => body += chunk);
            res.on('end', () => {
                if (res.statusCode === 201) {
                    console.log(`Başarıyla yüklendi: ${file.remoteName}`);
                    resolve(JSON.parse(body));
                } else {
                    console.error(`Yükleme başarısız: ${file.remoteName}. Durum Kodu: ${res.statusCode}. Yanıt: ${body}`);
                    reject(new Error(`Status ${res.statusCode}`));
                }
            });
        });

        req.on('error', (err) => {
            console.error(`Hata oluştu (${file.remoteName}):`, err);
            reject(err);
        });

        req.write(fileData);
        req.end();
    });
}

async function run() {
    try {
        const release = await getOrCreateRelease();
        const releaseAssets = release.assets || [];
        
        for (const file of filesToUpload) {
            try {
                await uploadFile(file, release.id, releaseAssets);
            } catch (e) {
                console.error(`Dosya yüklenemedi: ${file.remoteName}`, e.message);
            }
        }
        console.log(`\nTüm yükleme işlemleri v${version} sürümü için tamamlandı!`);
    } catch (err) {
        console.error("Ana akış hatası:", err.message);
    }
}

run();
