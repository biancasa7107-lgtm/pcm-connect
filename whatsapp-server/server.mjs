import http from 'node:http';
import { timingSafeEqual } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import * as baileys from '@whiskeysockets/baileys';
const { useMultiFileAuthState, DisconnectReason } = baileys;
const makeWASocket = baileys.makeWASocket ?? baileys.default?.makeWASocket ?? baileys.default?.default ?? baileys.default;
if (typeof makeWASocket !== 'function') throw new Error('Baileys socket export unavailable');
import QRCode from 'qrcode';
import pino from 'pino';

const publicOrigin=new URL(process.env.RENDER_EXTERNAL_URL || 'https://pcm-connect-whatsapp.onrender.com').origin;
const password=process.env.TEST_PASSWORD;
if (!password || password.length<24) throw new Error('Configure TEST_PASSWORD (24+ characters)');
const dir=await mkdtemp(join(tmpdir(),'pcm-test-'));
const logger=pino({level:'silent'});
let sock, qr='', status='Aguardando conexão', count=0, stopped=false, generation=0;
let orders=[], seen=new Set(), pending=0, duplicates=0;
const esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function resetTest(){orders=[];seen.clear();pending=0;duplicates=0;}
function interpret(body, timestamp){
 const date=new Date(Number(timestamp)*1000);
 const when=Number.isFinite(date.getTime())&&Number(timestamp)>0?date.toISOString():'Não informado';
 if(typeof body!=='string'||body.length>1500||!/^TESTE\b/i.test(body))return;
 body=body.replace(/\r\n?/g,'\n');
 const field=(name)=>body.match(new RegExp('(?:^|\\n)[ \\t]*(?:'+name+')[ \\t]*:[ \\t]*([^\\n]+)','i'))?.[1]?.trim()||'';
 let machine=field('M[aá]quina|Equipamento'), sector=field('Setor'), problem=field('Problema|Defeito'), tech=field('T[eé]cnico'), activity=field('Servi[cç]o|Atividade'), asset=field('Patrim[oô]nio'), company=field('Empresa');
 const natural=body.match(/^TESTE\s+(Hellen|King House)\s*[,;]\s*(Costura|Colchoaria|Tapeçaria|Bordadeira|Embalagem|Expedição)\s*[,;]\s*(?:máquina|equipamento)\s+([^,;]+)\s*[,;]\s*(?:patrimônio\s+([^,;]+)\s*[,;]\s*)?(.+)$/i);
 if(natural){company=natural[1];sector=natural[2];machine=natural[3].trim();asset=natural[4]||'';problem=natural[5].trim();}
 const close=body.match(/^TESTE\s+(?:baixa|concluído)\s+OS\s+(\d+)\s*[,;]\s*(?:técnico\s+([^,;]+)\s*[,;]\s*)?(.+)$/i);
 if(/^TESTE\s+(BAIXA|CONCLU[IÍ]DO)/i.test(body)){
  const id=field('OS')||close?.[1];
  if(close){tech=close[2]||'';activity=close[3];}
  const matches=orders.filter(o=>o.status==='Aberta'&&(id?String(o.id)===id:machine&&o.machine.toLowerCase()===machine.toLowerCase()&&(!sector||o.sector.toLowerCase()===sector.toLowerCase())&&(!company||o.company.toLowerCase()===company.toLowerCase())&&(!asset||o.asset===asset)));
  if(matches.length!==1||!activity){pending++;return;}
  Object.assign(matches[0],{status:'Concluída',tech:tech||'Não informado',activity,closedAt:when});return;
 }
 if(!machine||!sector||!problem||!company||orders.length>=100){pending++;return;}
 if(orders.some(o=>o.status==='Aberta'&&[o.company,o.machine,o.sector,o.asset,o.problem].join('|').toLowerCase()===[company,machine,sector,asset,problem].join('|').toLowerCase())){duplicates++;return;}
 orders.push({id:orders.length+1,machine,sector,problem,asset,company,tech,status:'Aberta',type:field('Tipo')||'Não informado',activity:'',openedAt:when,closedAt:''});
}
function renderOrders(){
 return '<p>Pendentes de conferência: '+pending+' | Duplicadas ignoradas: '+duplicates+'</p>'+orders.map(o=>'<p>'+esc('OS '+o.id+' | '+o.status+' | '+o.sector+' | '+o.machine+' | '+o.problem+' | Tipo: '+o.type+' | Empresa: '+(o.company||'Não informada')+' | Patrimônio: '+(o.asset||'Não informado')+' | Técnico: '+(o.tech||'Não informado')+' | Serviço: '+(o.activity||'Não informado')+' | Abertura UTC: '+o.openedAt+' | Baixa UTC: '+(o.closedAt||'—'))+'</p>').join('');
}

let selectedGroup='', groupStatus='Nenhum grupo selecionado';
const {state,saveCreds}=await useMultiFileAuthState(dir);
function connect(){
 if(stopped)return;
 const gen=++generation;
 sock=makeWASocket({auth:state,logger,markOnlineOnConnect:false,syncFullHistory:false,shouldSyncHistoryMessage:()=>false});
 sock.ev.on('creds.update',saveCreds);
 sock.ev.on('connection.update',({connection,qr:next,lastDisconnect})=>{
  if(gen!==generation||stopped)return;
  if(next){console.log('[WhatsApp teste] QR disponível');qr=next;status='Escaneie o QR Code com o número de teste';}
  if(connection==='open'){console.log('[WhatsApp teste] conectado');qr='';status='Conectado';}
  if(connection==='close'){qr='';status='Desconectado';const c=lastDisconnect?.error?.output?.statusCode;console.log('[WhatsApp teste] desconexão; código:',Number.isInteger(c)?c:'indisponível');if(c===DisconnectReason.restartRequired)setTimeout(connect,1000);}
 });
 sock.ev.on('messages.upsert',({type,messages})=>{
  if(stopped||gen!==generation||type!=='notify')return;
  for(const m of messages){
   if(m.key.remoteJid!==selectedGroup||!m.key.remoteJid?.endsWith('@g.us'))continue;
   const id=m.key.id;
   if(!id||seen.has(id)||seen.size>=5000)continue;
   seen.add(id);count++;
   interpret(m.message?.conversation ?? m.message?.extendedTextMessage?.text,m.messageTimestamp);
  }
 });
}
function authorized(req){
 const a=Buffer.from(req.headers.authorization||'');
 const b=Buffer.from('Basic '+Buffer.from('pcm:'+password).toString('base64'));
 return a.length===b.length&&timingSafeEqual(a,b);
}
const server=http.createServer(async(req,res)=>{
 const pathname=new URL(req.url,'http://localhost').pathname;
 res.setHeader('Cache-Control','no-store');
 res.setHeader('X-Content-Type-Options','nosniff');
 res.setHeader('Referrer-Policy','same-origin');
 res.setHeader('Content-Security-Policy',"default-src 'none'; img-src data:; form-action 'self'; frame-ancestors 'none'; base-uri 'none'");
 if(pathname==='/health'){res.end('ok');return;}
 if(!authorized(req)){res.writeHead(401,{'WWW-Authenticate':'Basic realm="PCM test"'});res.end('Acesso restrito');return;}
 if(req.method==='POST'&&pathname==='/select-test-group'){
  if(req.headers.origin!==publicOrigin){res.writeHead(403);res.end();return;}
  selectedGroup='';count=0;resetTest();
  if(status==='Conectado'&&!stopped){
   try{
    const groups=await sock.groupFetchAllParticipating();
    const matches=Object.values(groups).filter(g=>g.subject==='PCM CONNECT — TESTE'&&g.id?.endsWith('@g.us'));
    if(matches.length===1){selectedGroup=matches[0].id;groupStatus='PCM CONNECT — TESTE selecionado';}
    else groupStatus=matches.length?'Mais de um grupo com esse nome; seleção cancelada':'Grupo de teste não encontrado';
   }catch{groupStatus='Não foi possível consultar o grupo de teste';}
  }else groupStatus='Conecte a conta de teste primeiro';
  res.writeHead(303,{Location:'/'});res.end();return;
 }
 if(req.method==='POST'&&pathname==='/disconnect'){
  if(req.headers.origin!==publicOrigin){res.writeHead(403);res.end();return;}
  stopped=true;resetTest();generation++;qr='';status='Teste encerrado';
  try{await sock?.logout();}catch{sock?.end(undefined);}
  await rm(dir,{recursive:true,force:true});res.writeHead(303,{Location:'/'});res.end();return;
 }
 if(req.method!=='GET'||pathname!=='/'){res.writeHead(404);res.end();return;}
 try{
 const img=qr?'<img width="280" height="280" alt="QR de teste" src="'+await QRCode.toDataURL(qr)+'">':'';
 res.setHeader('Content-Type','text/html; charset=utf-8');
 res.end('<!doctype html><html lang="pt-BR"><meta charset="utf-8">'+(!stopped&&status!=='Conectado'&&status!=='Desconectado'?'<meta http-equiv="refresh" content="3">':'')+'<meta name="viewport" content="width=device-width"><title>PCM Connect - teste</title><h1>PCM Connect - WhatsApp teste</h1><p>'+status+'</p>'+img+'<p>Mensagens do grupo autorizado: '+count+'</p><h2>OS simulada (sem gravação)</h2>'+renderOrders()+'<p>Filtro de grupo: '+groupStatus+'</p><form method="post" action="/select-test-group"><button>Selecionar grupo PCM CONNECT — TESTE</button></form><p>A tela atualiza automaticamente durante a conexão. Use somente uma conta de teste.</p><form method="post" action="/disconnect"><button>Desvincular e encerrar teste</button></form></html>');
 }catch{res.writeHead(500);res.end('Erro temporário');}
});
server.listen(Number(process.env.PORT)||3000,'0.0.0.0',connect);
