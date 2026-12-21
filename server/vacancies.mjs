// Public ATS feeds. No coach records, credentials or search terms leave the server.
const clean = value => String(value ?? '').replace(/&lt;/g,'<').replace(/&gt;/g,'>')
  .replace(/<[^>]{0,500}>/g,' ').replace(/&nbsp;/g,' ').replace(/&amp;/g,'&').replace(/\s+/g,' ').trim();
const key = s => clean(s).toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();

async function board(source, request) {
  const match = /^(recruitee|greenhouse|lever):([a-z0-9][a-z0-9-]{0,62})$/.exec(source);
  if (!match) throw Error('Ongeldige bron');
  const [,kind,id] = match;
  const url = {
    recruitee:'https://'+id+'.recruitee.com/api/offers/',
    greenhouse:'https://boards-api.greenhouse.io/v1/boards/'+id+'/jobs?content=true',
    lever:'https://api.lever.co/v0/postings/'+id+'?mode=json'
  }[kind];
  const res = await request(url,{redirect:'error',signal:AbortSignal.timeout(9000)});
  if (!res.ok) throw Error('HTTP '+res.status);
  let size=0;
  const chunks=[];
  for await (const chunk of res.body) {
    size+=chunk.length;
    if(size>16000000) throw Error('Bron groter dan 16 MB');
    chunks.push(chunk);
  }
  const json=JSON.parse(Buffer.concat(chunks).toString());
  const rows=kind==='lever'?json:kind==='greenhouse'?json.jobs:json.offers;
  if(!Array.isArray(rows)) throw Error('Onbekend formaat');
  return rows.map(j=>({
    source, company:clean(j.company_name || id), title:clean(j.title || j.text),
    location:clean(j.location?.name || j.location || j.city || j.categories?.location),
    url:j.careers_url || j.absolute_url || j.hostedUrl,
    body:clean([j.descriptionPlain || j.description || j.content,j.requirements,
      ...(j.lists||[]).map(l=>l.content),j.additionalPlain,j.workplaceType].join(' '))
  })).filter(j=>j.title && /^https:\/\/[^\s]+$/i.test(j.url));
}

export async function searchVacancies({sources,terms=[],places=[],offset=0,limit=15},applications,request=fetch) {
  const seen=new Set(), jobs=[], reports=[];
  const counts={received:0,duplicate:0,registered:0,experience:0};
  const boards=[...new Set(sources)].sort();
  for(let i=0;i<boards.length;i+=4) {
    const batch=boards.slice(i,i+4);
    const results=await Promise.allSettled(batch.map(s=>board(s,request)));
    for(const [index,result] of results.entries()) {
      const source=batch[index];
      if(result.status==='rejected'){
        reports.push({source,error:result.reason.message.slice(0,120)});
        continue;
      }
      reports.push({source,count:result.value.length});
      for(const job of result.value){
        counts.received++;
        const {title,location,company,body,url}=job;
        const text=title+' '+body;
        if(terms.length && !terms.some(t=>key(text).includes(key(t)))) continue;
        if(places.length && !places.some(p=>key(location+' '+text).includes(key(p)))) continue;
        const identity=[company,title,location].map(key).join('|');
        const link=url.split(/[?#]/)[0];
        if(seen.has(identity)||seen.has(link)){counts.duplicate++;continue;}
        seen.add(identity);seen.add(link);
        if(applications.some(a=>key(a.company)===key(company)&&key(a.role)===key(title))){
          counts.registered++;continue;
        }
        if(/\b(?:minimaal|minstens|ten minste|minimum of|at least)\s+(?:[3-9]|\d{2}|drie|vier|vijf)\s+(?:jaar|years?)\s+(?:of\s+)?(?:relevante?\s+)?(?:werkervaring|ervaring|experience)\b/i.test(body)){
          counts.experience++;continue;
        }
        const excerpt=re=>body.match(re)?.[0] || null;
        const experience=excerpt(/.{0,65}\b(?:werkervaring|ervaring|experience)\b.{0,105}/i);
        const hybrid=excerpt(/.{0,45}(?:hybri[de]|thuiswerk|work from home|remote).{0,85}/i);
        const hours=excerpt(/.{0,32}\b(?:32|36|40)\s*(?:[-–]\s*\d+)?\s*(?:uur|hours).{0,42}/i);
        const score=Number(/junior|starter|trainee|graduate/i.test(title))*4+
          Number(Boolean(hybrid))+Number(/32|36/.test(hours||''))*2;
        jobs.push({source,company,title,location,url,experience,hybrid,hours,score});
      }
    }
  }
  jobs.sort((a,b)=>b.score-a.score || a.url.localeCompare(b.url));
  return {reports,counts,total:jobs.length,nextOffset:offset+limit<jobs.length?offset+limit:null,
    jobs:jobs.slice(offset,offset+limit)};
}
