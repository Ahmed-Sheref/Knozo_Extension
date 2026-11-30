(() => {
    document.addEventListener('DOMContentLoaded', () => {
        const ai=document.getElementById('extension-ai-language'),status=document.getElementById('extension-ai-language-status'),card=document.getElementById('ai-preferences-card');
        const language=document.createElement('select');language.id='extension-reading-language';language.className='input';
        for(const [value,text]of[['en','English'],['ar','العربية']]){const option=document.createElement('option');option.value=value;option.textContent=text;language.append(option);}
        const label=document.createElement('label');label.htmlFor=language.id;label.textContent='Reading & email language';
        const timezone=document.createElement('input');timezone.id='extension-reading-timezone';timezone.className='input';timezone.placeholder='Africa/Cairo';
        const zoneLabel=document.createElement('label');zoneLabel.htmlFor=timezone.id;zoneLabel.textContent='Timezone';
        const save=document.createElement('button');save.type='button';save.className='btn btn-secondary btn-sm';save.textContent='Save reading preferences';
        card.append(label,language,zoneLabel,timezone,save);
        let epoch=0,aiBusy=false,readingBusy=false;
        const disableReading=value=>{language.disabled=value;timezone.disabled=value;save.disabled=value;};
        async function refresh(){
            if(aiBusy||readingBusy)return;
            const current=++epoch;ai.disabled=true;disableReading(true);
            try{
                const [result,reading]=await Promise.all([apiFetch('/User/ai-preferences',{method:'GET'}),apiFetch('/User/reading-preferences',{method:'GET'})]);if(current!==epoch)return;
                ai.value=result.data.aiOutputLanguage||'';language.value=reading.data.language;timezone.value=reading.data.timezone;status.textContent='';ai.disabled=false;disableReading(false);
            }catch{if(current===epoch)status.textContent='Open Settings again to load preferences.';}
        }
        ai.addEventListener('change',async()=>{
            const current=epoch;aiBusy=true;ai.disabled=true;
            try{await apiFetch('/User/ai-preferences',{method:'POST',body:JSON.stringify({aiOutputLanguage:ai.value})});if(current===epoch)status.textContent='AI language saved.';}
            catch{if(current===epoch)status.textContent='Could not save. Open Settings again to reload.';}
            finally{if(current===epoch){aiBusy=false;ai.disabled=false;}}
        });
        save.addEventListener('click',async()=>{
            const current=epoch;readingBusy=true;disableReading(true);
            try{await apiFetch('/User/reading-preferences',{method:'POST',body:JSON.stringify({language:language.value,timezone:timezone.value.trim()})});if(current===epoch)status.textContent='Reading preferences saved.';}
            catch{if(current===epoch)status.textContent='Check the timezone and try again.';}
            finally{if(current===epoch){readingBusy=false;disableReading(false);}}
        });
        document.getElementById('tabSettings').addEventListener('click',()=>void refresh());
        chrome.storage.onChanged.addListener(changes=>{if(changes.sk_userId||changes.sk_token||changes.sk_signed_in){++epoch;aiBusy=readingBusy=false;ai.value='';ai.disabled=true;language.value='en';timezone.value='';disableReading(true);status.textContent='';}});
        disableReading(true);void refresh();
    });
})();
