const {createHash,timingSafeEqual}=require('node:crypto');
const digest=s=>createHash('sha256').update(s).digest();
const same=(a,b)=>timingSafeEqual(digest(a),digest(b));
const quotaScript="local n=tonumber(redis.call('GET',KEYS[1]) or '0'); if n>=tonumber(ARGV[1]) then return 0 end; redis.call('INCR',KEYS[1]); redis.call('EXPIRE',KEYS[1],172800); return 1";
module.exports=async function handler(req,res){
 res.setHeader('Cache-Control','no-store');res.setHeader('X-Content-Type-Options','nosniff');
 const send=(status,error)=>res.status(status).json({error});
 const e=process.env;
 const ready=e.FASHIONSTYLE_AI_ENABLED==='true'&&e.DASHSCOPE_API_KEY&&/^[a-z0-9-]{1,80}$/i.test(e.DASHSCOPE_WORKSPACE_ID||'')&&['cn-beijing','ap-southeast-1'].includes(e.DASHSCOPE_REGION)&&e.FASHIONSTYLE_BETA_TOKEN?.length>=32&&e.UPSTASH_REDIS_REST_URL&&e.UPSTASH_REDIS_REST_TOKEN;
 if(req.method==='GET')return res.status(200).json({enabled:Boolean(ready),mode:'private-beta',dailyGlobalLimit:10});
 if(req.method!=='POST'){res.setHeader('Allow','GET, POST');return send(405,'Method not allowed.');}
 if(!ready)return send(503,'AI beta is not configured yet.');
 const auth=req.headers.authorization;
 if(typeof auth!=='string'||auth.length>512||!same(auth,'Bearer '+e.FASHIONSTYLE_BETA_TOKEN))return send(401,'A valid private beta code is required.');
 if(!String(req.headers['content-type']||'').startsWith('application/json'))return send(415,'Use JSON.');
 let body=req.body;try{if(typeof body==='string'){if(body.length>8000)return send(413,'Request too large.');body=JSON.parse(body);}}catch{return send(400,'Invalid JSON.');}
 const brief=body?.prompt;
 if(typeof brief!=='string'||brief.trim().length<12||brief.length>1000)return send(400,'Enter a design brief of 12–1000 characters.');
 try{
 const redis=e.UPSTASH_REDIS_REST_URL.replace(/\/$/,'');
 if(!/^https:\/\/[a-z0-9-]+\.upstash\.io$/i.test(redis))return send(503,'Quota service unavailable.');
 const day=new Date().toISOString().slice(0,10);
 const qr=await fetch(redis,{method:'POST',headers:{Authorization:'Bearer '+e.UPSTASH_REDIS_REST_TOKEN,'Content-Type':'application/json'},body:JSON.stringify(['EVAL',quotaScript,'1','fashionstyle:beta:global:'+day,'10']),signal:AbortSignal.timeout(8000)});
 if(!qr.ok)return send(503,'Quota service unavailable.');
 const q=await qr.json();
 if(q.result===0)return send(429,'Daily beta generation allowance reached. Try tomorrow (UTC).');
 if(q.result!==1)return send(503,'Quota service unavailable.');
 const prompt='Create one square original textile print tile, flat 2D artwork only. No clothing mockup, borders, text, watermarks, labels or logos. Aim for compatible opposite edges and coherent motif placement. This is an experimental repeat candidate, not a guaranteed seamless production file. Design brief: '+brief.trim();
 const base='https://'+e.DASHSCOPE_WORKSPACE_ID+'.'+e.DASHSCOPE_REGION+'.maas.aliyuncs.com/api/v1';
 const result=await fetch(base+'/services/aigc/multimodal-generation/generation',{method:'POST',headers:{Authorization:'Bearer '+e.DASHSCOPE_API_KEY,'Content-Type':'application/json'},body:JSON.stringify({model:'wan2.7-image-pro',input:{messages:[{role:'user',content:[{text:prompt}]}]},parameters:{size:'2K',n:1,watermark:false}}),signal:AbortSignal.timeout(95000)});
 if(!result.ok)return send(result.status===429?429:502,'Image generation unavailable. The reserved attempt still counts.');
 const data=await result.json();const raw=data.output?.choices?.[0]?.message?.content?.find(x=>x.type==='image'&&typeof x.image==='string')?.image;
 if(!raw)return send(502,'No image returned.');
 const url=new URL(raw);
 if(url.protocol!=='https:'||url.port||url.username||url.password||!/^dashscope-[a-z0-9-]+\.oss-[a-z0-9-]+\.aliyuncs\.com$/i.test(url.hostname))return send(502,'Image host not approved.');
 const image=await fetch(url.href,{redirect:'error',signal:AbortSignal.timeout(12000)});
 if(!image.ok||!image.body||!String(image.headers.get('content-type')).startsWith('image/png'))return send(502,'Image download unavailable.');
 const reader=image.body.getReader(),chunks=[];let bytes=0;
 try{while(true){const part=await reader.read();if(part.done)break;bytes+=part.value.byteLength;if(bytes>3000000){await reader.cancel();return send(502,'Image exceeds beta download limit.');}chunks.push(Buffer.from(part.value));}}finally{reader.releaseLock();}
 const png=Buffer.concat(chunks);if(png.length<8||png.subarray(0,8).toString('hex')!=='89504e470d0a1a0a')return send(502,'Invalid PNG result.');
 return res.status(200).json({image:'data:image/png;base64,'+png.toString('base64'),notice:'Inspect repeat edges and print resolution before production.'});
 }catch{return send(502,'AI or quota service unavailable. Please try again later.');}
};
