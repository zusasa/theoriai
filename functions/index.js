
import {onRequest} from 'firebase-functions/v2/https';
import {defineSecret} from 'firebase-functions/params';
import admin from 'firebase-admin';
import {createCipheriv,createDecipheriv,createHash,randomBytes,randomUUID} from 'node:crypto';
admin.initializeApp();
const db=admin.firestore();
const GOOGLE_CLIENT_ID=defineSecret('GOOGLE_CLIENT_ID');
const GOOGLE_CLIENT_SECRET=defineSecret('GOOGLE_CLIENT_SECRET');
const VAULT_KEY=defineSecret('SHESZO_VAULT_KEY'); // 32-byte base64; production: KMS envelope encryption
const REDIRECT_URI=defineSecret('GOOGLE_REDIRECT_URI');
const SCOPES={calendar:'https://www.googleapis.com/auth/calendar.readonly',gmail:'https://www.googleapis.com/auth/gmail.readonly'};
const TOOLS={'google.calendar.list_events':{service:'calendar',scope:SCOPES.calendar,risk:'read'},'google.gmail.search':{service:'gmail',scope:SCOPES.gmail,risk:'read'}};
function enc(plain){const key=Buffer.from(VAULT_KEY.value(),'base64');const iv=randomBytes(12);const c=createCipheriv('aes-256-gcm',key,iv);const ct=Buffer.concat([c.update(plain,'utf8'),c.final()]);return {iv:iv.toString('base64'),tag:c.getAuthTag().toString('base64'),ct:ct.toString('base64'),alg:'aes-256-gcm'};}
function dec(v){const key=Buffer.from(VAULT_KEY.value(),'base64');const d=createDecipheriv('aes-256-gcm',key,Buffer.from(v.iv,'base64'));d.setAuthTag(Buffer.from(v.tag,'base64'));return Buffer.concat([d.update(Buffer.from(v.ct,'base64')),d.final()]).toString('utf8');}
async function authUser(req){const h=req.headers.authorization||'';if(!h.startsWith('Bearer '))throw Object.assign(new Error('unauthenticated'),{status:401});return admin.auth().verifyIdToken(h.slice(7));}
async function audit(userId,event){await db.collection('auditEvents').add({userId,...event,at:admin.firestore.FieldValue.serverTimestamp()});}
export const googleOAuthStart=onRequest({secrets:[GOOGLE_CLIENT_ID,REDIRECT_URI],cors:true},async(req,res)=>{
 try{const user=await authUser(req);const service=req.query.service==='gmail'?'gmail':'calendar';const state=randomUUID();
 await db.collection('oauthStates').doc(state).set({userId:user.uid,service,expiresAt:Date.now()+10*60*1000});
 const u=new URL('https://accounts.google.com/o/oauth2/v2/auth');u.search=new URLSearchParams({client_id:GOOGLE_CLIENT_ID.value(),redirect_uri:REDIRECT_URI.value(),response_type:'code',scope:`openid email ${SCOPES[service]}`,access_type:'offline',prompt:'consent',state}).toString();
 res.json({url:u.toString()});}catch(e){res.status(e.status||500).json({error:e.message});}
});
export const googleOAuthCallback=onRequest({secrets:[GOOGLE_CLIENT_ID,GOOGLE_CLIENT_SECRET,REDIRECT_URI,VAULT_KEY]},async(req,res)=>{
 try{const {code,state}=req.query;const st=await db.collection('oauthStates').doc(String(state)).get();if(!st.exists||st.data().expiresAt<Date.now())throw new Error('invalid_state');
 const {userId,service}=st.data();await st.ref.delete();
 const tok=await fetch('https://oauth2.googleapis.com/token',{method:'POST',headers:{'content-type':'application/x-www-form-urlencoded'},body:new URLSearchParams({code:String(code),client_id:GOOGLE_CLIENT_ID.value(),client_secret:GOOGLE_CLIENT_SECRET.value(),redirect_uri:REDIRECT_URI.value(),grant_type:'authorization_code'})}).then(r=>r.json());
 if(!tok.refresh_token)throw new Error('no_refresh_token_reconsent_required');
 const id=createHash('sha256').update(userId+service).digest('hex').slice(0,32);
 await db.collection('connections').doc(id).set({userId,provider:'google',service,scopes:[SCOPES[service]],state:'active',vault:enc(tok.refresh_token),updatedAt:admin.firestore.FieldValue.serverTimestamp()});
 await audit(userId,{type:'connection.connected',connectionId:id,service});res.send('Sheszo Google connection active. You can close this tab.');
 }catch(e){res.status(400).send('Connection failed: '+e.message);}
});
async function accessToken(conn){const refresh=dec(conn.vault);const tok=await fetch('https://oauth2.googleapis.com/token',{method:'POST',headers:{'content-type':'application/x-www-form-urlencoded'},body:new URLSearchParams({refresh_token:refresh,client_id:GOOGLE_CLIENT_ID.value(),client_secret:GOOGLE_CLIENT_SECRET.value(),grant_type:'refresh_token'})}).then(r=>r.json());if(!tok.access_token)throw new Error('token_refresh_failed');return tok.access_token;}
export const gatewayExecute=onRequest({secrets:[GOOGLE_CLIENT_ID,GOOGLE_CLIENT_SECRET,VAULT_KEY],cors:true},async(req,res)=>{
 const executionId=randomUUID();
 try{const user=await authUser(req);const {toolId,connectionId,arguments:args={}}=req.body||{};const tool=TOOLS[toolId];if(!tool)throw Object.assign(new Error('tool_not_found'),{status:404});
 const snap=await db.collection('connections').doc(String(connectionId)).get();if(!snap.exists||snap.data().userId!==user.uid||snap.data().state!=='active')throw Object.assign(new Error('connection_not_active'),{status:403});
 const conn=snap.data();if(!conn.scopes.includes(tool.scope))throw Object.assign(new Error('insufficient_scope'),{status:403});
 const token=await accessToken(conn);let data,citations=[];
 if(toolId==='google.calendar.list_events'){const u=new URL('https://www.googleapis.com/calendar/v3/calendars/primary/events');u.search=new URLSearchParams({maxResults:String(Math.min(args.maxResults||10,50)),singleEvents:'true',orderBy:'startTime',timeMin:args.timeMin||new Date().toISOString()}).toString();data=await fetch(u,{headers:{authorization:`Bearer ${token}`}}).then(r=>r.json());citations=(data.items||[]).map(e=>({provider:'google',resourceId:e.id}));}
 else{const u=new URL('https://gmail.googleapis.com/gmail/v1/users/me/messages');u.search=new URLSearchParams({q:String(args.q||''),maxResults:String(Math.min(args.maxResults||10,25))}).toString();data=await fetch(u,{headers:{authorization:`Bearer ${token}`}}).then(r=>r.json());citations=(data.messages||[]).map(m=>({provider:'google',resourceId:m.id}));}
 await audit(user.uid,{type:'execution.succeeded',executionId,toolId,connectionId});
 res.json({executionId,status:'succeeded',data,citations});
 }catch(e){res.status(e.status||500).json({executionId,status:'failed',error:{code:e.message,retryable:false}});}
});
export const mcp=onRequest({secrets:[GOOGLE_CLIENT_ID,GOOGLE_CLIENT_SECRET,VAULT_KEY],cors:true},async(req,res)=>{
 // Streamable HTTP MCP surface (JSON-RPC). Auth: Sheszo Firebase ID token for MVP; per-client OAuth allowlists next.
 try{await authUser(req);const {id,method,params}=req.body||{};
 if(method==='tools/list')return res.json({jsonrpc:'2.0',id,result:{tools:Object.keys(TOOLS).map(name=>({name,description:name,inputSchema:{type:'object'}}))}});
 if(method==='tools/call')return res.json({jsonrpc:'2.0',id,error:{code:-32000,message:'Route via gatewayExecute with connectionId; MCP client OAuth allowlists pending'}});
 res.json({jsonrpc:'2.0',id,error:{code:-32601,message:'method_not_found'}});
 }catch(e){res.status(e.status||500).json({error:e.message});}
});
