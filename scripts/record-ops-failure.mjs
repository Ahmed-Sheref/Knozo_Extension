import {mkdir,writeFile} from 'node:fs/promises';
const unit=process.argv[2];if(!/^[A-Za-z0-9@_.-]{1,180}$/.test(unit||''))throw new Error('Invalid service name');
const directory='/srv/knozo/backups/alerts';await mkdir(directory,{recursive:true,mode:0o700});
const event={event:'operational_failure',unit,occurredAt:new Date().toISOString()};
await writeFile(directory+'/last-failure.json',JSON.stringify(event)+'\n',{mode:0o600});console.error(JSON.stringify(event));
