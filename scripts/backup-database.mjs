
// Encrypted MongoDB snapshot with verified Cloudflare R2 storage.
// No restore or deletion is performed by this command.

import 'dotenv/config';

import { MongoClient, BSON } from 'mongodb';

import {
    randomBytes,
    createCipheriv,
    createDecipheriv,
    createHash
} from 'node:crypto';

import {
    gzipSync,
    gunzipSync
} from 'node:zlib';

import {
    readFile,
    writeFile,
    mkdir
} from 'node:fs/promises';

import {
    join,
    basename
} from 'node:path';

import { createBackupStorage } from '../services/backupStorageService.js';
import { createOpsAlertService } from '../services/opsAlertService.js';

const directory = process.env.KNOZO_BACKUP_DIRECTORY || '/srv/knozo/backups';

const key = Buffer.from(
    (
        await readFile(
            process.env.KNOZO_BACKUP_KEY_FILE || '/etc/knozo/backup.key',
            'utf8'
        )
    ).trim(),
    'base64'
);

if (key.length !== 32) {
    throw new Error('A separate 32-byte backup key is required');
}

// Decrypt and authenticate a backup.
function decode(bytes) {
    if (bytes.subarray(0, 6).toString() !== 'KNOZO1') {
        throw new Error('Unknown backup format');
    }

    const decipher = createDecipheriv(
        'aes-256-gcm',
        key,
        bytes.subarray(6, 18)
    );

    decipher.setAuthTag(bytes.subarray(-16));

    return gunzipSync(
        Buffer.concat([
            decipher.update(bytes.subarray(18, -16)),
            decipher.final()
        ])
    );
}

// Verify an existing local backup without creating a new one.
if (process.argv[2] === '--verify') {
    const file = process.argv[3];

    if (!file) {
        throw new Error('Backup path is required');
    }

    const data = BSON.EJSON.parse(
        decode(await readFile(file)).toString(),
        { relaxed: false }
    );

    console.log(JSON.stringify({
        verified: true,
        collections: data.collections.length,
        documents: data.collections.reduce(
            (n, collection) => n + collection.documents.length,
            0
        )
    }));

} else {

    const client = new MongoClient(
        process.env.DATABASE,
        { serverSelectionTimeoutMS: 10000 }
    );

    let session;

    try {
        // Connect to MongoDB.
        await client.connect();

        const db = client.db(
            process.env.DATABASE_NAME || undefined
        );

        // Discover application collections.
        const names = (
            await db.listCollections({ type: 'collection' }).toArray()
        ).filter(collection => !collection.name.startsWith('system.'));

        const collections = [];

        let size = 0;

        // Create a consistent database snapshot.
        session = client.startSession();

        session.startTransaction({
            readConcern: { level: 'snapshot' }
        });

        for (const info of names) {
            const collection = db.collection(info.name);

            const documents = [];

            for await (
                const document of collection.find(
                    {},
                    {
                        session,
                        batchSize: 100
                    }
                )
            ) {
                size += BSON.calculateObjectSize(document);

                if (size > 128 * 1024 * 1024) {
                    throw new Error(
                        'Snapshot exceeds memory budget; use a streaming backup'
                    );
                }

                documents.push(document);
            }

            collections.push({
                name: info.name,
                options: info.options,
                indexes: await collection.listIndexes().toArray(),
                documents
            });
        }

        await session.abortTransaction();

        // Serialize the database snapshot.
        const plain = Buffer.from(
            BSON.EJSON.stringify(
                {
                    format: 1,
                    createdAt: new Date(),
                    collections
                },
                { relaxed: false }
            )
        );

        // Encrypt using AES-256-GCM.
        const iv = randomBytes(12);

        const cipher = createCipheriv(
            'aes-256-gcm',
            key,
            iv
        );

        const encrypted = Buffer.concat([
            Buffer.from('KNOZO1'),
            iv,
            cipher.update(gzipSync(plain)),
            cipher.final(),
            cipher.getAuthTag()
        ]);

        // Save encrypted local backup.
        await mkdir(directory, {
            recursive: true,
            mode: 0o700
        });

        const path = join(
            directory,
            `database-${new Date().toISOString().replaceAll(':', '-')}.knozo`
        );

        await writeFile(
            path,
            encrypted,
            {
                mode: 0o600,
                flag: 'wx'
            }
        );

        // Verify local backup integrity.
        const restored = decode(await readFile(path));

        if (
            !createHash('sha256')
                .update(restored)
                .digest()
                .equals(
                    createHash('sha256')
                        .update(plain)
                        .digest()
                )
        ) {
            throw new Error('Backup readback mismatch');
        }

        // Upload encrypted backup to Cloudflare R2.
        // This also verifies remote content against SHA-256.
        const remote = await createBackupStorage().upload(
            encrypted,
            basename(path)
        );

        // Resolve previous backup incidents only after
        // successful local and remote backup verification.
        const alerts = createOpsAlertService();

        try {
            const recovery = await alerts.resolve(
                'knozo-backup.service'
            );

            if (recovery.recovered) {
                console.log(JSON.stringify({
                    event: 'backup_recovery',
                    unit: 'knozo-backup.service',
                    ...recovery
                }));
            }

        } catch (error) {
            // Email notification failure must not invalidate
            // an already verified database backup.
            console.error(JSON.stringify({
                event: 'backup_recovery_notification_failed',
                unit: 'knozo-backup.service',
                code: error.code || 'OPS_RECOVERY_EMAIL_FAILED'
            }));
        }

        // Final backup report.
        console.log(JSON.stringify({
            backup: path,
            verified: true,
            remote,
            collections: collections.length,
            documents: collections.reduce(
                (n, collection) => n + collection.documents.length,
                0
            ),
            bytes: encrypted.length
        }));

    } finally {
        await session?.endSession();
        await client.close();
    }
}
