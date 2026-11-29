(() => {
    const ai=document.getElementById('ai-output-language'), language=document.getElementById('reading-language'), timezone=document.getElementById('reading-timezone'), save=document.getElementById('reading-preferences-save'), feedback=document.getElementById('ai-language-status'), logout=document.getElementById('logout');
    let epoch=0, aiBusy=false, readingBusy=false;
    const disableReading=value=>{language.disabled=value;timezone.disabled=value;save.disabled=value;};
    async function request(body,path='ai-preferences') {
        let headers={};
        if(body){const session=await fetch('/web/api/session',{credentials:'same-origin',cache:'no-store'});if(!session.ok)throw new Error();headers={'Content-Type':'application/json','X-CSRF-Token':(await session.json()).data.csrfToken};}
        const response=await fetch('/web/api/'+path,{credentials:'same-origin',cache:'no-store',...(body?{method:'POST',headers,body:JSON.stringify(body)}:{})});
        if(!response.ok)throw new Error();return(await response.json()).data;
    }
    async function refresh(){
        if(logout.hidden||aiBusy||readingBusy)return;
        const current=++epoch;ai.disabled=true;disableReading(true);
        try{
            const [data,prefs]=await Promise.all([request(),request(undefined,'reading-preferences')]);if(current!==epoch)return;
            ai.value=data.aiOutputLanguage||'';language.value=prefs.language;timezone.value=prefs.timezone;feedback.textContent='';ai.disabled=false;disableReading(false);
            window.dispatchEvent(new CustomEvent('knozo:reading-language',{detail:prefs.language}));
        }catch{if(current===epoch)feedback.textContent='Preferences unavailable. Open Settings again to retry.';}
    }
    ai.addEventListener('change',async()=>{
        const current=epoch;aiBusy=true;ai.disabled=true;
        try{await request({aiOutputLanguage:ai.value});if(current===epoch)feedback.textContent='AI language saved.';}
        catch{if(current===epoch)feedback.textContent='Could not save. Open Settings again to reload.';}
        finally{if(current===epoch){aiBusy=false;ai.disabled=false;}}
    });
    save.addEventListener('click',async()=>{
        const current=epoch;readingBusy=true;disableReading(true);
        try{const data=await request({language:language.value,timezone:timezone.value.trim()},'reading-preferences');if(current!==epoch)return;feedback.textContent='Reading preferences saved.';window.dispatchEvent(new CustomEvent('knozo:reading-language',{detail:data.language}));}
        catch{if(current===epoch)feedback.textContent='Choose a valid timezone, such as Africa/Cairo, and try again.';}
        finally{if(current===epoch){readingBusy=false;disableReading(false);}}
    });
    const reset=()=>{++epoch;aiBusy=readingBusy=false;ai.value='';ai.disabled=true;language.value='en';timezone.value='';disableReading(true);feedback.textContent='';document.getElementById('connections-panel').hidden=true;document.getElementById('connections-status').textContent='';};
    new MutationObserver(()=>logout.hidden?reset():void refresh()).observe(logout,{attributes:true,attributeFilter:['hidden']});
    window.addEventListener('knozo:view',event=>{if(event.detail.view==='settings')void refresh();});
    window.addEventListener('pagehide',reset);disableReading(true);if(!logout.hidden)void refresh();
})();
