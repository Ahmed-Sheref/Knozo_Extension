// Local browser fixture only. No email transport or operator environment is used.
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { webFixture,startWebFixture } from "../tests/helpers/webFixture.js";
import { planFixture } from "../tests/helpers/planFixture.js";
import { weeklyEmailTemplate } from "../mail/emailTemplate.js";
let state={eligible:true,pro:true,verifiedEmail:true,weeklyEmailEnabled:false,timezone:"UTC"};
const calls=[];
const items=Array.from({length:3},(_,i)=>({contentId:String(i+1).padStart(24,"0"),title:["How to do great work","Why sleep rewires memory","The reading habit that stuck"][i],summary:"Make room for ideas worth keeping.",domain:"example.test",readMinutes:i+2,reason:"Short read",reasonType:"short"}));
const f=webFixture({secure:false,billingService:{getPlan:async()=>planFixture({proActive:true}),getStatus:async()=>({proActive:true})},weeklyServices:{
    picksService:{getPicks:async()=>items,opened:async()=>{}},preferencesService:{get:async()=>state,update:async(userId,body)=>{assert.equal(userId,"owner-a");calls.push(body);state={...state,...body};return state;}},
    emailService:{preview:async()=>({html:weeklyEmailTemplate(items,{origin:'https://example.test'}),count:3}),deliveryStatus:async()=>({status:'accepted',kind:'test'}),sendToUser:async(userId,options)=>{assert.equal(userId,"owner-a");assert.equal(options.test,true);calls.push("test-email");return {sent:true,message:"Your weekly read is on its way."};}}
}});
const http=await startWebFixture(f);let browser;
const output=new URL("../.tmp/weekly-ui/",import.meta.url);await mkdir(output,{recursive:true});
try{
    browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH||"C:/Program Files/Google/Chrome/Application/chrome.exe"});
    const context=await browser.newContext({viewport:{width:1440,height:1000}});
    await context.route("**/*",route=>new URL(route.request().url()).origin===http.origin?route.continue():route.abort());
    const token=await f.sessionService.create("owner-a",{email:"verified@example.test"});
    await context.addCookies([{name:f.settings.sessionCookie,value:token,url:http.origin,httpOnly:true,sameSite:"Lax"}]);
    const page=await context.newPage();page.setDefaultTimeout(6000);const errors=[];page.on("pageerror",e=>errors.push(e.message));
    await page.goto(http.origin+"/web/#settings");
    const checkbox=page.locator('#weekly-email-enabled');
    await checkbox.waitFor();await page.waitForFunction(()=>!document.getElementById("weekly-email-enabled").disabled);
    await checkbox.check();await page.getByText("Weekly reading email is on.",{exact:true}).waitFor();
    assert.equal(calls[0].weeklyEmailEnabled,true);assert.ok(typeof calls[0].timezone==="string");
    await page.getByRole('button',{name:'Preview weekly email',exact:true}).click();
    await page.frameLocator('iframe[title="Weekly reading email preview"]').getByRole('link',{name:'Open in Knozo',exact:true}).first().waitFor();
    assert.equal(await page.frameLocator('iframe[title="Weekly reading email preview"]').getByRole('link',{name:'Open in Knozo',exact:true}).count(),3);
    await page.getByRole('button',{name:'Close preview',exact:true}).click();
    assert.equal(calls.filter(c=>c==='test-email').length,0);
    await page.locator('#notification-settings summary').click();
    await page.getByRole('button',{name:'Check delivery status',exact:true}).click();
    await page.getByText('Accepted by the email provider. Inbox delivery is not yet confirmed.',{exact:true}).waitFor();
    await page.getByRole('button',{name:'Send test to approved inbox',exact:true}).click();await page.getByText("Your weekly read is on its way.",{exact:true}).waitFor();
    assert.equal(calls.filter(c=>c==="test-email").length,1);
    await page.screenshot({path:fileURLToPath(new URL("settings-pro.png",output)),fullPage:true});
    await page.locator('#nav-picks').click();await page.waitForFunction(()=>document.querySelectorAll('#weekly-picks-list .revisit-card').length===3);
    await page.screenshot({path:fileURLToPath(new URL("picks-pro.png",output)),fullPage:true});
    const rejected=await context.request.post(http.origin+"/web/api/weekly-email/test",{data:{}});assert.equal(rejected.status(),403);
    state={...state,eligible:false,pro:false,weeklyEmailEnabled:false};await page.reload();
    await page.waitForFunction(()=>document.querySelectorAll('#weekly-picks-list .revisit-card').length===3);
    await page.setViewportSize({width:360,height:800});await page.locator('#nav-menu').click();await page.locator('#nav-settings').click();
    await page.locator('#notification-settings summary').click();
    assert.equal(await checkbox.isDisabled(),true);assert.equal(await page.getByRole('button',{name:'Send test to approved inbox',exact:true}).isDisabled(),true);
    assert.equal(await page.locator('#notification-settings').getByRole('button',{name:'Preview weekly email',exact:true}).isEnabled(),true);
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
    await page.screenshot({path:fileURLToPath(new URL("settings-free-mobile.png",output)),fullPage:true});
    const preview=await context.newPage();await preview.setViewportSize({width:700,height:1000});
    await preview.setContent(weeklyEmailTemplate(items,{origin:http.origin,unsubscribeUrl:http.origin+"/web/unsubscribe?token=preview-only"}));
    await preview.screenshot({path:fileURLToPath(new URL("weekly-email-preview.png",output)),fullPage:true});
    assert.deepEqual(errors,[]);console.log("PASS weekly preferences, Pro test action, Free preview, CSRF, mobile and email layout; zero real emails");
}finally{await browser?.close();await http.close();}
