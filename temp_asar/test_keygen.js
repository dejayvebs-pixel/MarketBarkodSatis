const crypto = require('crypto');

const SECRET_SALT = "DeJaMarket_MasterSecuritySalt_2026_KeyGen";

async function generateCustomerKeyWebCrypto(hwid) {
    if (!hwid) return '';
    const cleanHwid = String(hwid).toUpperCase().replace(/[^A-Z0-9]/g, '');
    const encoder = new TextEncoder();
    const keyData = encoder.encode(SECRET_SALT);
    const messageData = encoder.encode(cleanHwid);

    const cryptoKey = await crypto.webcrypto.subtle.importKey(
        'raw', keyData, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']
    );
    const signature = await crypto.webcrypto.subtle.sign('HMAC', cryptoKey, messageData);
    const hashArray = Array.from(new Uint8Array(signature));
    const hashHex = hashArray.map(b => b.toString(16).padStart(2, '0')).join('').toUpperCase();
    return `${hashHex.substring(0, 4)}-${hashHex.substring(4, 8)}-${hashHex.substring(8, 12)}-${hashHex.substring(12, 16)}`;
}

function generateCustomerKeyNode(hwid) {
    if (!hwid) return '';
    const cleanHwid = String(hwid).toUpperCase().replace(/[^A-Z0-9]/g, '');
    const hash = crypto.createHmac('sha256', SECRET_SALT).update(cleanHwid).digest('hex').toUpperCase();
    return `${hash.substring(0, 4)}-${hash.substring(4, 8)}-${hash.substring(8, 12)}-${hash.substring(12, 16)}`;
}

async function test() {
    const testHwid = 'DEJA-8F92-4A3C-7711';
    const keyWebCrypto = await generateCustomerKeyWebCrypto(testHwid);
    const keyNode = generateCustomerKeyNode(testHwid);

    console.log('WebCrypto Key: ', keyWebCrypto);
    console.log('Node Key:      ', keyNode);
    console.log('MATCH?         ', keyWebCrypto === keyNode);
}

test();
