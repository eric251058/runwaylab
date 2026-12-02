const {createHash,timingSafeEqual}=require('node:crypto');
const digest=s=>createHash('sha256').update(s).digest();
const same=(a,b)=>timingSafeEqual(digest(a),digest(b));
const quotaScript="local n=tonumber(redis.call('GET',KEYS[1]) or '0'); if n>=tonumber(ARGV[1]) then return 0 end; redis.call('INCR',KEYS[1]); redis.call('EXPIRE',KEYS[1],172800); return 1";
module.exports=async function handler(req,res){
 res.setHeader('Cache-Control','no-store');res.setHeader('X-Content-Type-Options','nosniff');
 const send=(status,error)=>res.status(status).json({error});
 const e=process.env;
 const ready=e.FASHIONSTYLE_AI_ENABLED==='true'&&e.OPENAI_API_KEY&&e.FASHIONSTYLE_BETA_TOKEN?.length>=32&&e.UPSTASH_REDIS_REST_URL&&e.UPSTASH_REDIS_REST_TOKEN;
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
 const result=await fetch('https://api.openai.com/v1/images/generations',{method:'POST',headers:{Authorization:'Bearer '+e.OPENAI_API_KEY,'Content-Type':'application/json'},body:JSON.stringify({model:'gpt-image-2.6-flare',prompt,size:'1024x1024',quality:'medium',n:1,output_format:'webp',output_compression:90}),signal:AbortSignal.timeout(110000)});
 if(!result.ok)return send(result.status===429?429:502,'Image generation was unavailable. The reserved attempt still counts toward the daily limit.');
 const data=await result.json();const b64=data.data?.[0]?.b64_json;
 if(typeof b64!=='string'||!b64.length||b64.length>4000000||!/^[A-Za-z0-9+/=]+$/.test(b64))return send(502,'Image result unavailable or too large.');
 return res.status(200).json({image:'data:image/webp;base64,'+b64,notice:'Inspect repeat edges and print resolution before production.'});
 }catch{return send(502,'AI or quota service unavailable. Please try again later.');}
};
