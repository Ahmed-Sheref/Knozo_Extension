import { createHash } from 'node:crypto';
import { S3Client, PutObjectCommand, GetObjectCommand } from '@aws-sdk/client-s3';

export function createBackupStorage({ env = process.env, client } = {})
{
    return {
        async upload(bytes, name)
        {
            if (env.KNOZO_BACKUP_REMOTE_ENABLED !== 'true')
            {
                return { remoteVerified: false, enabled: false };
            }
            if (!Buffer.isBuffer(bytes) ||
                bytes.subarray(0, 6).toString() !== 'KNOZO1' ||
                !/^database-[A-Za-z0-9.T-]+\.knozo$/.test(name))
            {
                throw new Error('Invalid encrypted backup');
            }

            const bucket = env.KNOZO_BACKUP_R2_BUCKET,
                account = env.KNOZO_BACKUP_R2_ACCOUNT_ID;

            if (!bucket ||
                !/^[a-f0-9]{32}$/i.test(account ||
                    '') ||
                !env.KNOZO_BACKUP_R2_ACCESS_KEY_ID ||
                !env.KNOZO_BACKUP_R2_SECRET_ACCESS_KEY)
            {
                throw new Error('Remote backup storage is not configured');
            }

            const storage = client || new S3Client(
            {
                region: 'auto',
                endpoint: `https://${account}.r2.cloudflarestorage.com`,
                requestChecksumCalculation: 'WHEN_REQUIRED',
                responseChecksumValidation: 'WHEN_REQUIRED',
                credentials:
                {
                    accessKeyId: env.KNOZO_BACKUP_R2_ACCESS_KEY_ID,
                    secretAccessKey: env.KNOZO_BACKUP_R2_SECRET_ACCESS_KEY
                },
                maxAttempts: 2
            });

            try
            {
                const Key = 'knozo-encrypted/' + name,
                    sha256 = createHash('sha256').update(bytes).digest('hex');

                await storage.send(
                    new PutObjectCommand(
                    {
                        Bucket: bucket,
                        Key,
                        Body: bytes,
                        ContentType: 'application/octet-stream',
                        Metadata: { sha256 }
                    }),
                    {
                        abortSignal: AbortSignal.timeout(60000)
                    });

                const result = await storage.send(new GetObjectCommand({ Bucket: bucket, Key }), { abortSignal: AbortSignal.timeout(60000) });
                const hash = createHash('sha256');
                let length = 0;

                try
                {
                    for await (const chunk of result.Body)
                    {
                        length += chunk.length;

                        if (length > bytes.length)
                        {
                            throw new Error('Remote backup size mismatch');
                        }

                        hash.update(chunk);
                    }
                }
                finally
                {
                    result.Body?.destroy?.();
                }

                if (length !== bytes.length || hash.digest('hex') !== sha256)
                {
                    throw new Error('Remote backup verification failed');
                }

                return {
                    enabled: true,
                    remoteVerified: true,
                    key: Key,
                    sha256
                };
            }
            finally
            {
                if (!client)
                {
                    storage.destroy();
                }
            }
        }
    };
}
