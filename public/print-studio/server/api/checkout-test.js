const {createHash,timingSafeEqual}=require('node:crypto');
const digest=s=>createHash('sha256').update(s).digest();
module.exports=async function handler(req,res){
 res.setHeader('Cache-Control','no-store');res.setHeader('X-Content-Type-Options','nosniff');
 const e=process.env,send=(status,error)=>res.status(status).json({error});
 const ready=e.FASHIONSTYLE_CHECKOUT_TEST_ENABLED==='true'&&/^test_[a-z0-9_-]+$/i.test(e.PADDLE_CLIENT_TOKEN||'')&&/^pri_[a-z0-9]+$/i.test(e.PADDLE_CREATOR_TEST_PRICE_ID||'')&&Boolean(e.PADDLE_SANDBOX_API_KEY)&&e.FASHIONSTYLE_BETA_TOKEN?.length>=32;
 if(req.method==='GET')return res.status(200).json({enabled:Boolean(ready),mode:'sandbox',provider:'paddle'});
 if(req.method!=='POST'){res.setHeader('Allow','GET, POST');return send(405,'Method not allowed.');}
 if(!ready)return send(503,'Paddle sandbox not configured.');
 const auth=req.headers.authorization;
 if(typeof auth!=='string'||auth.length>512||!timingSafeEqual(digest(auth),digest('Bearer '+e.FASHIONSTYLE_BETA_TOKEN)))return send(401,'Private beta code required.');
 try{
 const r=await fetch('https://sandbox-api.paddle.com/prices/'+e.PADDLE_CREATOR_TEST_PRICE_ID,{headers:{Authorization:'Bearer '+e.PADDLE_SANDBOX_API_KEY},signal:AbortSignal.timeout(8000)});
 if(!r.ok)return send(503,'Sandbox price unavailable.');
 const p=(await r.json()).data;
 if(p?.id!==e.PADDLE_CREATOR_TEST_PRICE_ID||p.status!=='active'||p.unit_price?.currency_code!=='USD'||p.unit_price?.amount!=='1900'||p.billing_cycle?.interval!=='month'||p.billing_cycle?.frequency!==1)return send(503,'Sandbox price must be an active USD 19 monthly plan.');
 return res.status(200).json({mode:'sandbox',provider:'paddle',token:e.PADDLE_CLIENT_TOKEN,priceId:p.id});
 }catch{return send(502,'Sandbox payment service unavailable.');}
};