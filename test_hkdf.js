const crypto = require('crypto');
function hkdfExpand(prk, info) {
    const hmac = crypto.createHmac('sha256', prk);
    hmac.update(Buffer.from(info));
    hmac.update(Buffer.from([1]));
    return hmac.digest();
}
const prk = Buffer.alloc(32, 0); // dummy key
const hmacDirect = crypto.createHmac('sha256', prk).update(Buffer.from('enc\x01')).digest();
const hkdfExpandResult = hkdfExpand(prk, 'enc');
console.log('Direct:', hmacDirect.toString('hex'));
console.log('Expand:', hkdfExpandResult.toString('hex'));
