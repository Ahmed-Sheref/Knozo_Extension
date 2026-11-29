import test from 'node:test';
import assert from 'node:assert/strict';
import { webFixture, startWebFixture } from './helpers/webFixture.js';
import { webCsrfToken } from '../auth/webSecurity.js';
import { createReadingPreferences } from '../services/readingPreferencesService.js';
import { createWeeklyPreferencesService } from '../services/weeklyPreferencesService.js';

test('reading routes require session, same-origin CSRF and valid signed digest; owner is always server-derived', async t => {
    const calls=[];
    const f=webFixture({secure:false,weeklyServices:{readingService:{transition:async(...args)=>{calls.push(args);return {isRead:true};}}}});
    const http=await startWebFixture(f);t.after(http.close);
    const path='/web/api/reading/'+'a'.repeat(24)+'/finished';
    assert.equal((await http.get(path,{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'})).status,401);
    const token=await f.sessionService.create('owner-a');
    const headers={cookie:`${f.settings.sessionCookie}=${token}`,'Content-Type':'application/json'};
    assert.equal((await http.get(path,{method:'POST',headers,body:'{}'})).status,403);
    const safe={...headers,Origin:http.origin,'X-CSRF-Token':webCsrfToken(token)};
    assert.equal((await http.get(path,{method:'POST',headers:{...safe,Origin:'https://attacker.example'},body:'{}'})).status,403);
    assert.equal((await http.get(path,{method:'POST',headers:safe,body:JSON.stringify({userId:'other-owner'})})).status,400);
    assert.equal((await http.get(path.replace('/finished','/digest_click'),{method:'POST',headers:safe,body:JSON.stringify({campaignId:'b'.repeat(24),signature:'forged'})})).status,400);
    assert.equal(calls.length,0);
    assert.equal((await http.get(path,{method:'POST',headers:safe,body:'{}'})).status,200);
    assert.equal(calls.length,1);assert.equal(calls[0][0],'owner-a');assert.equal(calls[0][2],'finished');
});

test('reading preferences validate timezone and language; disabling email records an opt-out without enabling delivery', async () => {
    let user={language:'en',timezone:'UTC',weeklyEmailEnabled:true,verifiedEmail:'owner@example.test'};const events=[];
    const Users={findOne:query=>{assert.deepEqual(query,{userId:'owner'});return {select(){return this;},lean:async()=>user};},updateOne:async(query,update)=>{assert.deepEqual(query,{userId:'owner'});user={...user,...update.$set};}};
    const preferences=createReadingPreferences({Users});
    await assert.rejects(preferences.update('owner',{language:'zz',timezone:'UTC'}),{statusCode:400});
    await assert.rejects(preferences.update('owner',{language:'ar',timezone:'Fake/Timezone'}),{statusCode:400});
    await preferences.update('owner',{language:'ar',timezone:'Africa/Cairo'});assert.equal(user.weeklyEmailEnabled,true);
    const weekly=createWeeklyPreferencesService({Users,subscriptions:{hasPro:async()=>false},analytics:{record:async e=>events.push(e)}});
    await weekly.update('owner',{weeklyEmailEnabled:false,timezone:'Africa/Cairo'});
    assert.equal(user.weeklyEmailEnabled,false);assert.equal(events.length,1);assert.equal(events[0].type,'opt_out');
    await weekly.update('owner',{weeklyEmailEnabled:false,timezone:'Africa/Cairo'});assert.equal(events.length,1);
    await assert.rejects(weekly.update('owner',{weeklyEmailEnabled:true,timezone:'Africa/Cairo'}),{statusCode:402});
});
