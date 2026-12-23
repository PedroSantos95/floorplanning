// Sends each named image once. node run.mjs <testDir> <emptyDir> <name>...   (FAKE=<script> replaces the tool for a dry run)
import fs from 'fs';import path from 'path';import {spawn} from 'child_process';
const [dir,cwd,...names]=process.argv.slice(2);const log=path.join(dir,'calls.jsonl');const LIMIT=10;
const past=()=>fs.existsSync(log)?fs.readFileSync(log,'utf8').trim().split('\n').filter(Boolean).map(l=>JSON.parse(l)).filter(e=>e.event=='start'):[];
const args=['-p','--model','opus','--effort','low','--input-format','stream-json','--output-format','stream-json','--verbose','--json-schema',JSON.stringify(JSON.parse(fs.readFileSync(path.join(dir,'schema.json'),'utf8'))),'--tools','','--strict-mcp-config','--setting-sources','','--disable-slash-commands','--no-session-persistence','--system-prompt','You read floor plans and return their geometry as data.'];
// Only the signed-in login may be used: drop every API key and every setting inherited from a parent session.
const env=Object.fromEntries(Object.entries(process.env).filter(([k])=>!/^(ANTHROPIC|CLAUDE)/i.test(k)));
const add=e=>fs.appendFileSync(log,JSON.stringify({at:new Date().toISOString(),...e})+'\n');
await Promise.all(names.map(name=>new Promise(done=>{
 const file=fs.readdirSync(path.join(dir,'images')).find(f=>path.parse(f).name==name);const b=fs.readFileSync(path.join(dir,'images',file));const png=file.endsWith('png');
 let width,height;if(png){width=b.readUInt32BE(16);height=b.readUInt32BE(20)}else for(let i=2;i<b.length;){const m=b[i+1];if(m>=0xc0&&m<=0xc3){height=b.readUInt16BE(i+5);width=b.readUInt16BE(i+7);break}i+=2+b.readUInt16BE(i+2)}
 if(!(Math.max(width,height)<=1568))throw Error('too large '+name);
 if(past().length>=LIMIT||past().some(p=>p.image==name))throw Error('limit reached or already sent: '+name);
 add({event:'start',image:name});const t=Date.now();
 const c=process.env.FAKE?spawn(process.execPath,[process.env.FAKE,name],{cwd}):spawn('claude.exe',args,{cwd,env});
 const text=fs.readFileSync(path.join(dir,'prompt.txt'),'utf8').trim().replace('{width}',width).replace('{height}',height);
 let out='',err='';c.stdout.on('data',d=>out+=d);c.stderr.on('data',d=>err+=d);const kill=setTimeout(()=>c.kill(),300000);
 c.on('close',code=>{clearTimeout(kill);const ev=out.split('\n').filter(Boolean).map(l=>{try{return JSON.parse(l)}catch{return{}}});const i=ev.find(e=>e.subtype=='init')||{},r=ev.find(e=>e.type=='result')||{};
  const a=r.structured_output;if(a)fs.writeFileSync(path.join(dir,'answers',name+'.json'),JSON.stringify(a));else fs.writeFileSync(path.join(cwd,'..',name+'.failed.txt'),out+err);
  add({event:'end',image:name,ok:!!a,exit:code,wallClockSeconds:+((Date.now()-t)/1000).toFixed(1),apiSeconds:r.duration_api_ms/1000,turns:r.num_turns,model:i.model,apiKeySource:i.apiKeySource,tools:i.tools,mcpServers:i.mcp_servers?.length,usage:r.usage&&{input:r.usage.input_tokens,cacheWrite:r.usage.cache_creation_input_tokens,cacheRead:r.usage.cache_read_input_tokens,output:r.usage.output_tokens},listPriceUsd:r.total_cost_usd,walls:a?.walls.length,openings:a?.openings.length});done()});
 c.stdin.on('error',()=>{});c.stdin.end(JSON.stringify({type:'user',message:{role:'user',content:[{type:'image',source:{type:'base64',media_type:png?'image/png':'image/jpeg',data:b.toString('base64')}},{type:'text',text}]}})+'\n');
})));
console.log(fs.readFileSync(log,'utf8'));
