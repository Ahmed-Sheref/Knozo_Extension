import 'dotenv/config';
const url=new URL('/health/ready',process.env.WEB_ORIGIN);
if(url.protocol!=='https:')throw new Error('Production HTTPS origin is required');
try {
 const response=await fetch(url,{signal:AbortSignal.timeout(15000),redirect:'error'});
 const result=await response.json();
 if(!response.ok||result.status!=='ready'||result.database!=='connected'||result.worker!=='running')throw new Error();
 console.log(JSON.stringify({event:'health_check',healthy:true}));
}catch{console.error(JSON.stringify({event:'health_check',healthy:false}));process.exitCode=1;}
