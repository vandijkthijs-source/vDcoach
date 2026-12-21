import test from 'node:test';
import assert from 'node:assert/strict';
import {searchVacancies} from './vacancies.mjs';
const sources=['recruitee:een','lever:twee','greenhouse:drie'];
const row={title:'Junior PMO',city:'Delft',careers_url:'https://example.org/a',requirements:'32 uur hybride'};
const request=async url=>{
  if(url.includes('lever.co')) return Response.json([{text:'PMO',hostedUrl:'https://example.org/b',categories:{location:'Delft'}}]);
  if(url.includes('greenhouse.io')) return Response.json({jobs:[{title:'PMO',absolute_url:'https://example.org/c',location:{name:'Delft'},content:'Minimaal drie jaar relevante werkervaring'}]});
  return Response.json({offers:[row,row]});
};
test('Three feeds, experience, duplicates, existing applications',async()=>{
 const r=await searchVacancies({sources,terms:['pmo'],places:['Delft']},[{company:'Twee',role:'PMO'}],request);
 assert.deepEqual(r.counts,{received:4,duplicate:1,registered:1,experience:1});
 assert.equal(r.total,1);
 assert.equal(r.jobs[0].hybrid,row.requirements);
});
test('Paging and unknown conditions',async()=>{
 const r=await searchVacancies({sources,limit:1},[],request);
 assert.equal(r.nextOffset,1);
 assert.equal((await searchVacancies({sources,offset:1},[],request)).jobs[0].hours,null);
});
test('Invalid and unavailable boards are reported separately',async()=>{
 let calls=0;
 const r=await searchVacancies({sources:['lever:../bad','lever:down','recruitee:een']},[],url=>{
  calls++;return url.includes('lever.co')?new Response(null,{status:503}):request(url);
 });
 assert.equal(calls,2);assert.equal(r.total,1);assert.equal(r.reports.filter(x=>x.error).length,2);
});