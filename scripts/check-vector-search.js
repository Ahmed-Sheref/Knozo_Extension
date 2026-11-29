// Read-only Atlas metadata check. Never prints the database URI, keys or articles.
import "dotenv/config";
import mongoose from "mongoose";
import Content from "../Models/Content.js";
const deadline=setTimeout(()=>{console.log("Atlas metadata check timed out; no data was changed.");process.exit(1);},20000);
try{
    await mongoose.connect(process.env.DATABASE,{dbName:process.env.DATABASE_NAME || undefined,autoIndex:false,autoCreate:false,serverSelectionTimeoutMS:10000});
    console.log("Database connection: OK");
    const indexes=await Content.collection.listSearchIndexes().toArray();
    console.log(JSON.stringify(indexes.map(i=>({name:i.name,type:i.type,status:i.status,queryable:i.queryable,fields:(i.latestDefinition?.fields||[]).map(f=>({type:f.type,path:f.path,model:f.model}))})),null,2));
}catch{console.log("Could not read Atlas search indexes. Check network access and search-index permissions.");process.exitCode=1;}
finally{clearTimeout(deadline);await mongoose.disconnect();}
