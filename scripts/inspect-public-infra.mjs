import dns from 'node:dns/promises';
import tls from 'node:tls';
for (const hostname of ['knozo.tech', 'api.knozo.tech', '_dmarc.knozo.tech']) {
    for (const type of ['A', 'AAAA', 'CNAME', 'MX', 'TXT']) {
        try { console.log(JSON.stringify({ hostname, type, records: await dns.resolve(hostname, type) })); }
        catch (error) { console.log(JSON.stringify({ hostname, type, status: error.code })); }
    }
}
for (const hostname of ['knozo.tech', 'api.knozo.tech']) {
    await new Promise(resolve => {
        const socket = tls.connect({ host: hostname, port: 443, servername: hostname, rejectUnauthorized: true });
        const finish = result => { console.log(JSON.stringify({ hostname, tls: result })); socket.destroy(); resolve(); };
        socket.setTimeout(10000, () => finish('TIMEOUT'));
        socket.once('error', error => finish(error.code || 'UNAVAILABLE'));
        socket.once('secureConnect', () => {
            const cert = socket.getPeerCertificate();
            finish({ authorized: socket.authorized, validTo: cert.valid_to, subjectAltName: cert.subjectaltname });
        });
    });
}
