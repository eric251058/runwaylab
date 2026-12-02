const {createHash,timingSafeEqual}=require('node:crypto');
const digest=s=>createHash('sha256').update(s).digest();
const same=(a,b)=>timingSafeEqual(digest(a),digest(b));
module.exports=async function handler(req,res){
 res.setHeader('Cache-Control','no-store');res.setHeader('X-Content-Type-Options','nosniff');
 const e=process.env,send=(status,error)=>res.status(status).json({error});
 const enabled=e.FASHIONSTYLE_CHECKOUT_TEST_ENABLED==='true'&&/^sk_test_[A-Za-z0-9]+$/.test(e.STRIPE_SECRET_KEY||'')&&/^price_[A-Za-z0-9]+$/.test(e.STRIPE_CREATOR_TEST_PRICE_ID||'')&&e.FASHIONSTYLE_BETA_TOKEN?.length>=32&&/^https:\/\/[a-z0-9-]+(?:\.[a-z0-9-]+)+$/i.test(e.FASHIONSTYLE_TEST_ORIGIN||'');
 if(req.method==='GET')return res.status(200).json({enabled:Boolean(enabled),mode:'test',priceUsd:19});
 if(req.method!=='POST'){res.setHeader('Allow','GET, POST');return send(405,'Method not allowed.');}
 if(!enabled)return send(503,'Test checkout is not configured.');
 const auth=req.headers.authorization;
 if(typeof auth!=='string'||auth.length>512||!same(auth,'Bearer '+e.FASHIONSTYLE_BETA_TOKEN))return send(401,'Private beta code required.');
 if(!String(req.headers['content-type']||'').startsWith('application/json'))return send(415,'Use JSON.');
 let b=req.body;try{if(typeof b==='string'){if(b.length>2000)return send(413,'Request too large.');b=JSON.parse(b);}}catch{return send(400,'Invalid JSON.');}
 if(!/^[a-f0-9-]{36}$/i.test(b?.requestId||''))return send(400,'Invalid request ID.');
 const headers={Authorization:'Bearer '+e.STRIPE_SECRET_KEY};
 try{
 const price=await fetch('https://api.stripe.com/v1/prices/'+e.STRIPE_CREATOR_TEST_PRICE_ID,{headers,signal:AbortSignal.timeout(8000)});
 if(!price.ok)return send(503,'Test price unavailable.');
 const p=await price.json();
 if(p.livemode!==false||p.active!==true||p.currency!=='usd'||p.unit_amount!==1900||p.recurring?.interval!=='month'||p.recurring?.interval_count!==1||p.recurring?.usage_type!=='licensed')return send(503,'Test price does not match the proposed $19 monthly plan.');
 const body=new URLSearchParams({mode:'subscription','line_items[0][price]':e.STRIPE_CREATOR_TEST_PRICE_ID,'line_items[0][quantity]':'1',success_url:e.FASHIONSTYLE_TEST_ORIGIN+'/?checkout=test-complete',cancel_url:e.FASHIONSTYLE_TEST_ORIGIN+'/?checkout=test-cancelled'});
 const r=await fetch('https://api.stripe.com/v1/checkout/sessions',{method:'POST',headers:{...headers,'Content-Type':'application/x-www-form-urlencoded','Idempotency-Key':'fashionstyle-test-'+b.requestId},body:body.toString(),signal:AbortSignal.timeout(10000)});
 if(!r.ok)return send(502,'Could not create test checkout.');
 const data=await r.json();if(data.livemode!==false||typeof data.url!=='string'||!data.url.startsWith('https://checkout.stripe.com/'))return send(502,'Unexpected checkout result.');
 return res.status(200).json({url:data.url,mode:'test',notice:'No real money or membership activation.'});
 }catch{return send(502,'Test payment service unavailable.');}
};