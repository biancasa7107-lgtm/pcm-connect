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
let simulated=false;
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
   count++;
   const body=m.message?.conversation ?? m.message?.extendedTextMessage?.text;
   if(typeof body==='string' && body.trim()==='Setor: Costura\nMáquina: 77\nProblema: Lançadeira travada.\nSolicito manutenção corretiva.') simulated=true;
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
  selectedGroup='';count=0;simulated=false;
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
  stopped=true;simulated=false;generation++;qr='';status='Teste encerrado';
  try{await sock?.logout();}catch{sock?.end(undefined);}
  await rm(dir,{recursive:true,force:true});res.writeHead(303,{Location:'/'});res.end();return;
 }
 if(req.method!=='GET'||pathname!=='/'){res.writeHead(404);res.end();return;}
 try{
 const img=qr?'<img width="280" height="280" alt="QR de teste" src="'+await QRCode.toDataURL(qr)+'">':'';
 res.setHeader('Content-Type','text/html; charset=utf-8');
 res.end('<!doctype html><html lang="pt-BR"><meta charset="utf-8">'+(!stopped&&status!=='Conectado'&&status!=='Desconectado'?'<meta http-equiv="refresh" content="3">':'')+'<meta name="viewport" content="width=device-width"><title>PCM Connect - teste</title><h1>PCM Connect - WhatsApp teste</h1><p>'+status+'</p>'+img+'<p>Mensagens do grupo autorizado: '+count+'</p><h2>OS simulada (sem gravação)</h2>'+(simulated?'<p>Setor: Costura | Máquina: 77 | Problema: Lançadeira travada | Tipo: Corretiva | Status: Aberta | Empresa, patrimônio e técnico: não informados</p>':'<p>Aguardando mensagem fictícia padronizada.</p>')+'<p>Filtro de grupo: '+groupStatus+'</p><form method="post" action="/select-test-group"><button>Selecionar grupo PCM CONNECT — TESTE</button></form><p>A tela atualiza automaticamente durante a conexão. Use somente uma conta de teste.</p><form method="post" action="/disconnect"><button>Desvincular e encerrar teste</button></form></html>');
 }catch{res.writeHead(500);res.end('Erro temporário');}
});
server.listen(Number(process.env.PORT)||3000,'0.0.0.0',connect);
