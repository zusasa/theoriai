import {getTool} from './registry.js';
import {createHash,randomUUID} from 'node:crypto';
export class Gateway{
 constructor({adapters={},audit=[],limits={limit:60,windowMs:60000}}={}){this.adapters=adapters;this.audit=audit;this.limits=limits;this.buckets=new Map();this.idem=new Map();}
 log(e){const prev=this.audit.at(-1)?.hash||'genesis';const hash=createHash('sha256').update(prev+JSON.stringify(e)).digest('hex');this.audit.push({...e,hash});}
 rate(key){const now=Date.now();const b=(this.buckets.get(key)||[]).filter(t=>now-t<this.limits.windowMs);if(b.length>=this.limits.limit)return false;b.push(now);this.buckets.set(key,b);return true;}
 async execute(req){
  const executionId=req.executionId||randomUUID();const startedAt=new Date().toISOString();
  const done=(status,extra={})=>{const r={executionId,status,startedAt,finishedAt:new Date().toISOString(),...extra};this.log({executionId,toolId:req.toolId,actor:req.actor,status,at:r.finishedAt});return r;};
  const tool=getTool(req.toolId);if(!tool)return done('failed',{error:{code:'tool_not_found',message:'Unknown tool',retryable:false}});
  if(!req.userId||!req.connectionId||!req.actor?.id)return done('denied',{error:{code:'unauthenticated',message:'Missing identity',retryable:false}});
  const granted=new Set(req.grantedScopes||[]);if(tool.scopes.some(s=>!granted.has(s)))return done('denied',{error:{code:'insufficient_scope',message:'Connection lacks required Google scope',retryable:false}});
  if(req.allowedTools&&!req.allowedTools.includes(tool.id))return done('denied',{error:{code:'tool_not_allowed',message:'Client allowlist excludes tool',retryable:false}});
  if(tool.approval==='always'&&!req.approvalId)return done('pending_approval',{warnings:['Explicit human approval required']});
  if(!this.rate(`${req.userId}:${tool.id}`))return done('failed',{error:{code:'rate_limited',message:'Rate limit exceeded',retryable:true}});
  if(req.idempotencyKey&&this.idem.has(req.idempotencyKey))return this.idem.get(req.idempotencyKey);
  const adapter=this.adapters[tool.service];if(!adapter)return done('failed',{error:{code:'adapter_unavailable',message:'Provider adapter not deployed',retryable:true}});
  try{const out=await adapter(tool,req);const r=done('succeeded',{data:out.data,citations:out.citations||[]});if(req.idempotencyKey)this.idem.set(req.idempotencyKey,r);return r;}
  catch(e){return done('failed',{error:{code:e.code||'provider_error',message:String(e.message||e),retryable:!!e.retryable}});}
 }
}
