import test from 'node:test';
import assert from 'node:assert/strict';
import {Readable} from 'node:stream';
import {createBackupStorage} from '../services/backupStorageService.js';
const env={KNOZO_BACKUP_REMOTE_ENABLED:'true',KNOZO_BACKUP_R2_ACCOUNT_ID:'a'.repeat(32),KNOZO_BACKUP_R2_BUCKET:'private-backups',KNOZO_BACKUP_R2_ACCESS_KEY_ID:'fixture',KNOZO_BACKUP_R2_SECRET_ACCESS_KEY:'fixture'};
const bytes=Buffer.from('KNOZO1 encrypted fixture'),name='database-2026-11-29.knozo';
test('remote backup is disabled without explicit enablement',async()=>{
 assert.deepEqual(await createBackupStorage({env:{},client:{send:()=>assert.fail('No network')}}).upload(bytes,name),{remoteVerified:false,enabled:false});
});
test('only encrypted backups can be uploaded to a separately configured destination',async()=>{
 const storage=createBackupStorage({env,client:{send:()=>assert.fail('No invalid upload')}});
 await assert.rejects(storage.upload(Buffer.from('plaintext'),name));await assert.rejects(storage.upload(bytes,'../secret'));
 await assert.rejects(createBackupStorage({env:{...env,KNOZO_BACKUP_R2_BUCKET:''}}).upload(bytes,name));
});
for(const corrupt of [false,true])test(`remote backup readback verifies every byte: corrupt=${corrupt}`,async()=>{
 const calls=[];const storage=createBackupStorage({env,client:{send:async command=>{calls.push(command);if(calls.length===2)return{Body:Readable.from([corrupt?Buffer.from('broken'):bytes])};return{};}}});
 if(corrupt)await assert.rejects(storage.upload(bytes,name));else assert.equal((await storage.upload(bytes,name)).remoteVerified,true);
 assert.equal(calls[0].input.Bucket,'private-backups');assert.equal(calls[0].input.Body,bytes);assert.equal(calls.length,2);
});
