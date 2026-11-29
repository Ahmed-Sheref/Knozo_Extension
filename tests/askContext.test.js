import test from 'node:test';
import assert from 'node:assert/strict';
import {selectAskContext} from '../utils/askContext.js';
import {contentSearch} from '../validators/contentSearch.js';
import {askQuestion} from '../validators/askQuestion.js';
import {createWebAskService} from '../services/webAskService.js';

for(const letter of ['a','س'])for(const size of [200,201,500,501])test(`Ask length boundary ${letter} ${size}`,async()=>{
 let reserved=0;
 const service=createWebAskService({usage:{reserve:async()=>{reserved++;return{}},release:async()=>{}},searchService:{search:async(_,q)=>{contentSearch(q,{maxQueryLength:500});return{items:[],searchMode:'hybrid'}}}});
 if(size<=500)assert.deepEqual(await service.ask('owner',{question:letter.repeat(size)}),{answer:null,sources:[]});
 else{await assert.rejects(service.ask('owner',{question:letter.repeat(size)}),{statusCode:400});assert.equal(reserved,0);}
 if(size>200)assert.throws(()=>contentSearch({q:letter.repeat(size)}),{statusCode:400});
});
test('specific middle and ending details survive a short summary and bounded context',()=>{
 const record={summary:'General overview.',rawText:'Introduction. '.repeat(400)+' The cobalt launch code is 7321. '+'Background. '.repeat(400)+' The cobalt recovery code is 9842.'};
 const before=structuredClone(record),result=selectAskContext(record,'What are the cobalt launch and recovery codes?');
 assert.match(result,/7321/);assert.match(result,/9842/);assert.ok(Array.from(result).length<=2000);assert.deepEqual(record,before);
});
test('cross-language fallback includes distributed original content rather than only the summary',()=>{
 const rawText='Beginning. '.repeat(250)+'Middle information. '.repeat(250)+'The final payment gateway uses encryption.';
 const result=selectAskContext({summary:'A brief article.',rawText},'كيف تعمل بوابة الدفع؟');
 assert.match(result,/final payment gateway/);assert.ok(result.length<=2000);
});
test('Arabic detail selection and Unicode text stay within the context budget',()=>{
 const text='مقدمة عامة. '.repeat(300)+' رمز الاستعادة المرجاني هو ٩٨٤٢. '+'نص عام. '.repeat(300);
 const result=selectAskContext({rawText:text},'ما رمز الاستعادة المرجاني؟');assert.match(result,/٩٨٤٢/);assert.ok(Array.from(result).length<=2000);
 assert.equal(selectAskContext({},'Question'), '');
});
