import { useState, useEffect, useCallback, useRef } from "react";
import {
  db, dbGet, dbSet, dbUpdate, dbListen, dbTx, dbPush
} from "./firebase.js";
import { ref, update } from "firebase/database";

// ─── Constantes ───────────────────────────────────────────────────────────────
const TAX_AMOUNT  = 5;
const SYM         = "₹";
const VERSION     = "0.0.6";
const MASTER_CODE = "GOONBANK-MASTER-2025";

const ROLES = {
  ADMIN: { label:"Administrador", icon:"👑", color:"#facc15" },
  MOD:   { label:"Moderador",     icon:"🛡️", color:"#60a5fa" },
  USER:  { label:"Usuário",       icon:"🪙", color:"#4ade80" },
};
const AVATARS = ["🦁","🐯","🦊","🐺","🦝","🐸","🐙","🦄","🐉","🤖","👾","🎭"];
const PERIODS = {
  "1min":  { label:"A cada 1 minuto", ms:60*1000 },
  "1h":    { label:"A cada 1 hora",   ms:60*60*1000 },
  "6h":    { label:"A cada 6 horas",  ms:6*60*60*1000 },
  "daily": { label:"Diário",          ms:24*60*60*1000 },
  "weekly":{ label:"Semanal",         ms:7*24*60*60*1000 },
};

// ─── Helpers ──────────────────────────────────────────────────────────────────
const gid  = ()  => Math.random().toString(36).substring(2,10).toUpperCase();
const fmt  = (n) => new Intl.NumberFormat("pt-BR",{minimumFractionDigits:2,maximumFractionDigits:2}).format(n||0);
const timeAgo = (ts) => {
  const d=Date.now()-ts;
  if(d<60000)    return "agora mesmo";
  if(d<3600000)  return `${Math.floor(d/60000)}m atrás`;
  if(d<86400000) return `${Math.floor(d/3600000)}h atrás`;
  return `${Math.floor(d/86400000)}d atrás`;
};
const fmtCountdown = (ms) => {
  if(ms<=0) return "iminente";
  const s=Math.floor(ms/1000),d=Math.floor(s/86400),h=Math.floor((s%86400)/3600),m=Math.floor((s%3600)/60),sc=s%60;
  if(d>0) return `${d}d ${h}h ${m}m`;
  return `${String(h).padStart(2,"0")}:${String(m).padStart(2,"0")}:${String(sc).padStart(2,"0")}`;
};
const msUntilNextWeekend = () => {
  const now=new Date(), day=now.getDay();
  const sat=new Date(now); sat.setDate(now.getDate()+(6-day+7)%7||7); sat.setHours(0,0,0,0);
  return Math.max(0,sat.getTime()-Date.now());
};
const txInfo = (type) => ({
  transfer_out: { icon:"📤", label:"Transferência enviada",  sign:"-" },
  transfer_in:  { icon:"📥", label:"Transferência recebida", sign:"+" },
  withdraw:     { icon:"🏧", label:"Saque",                  sign:"-" },
  withdraw_recv:{ icon:"🏦", label:"Recebimento de saque",   sign:"+" },
  tax:          { icon:"📋", label:"Imposto semanal",        sign:"-" },
  tax_recv:     { icon:"🏛️", label:"Arrecadação fiscal",     sign:"+" },
  bonus:        { icon:"🎁", label:"Bônus recebido",         sign:"+" },
  salary:       { icon:"💼", label:"Salário",                sign:"+" },
}[type] || { icon:"💳", label:type, sign:"" });
const rStyle = (role) => {
  const c=ROLES[role]?.color||"#4ade80";
  return { background:c+"22", color:c, border:`1px solid ${c}44` };
};

// ─── Flappy Bird ──────────────────────────────────────────────────────────────
const CW=320,CH=480,GAP=160,PW=40,BR=14,GRAV=0.26,JUMP=-6.0,PS=1.9;
function FlappyGame({ onScore }) {
  const canvasRef=useRef(null),stRef=useRef(null),rafRef=useRef(null),phaseRef=useRef("idle");
  const [phase,setPhase]=useState("idle"),[best,setBest]=useState(0);
  const mkState=()=>({bird:{y:CH/2,vy:0},pipes:[{x:CW+60,top:90+Math.random()*(CH-GAP-140)}],score:0});
  const doJump=useCallback(()=>{
    const ph=phaseRef.current;
    if(ph==="idle"||ph==="dead"){stRef.current=mkState();phaseRef.current="playing";setPhase("playing");}
    else if(ph==="playing"&&stRef.current) stRef.current.bird.vy=JUMP;
  },[]);
  useEffect(()=>{
    const k=e=>{if(e.code==="Space"||e.code==="ArrowUp"){e.preventDefault();doJump();}};
    window.addEventListener("keydown",k);return()=>window.removeEventListener("keydown",k);
  },[doJump]);
  useEffect(()=>{
    const canvas=canvasRef.current;if(!canvas)return;
    const ctx=canvas.getContext("2d");
    const draw=()=>{
      ctx.fillStyle="#030d07";ctx.fillRect(0,0,CW,CH);
      ctx.fillStyle="#0c1f12";ctx.fillRect(0,CH-30,CW,30);
      ctx.fillStyle="#16a34a";ctx.fillRect(0,CH-32,CW,4);
      const st=stRef.current,ph=phaseRef.current;
      if(!st||ph==="idle"){
        ctx.fillStyle="#4ade80";ctx.font="bold 21px Syne,sans-serif";ctx.textAlign="center";
        ctx.fillText("🦇 Flappy Goon",CW/2,CH/2-28);
        ctx.fillStyle="#4d7a52";ctx.font="13px JetBrains Mono,monospace";
        ctx.fillText("Clique ou ESPAÇO para começar",CW/2,CH/2+8);
        ctx.fillText(`Recorde: ${best}`,CW/2,CH/2+30);return;
      }
      ctx.fillStyle="#166534";
      st.pipes.forEach(p=>{
        ctx.beginPath();ctx.roundRect(p.x,0,PW,p.top,[0,0,6,6]);ctx.fill();
        ctx.beginPath();ctx.roundRect(p.x,p.top+GAP,PW,CH-p.top-GAP-30,[6,6,0,0]);ctx.fill();
        ctx.fillStyle="#22c55e";ctx.fillRect(p.x-3,p.top-10,PW+6,10);ctx.fillRect(p.x-3,p.top+GAP,PW+6,10);
        ctx.fillStyle="#166534";
      });
      ctx.save();ctx.translate(70,st.bird.y);
      ctx.rotate(Math.min(Math.max(st.bird.vy*0.055,-0.4),0.65));
      ctx.font=`${BR*2}px sans-serif`;ctx.textAlign="center";ctx.textBaseline="middle";
      ctx.fillText("🦇",0,0);ctx.restore();
      ctx.fillStyle="#f0fff4";ctx.font="bold 26px Syne,sans-serif";ctx.textAlign="center";
      ctx.fillText(st.score,CW/2,44);
      if(ph==="dead"){
        ctx.fillStyle="#00000099";ctx.fillRect(0,0,CW,CH);
        ctx.fillStyle="#f87171";ctx.font="bold 27px Syne,sans-serif";ctx.textAlign="center";
        ctx.fillText("💀 Game Over",CW/2,CH/2-26);
        ctx.fillStyle="#4ade80";ctx.font="bold 17px Syne,sans-serif";
        ctx.fillText(`Pontuação: ${st.score}`,CW/2,CH/2+4);
        ctx.fillStyle="#4d7a52";ctx.font="13px JetBrains Mono,monospace";
        ctx.fillText("Clique para tentar novamente",CW/2,CH/2+34);
      }
    };
    const tick=()=>{
      const st=stRef.current,ph=phaseRef.current;
      if(!st||ph!=="playing"){draw();return;}
      st.bird.vy+=GRAV;st.bird.y+=st.bird.vy;
      st.pipes.forEach(p=>p.x-=PS);
      if(st.pipes[st.pipes.length-1].x<CW-210) st.pipes.push({x:CW+10,top:90+Math.random()*(CH-GAP-140)});
      st.pipes=st.pipes.filter(p=>p.x>-PW-10);
      st.pipes.forEach(p=>{if(!p.passed&&p.x+PW<70){p.passed=true;st.score++;}});
      const by=st.bird.y,bx=70;
      const hit=by<BR||by>CH-30-BR||st.pipes.some(p=>bx+BR-4>p.x&&bx-BR+4<p.x+PW&&(by-BR+4<p.top||by+BR-4>p.top+GAP));
      if(hit){
        const final=st.score;phaseRef.current="dead";setPhase("dead");
        setBest(b=>Math.max(b,final));onScore(final);
      }
      draw();
    };
    const loop=()=>{tick();rafRef.current=requestAnimationFrame(loop);};
    rafRef.current=requestAnimationFrame(loop);
    return()=>cancelAnimationFrame(rafRef.current);
  },[]);
  return(
    <div style={{display:"flex",flexDirection:"column",alignItems:"center",gap:10}}>
      <canvas ref={canvasRef} width={CW} height={CH}
        style={{borderRadius:14,border:"1px solid #1a3d20",cursor:"pointer",maxWidth:"100%"}}
        onClick={doJump}/>
      <div style={{fontSize:".75rem",color:"#3d6b47",fontFamily:"JetBrains Mono,monospace"}}>
        {phase==="idle"?"Clique para começar":phase==="playing"?"Clique/ESPAÇO para pular":"Clique para tentar novamente"}
      </div>
    </div>
  );
}

// ─── CSS ──────────────────────────────────────────────────────────────────────
const css=`
@import url('https://fonts.googleapis.com/css2?family=Syne:wght@400;600;700;800&family=JetBrains+Mono:wght@400;500;700&display=swap');
*,*::before,*::after{box-sizing:border-box;margin:0;padding:0}
:root{--bg:#030d07;--surface:#071510;--surface2:#0c1f12;--border:#163a1c;--accent:#16a34a;--accent2:#22c55e;--accent3:#4ade80;--text:#f0fff4;--muted:#3d6b47;--green:#4ade80;--red:#f87171;--yellow:#facc15;--blue:#60a5fa;--purple:#a78bfa;--radius:14px}
body{background:var(--bg);color:var(--text);font-family:'Syne',sans-serif;min-height:100vh}
.app{min-height:100vh;display:flex;flex-direction:column}
.auth-wrap{min-height:100vh;display:flex;align-items:center;justify-content:center;background:radial-gradient(ellipse at 65% 20%,#16a34a1a,transparent 55%),radial-gradient(ellipse at 20% 80%,#22c55e12,transparent 50%),var(--bg)}
.auth-card{background:var(--surface);border:1px solid var(--border);border-radius:22px;padding:44px;width:420px;max-width:95vw;box-shadow:0 24px 70px #000c,0 0 0 1px #22c55e14}
.auth-logo{text-align:center;margin-bottom:28px}
.auth-logo .coin{font-size:46px;animation:spin 4s linear infinite;display:inline-block}
@keyframes spin{from{transform:rotateY(0)}to{transform:rotateY(360deg)}}
.auth-logo h1{font-size:1.9rem;font-weight:800;letter-spacing:-1px}
.auth-logo h1 span{color:var(--accent3)}
.auth-logo p{color:var(--muted);font-size:.82rem;margin-top:4px;font-family:'JetBrains Mono',monospace}
.tabs{display:flex;gap:6px;margin-bottom:24px;background:var(--surface2);border-radius:11px;padding:4px}
.tab-btn{flex:1;padding:9px;border:none;background:transparent;color:var(--muted);font-family:'Syne',sans-serif;font-size:.88rem;font-weight:600;cursor:pointer;border-radius:8px;transition:all .2s}
.tab-btn.active{background:var(--accent);color:#fff}
.field{margin-bottom:14px}
.field label{display:block;font-size:.74rem;color:var(--muted);margin-bottom:5px;font-family:'JetBrains Mono',monospace;letter-spacing:.5px;text-transform:uppercase}
.field input,.field select,.field textarea{width:100%;padding:11px 14px;background:var(--surface2);border:1px solid var(--border);border-radius:9px;color:var(--text);font-family:'Syne',sans-serif;font-size:.92rem;outline:none;transition:border .2s;resize:vertical}
.field input:focus,.field select:focus,.field textarea:focus{border-color:var(--accent);box-shadow:0 0 0 3px #22c55e14}
.field select option{background:var(--surface2)}
.field-hint{font-size:.71rem;color:var(--muted);margin-top:4px}
.avatar-grid{display:grid;grid-template-columns:repeat(6,1fr);gap:7px;margin-top:7px}
.avatar-opt{font-size:1.4rem;padding:7px;border:2px solid var(--border);border-radius:9px;cursor:pointer;text-align:center;transition:all .2s;background:var(--surface2)}
.avatar-opt.sel{border-color:var(--accent);background:#22c55e1a;transform:scale(1.1)}
.hint-box{font-size:.75rem;color:var(--yellow);background:#facc1514;border:1px solid #facc1530;border-radius:8px;padding:8px 12px;margin-top:8px}
.btn{width:100%;padding:13px;border:none;border-radius:11px;cursor:pointer;font-family:'Syne',sans-serif;font-size:.95rem;font-weight:700;transition:all .2s}
.btn-primary{background:linear-gradient(135deg,var(--accent),var(--accent2));color:#fff}
.btn-primary:hover{transform:translateY(-1px);box-shadow:0 8px 22px #22c55e44}
.btn-sm{width:auto;padding:7px 14px;font-size:.82rem;border-radius:8px}
.btn-xs{width:auto;padding:5px 10px;font-size:.76rem;border-radius:7px}
.btn-outline{background:transparent;border:1px solid var(--border);color:var(--text)}
.btn-outline:hover{border-color:var(--accent);color:var(--accent3)}
.btn-danger{background:transparent;border:1px solid #f8717144;color:var(--red)}
.btn-danger:hover{background:#f8717118}
.btn-goon{background:linear-gradient(135deg,#14532d,var(--accent));color:#dcfce7}
.btn-goon:hover{transform:translateY(-1px);box-shadow:0 8px 22px #16a34a44}
.btn-warn{background:linear-gradient(135deg,#7c2d12,#c2410c);color:#fff;border:none}
.btn-warn:hover{transform:translateY(-1px)}
.btn-bonus{background:linear-gradient(135deg,#1e3a5f,#2563eb);color:#eff6ff;border:none}
.btn-bonus:hover{transform:translateY(-1px);box-shadow:0 8px 22px #2563eb44}
.btn-salary{background:linear-gradient(135deg,#3b1a5e,#7c3aed);color:#ede9fe;border:none}
.btn-salary:hover{transform:translateY(-1px);box-shadow:0 8px 22px #7c3aed44}
.btn-suspend{background:transparent;border:1px solid #facc1544;color:var(--yellow)}
.btn-suspend:hover{background:#facc1514}
.btn:disabled{opacity:.35;cursor:not-allowed;transform:none!important;box-shadow:none!important}
.loading-screen{min-height:100vh;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:16px;background:var(--bg)}
.loading-screen .spin{font-size:2.5rem;animation:spin 1.5s linear infinite}
.loading-screen p{color:var(--muted);font-family:'JetBrains Mono',monospace;font-size:.82rem}
.error-msg{background:#f8717118;border:1px solid #f8717144;color:#fca5a5;border-radius:8px;padding:9px 13px;font-size:.82rem;margin-bottom:10px}
.ok-msg{background:#22c55e18;border:1px solid #22c55e44;color:var(--accent3);border-radius:8px;padding:9px 13px;font-size:.82rem;margin-bottom:10px}
.topbar{background:var(--surface);border-bottom:1px solid var(--border);padding:0 18px;height:62px;display:flex;align-items:center;justify-content:space-between;position:sticky;top:0;z-index:100;backdrop-filter:blur(10px)}
.topbar-logo{font-size:1.25rem;font-weight:800;letter-spacing:-.5px;flex-shrink:0}
.topbar-logo span{color:var(--accent3)}
.topbar-right{display:flex;align-items:center;gap:8px;flex-shrink:0}
.user-badge{display:flex;align-items:center;gap:9px;background:var(--surface2);border:1px solid var(--border);border-radius:40px;padding:5px 13px 5px 5px}
.user-badge .av{font-size:1.25rem}
.user-badge .un{font-weight:700;font-size:.85rem}
.user-badge .uid{font-family:'JetBrains Mono',monospace;font-size:.66rem;color:var(--muted)}
.hamburger{background:transparent;border:1px solid var(--border);border-radius:9px;width:38px;height:38px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:5px;cursor:pointer;transition:all .2s;flex-shrink:0}
.hamburger:hover{border-color:var(--accent);background:var(--surface2)}
.hamburger.open{border-color:var(--accent3);background:#22c55e14}
.ham-line{width:18px;height:2px;background:var(--muted);border-radius:2px;transition:all .25s}
.hamburger.open .ham-line:nth-child(1){transform:translateY(7px) rotate(45deg);background:var(--accent3)}
.hamburger.open .ham-line:nth-child(2){opacity:0;transform:scaleX(0)}
.hamburger.open .ham-line:nth-child(3){transform:translateY(-7px) rotate(-45deg);background:var(--accent3)}
.drawer-backdrop{position:fixed;inset:0;background:#00000066;z-index:150;backdrop-filter:blur(2px);animation:fadeIn .2s ease}
@keyframes fadeIn{from{opacity:0}to{opacity:1}}
.drawer{position:fixed;top:0;left:0;height:100vh;width:260px;background:var(--surface);border-right:1px solid var(--border);z-index:160;display:flex;flex-direction:column;box-shadow:8px 0 40px #000a;animation:slideInLeft .22s cubic-bezier(.4,0,.2,1)}
@keyframes slideInLeft{from{transform:translateX(-100%)}to{transform:translateX(0)}}
.drawer-header{padding:20px 18px 16px;border-bottom:1px solid var(--border);flex-shrink:0}
.drawer-logo{font-size:1.2rem;font-weight:800;letter-spacing:-.5px;margin-bottom:4px}
.drawer-logo span{color:var(--accent3)}
.drawer-tagline{font-size:.68rem;color:var(--muted);font-family:'JetBrains Mono',monospace}
.drawer-user{margin-top:14px;display:flex;align-items:center;gap:10px;background:var(--surface2);border:1px solid var(--border);border-radius:12px;padding:10px 12px}
.drawer-user .dav{font-size:1.4rem}
.drawer-user .dun{font-weight:700;font-size:.9rem}
.drawer-user .duid{font-family:'JetBrains Mono',monospace;font-size:.66rem;color:var(--muted);margin-top:1px}
.drawer-nav{flex:1;padding:12px 10px;overflow-y:auto}
.drawer-section{font-size:.66rem;color:var(--muted);text-transform:uppercase;letter-spacing:.8px;font-family:'JetBrains Mono',monospace;padding:10px 10px 6px}
.drawer-item{display:flex;align-items:center;gap:11px;padding:10px 12px;border-radius:10px;cursor:pointer;transition:all .18s;border:1px solid transparent;margin-bottom:3px;background:transparent;width:100%;text-align:left;color:var(--text);font-family:'Syne',sans-serif;font-size:.9rem;font-weight:600}
.drawer-item:hover{background:var(--surface2);border-color:var(--border)}
.drawer-item.active{background:#22c55e14;border-color:#22c55e33;color:var(--accent3)}
.drawer-item .di-icon{font-size:1.1rem;width:28px;text-align:center;flex-shrink:0}
.drawer-item .di-label{flex:1}
.drawer-item .di-badge{font-size:.65rem;font-weight:700;padding:2px 6px;border-radius:10px;background:#22c55e22;color:var(--accent3)}
.drawer-footer{padding:12px 10px;border-top:1px solid var(--border);flex-shrink:0}
.drawer-logout{display:flex;align-items:center;gap:10px;padding:10px 12px;border-radius:10px;cursor:pointer;transition:all .18s;border:1px solid #f8717122;width:100%;text-align:left;color:var(--red);font-family:'Syne',sans-serif;font-size:.88rem;font-weight:600;background:transparent}
.drawer-logout:hover{background:#f8717110}
.main{max-width:960px;margin:0 auto;padding:24px 14px 20px;width:100%}
.balance-card{background:linear-gradient(135deg,#052e16,#166534,#15803d);border:1px solid #22c55e44;border-radius:22px;padding:32px;margin-bottom:20px;position:relative;overflow:hidden}
.balance-card::before{content:'';position:absolute;inset:0;background:radial-gradient(ellipse at 80% 40%,#22c55e1e,transparent 55%);pointer-events:none}
.balance-card .lbl{font-size:.74rem;color:#86efac;text-transform:uppercase;letter-spacing:1px;font-family:'JetBrains Mono',monospace}
.balance-card .amt{font-size:2.8rem;font-weight:800;letter-spacing:-2px;margin:7px 0 4px}
.balance-card .amt .cur{color:#bbf7d0}
.balance-card .acct{font-family:'JetBrains Mono',monospace;font-size:.76rem;color:#86efac}
.bal-actions{display:flex;gap:9px;margin-top:18px;flex-wrap:wrap}
.tax-alert{background:linear-gradient(135deg,#3b0f02,#6b2100);border:1px solid #c2410c44;border-radius:var(--radius);padding:14px 18px;margin-bottom:20px;display:flex;align-items:center;gap:14px;flex-wrap:wrap}
.tax-alert .ti{font-size:1.6rem}.tax-alert .tt{font-size:.9rem;font-weight:700;color:#fed7aa}.tax-alert .ts{font-size:.75rem;color:#c2410c;margin-top:2px}
.tax-cd{font-family:'JetBrains Mono',monospace;font-size:1rem;font-weight:800;color:#fbbf24;margin-left:auto}
.grid2{display:grid;grid-template-columns:1fr 1fr;gap:18px;margin-bottom:20px}
.grid3{display:grid;grid-template-columns:repeat(3,1fr);gap:14px;margin-bottom:20px}
@media(max-width:650px){.grid2,.grid3{grid-template-columns:1fr 1fr}}
@media(max-width:400px){.grid2,.grid3{grid-template-columns:1fr}}
.panel{background:var(--surface);border:1px solid var(--border);border-radius:var(--radius);padding:22px;margin-bottom:20px}
.panel:last-child{margin-bottom:0}
.panel h3{font-size:.95rem;font-weight:700;margin-bottom:18px;display:flex;align-items:center;gap:7px}
.mstat{background:var(--surface2);border:1px solid var(--border);border-radius:11px;padding:14px 18px}
.mstat .ml{font-size:.7rem;color:var(--muted);text-transform:uppercase;letter-spacing:.5px;font-family:'JetBrains Mono',monospace;margin-bottom:5px}
.mstat .mv{font-size:1.35rem;font-weight:800}
.tx-list{display:flex;flex-direction:column;gap:7px}
.tx-item{display:flex;align-items:center;gap:11px;padding:11px 13px;background:var(--surface2);border-radius:11px;border:1px solid var(--border);transition:border-color .2s}
.tx-item:hover{border-color:#22c55e44}
.tx-icon{font-size:1.2rem;width:36px;height:36px;display:flex;align-items:center;justify-content:center;background:var(--bg);border-radius:8px;flex-shrink:0}
.tx-info{flex:1;min-width:0}
.tx-title{font-weight:600;font-size:.86rem;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.tx-sub{font-size:.7rem;color:var(--muted);font-family:'JetBrains Mono',monospace;margin-top:2px}
.tx-amt{font-family:'JetBrains Mono',monospace;font-weight:700;font-size:.9rem;flex-shrink:0}
.tx-amt.pos{color:var(--green)}.tx-amt.neg{color:var(--red)}
.users-list{display:flex;flex-direction:column;gap:7px}
.user-row{display:flex;align-items:center;gap:11px;padding:11px 13px;background:var(--surface2);border-radius:10px;border:1px solid var(--border);transition:all .2s}
.user-row.click{cursor:pointer}
.user-row.click:hover{border-color:#22c55e55;background:#22c55e08}
.uname{font-weight:700;font-size:.88rem}
.uid2{font-family:'JetBrains Mono',monospace;font-size:.68rem;color:var(--muted)}
.rpill{font-size:.68rem;font-weight:700;padding:2px 8px;border-radius:20px;display:inline-flex;align-items:center;gap:3px}
.ubal{font-family:'JetBrains Mono',monospace;font-size:.82rem;font-weight:700;color:var(--accent3);margin-left:auto;flex-shrink:0}
.admin-row{display:flex;align-items:center;gap:11px;padding:11px 13px;background:var(--surface2);border-radius:10px;border:1px solid var(--border);margin-bottom:7px}
.admin-row .ar-info{flex:1;min-width:0}
.admin-row .ar-name{font-weight:700;font-size:.88rem}
.admin-row .ar-sub{font-size:.7rem;color:var(--muted);font-family:'JetBrains Mono',monospace;margin-top:2px}
.admin-row .ar-acts{display:flex;align-items:center;gap:7px;flex-shrink:0}
.admin-row select{padding:5px 10px;background:var(--surface);border:1px solid var(--border);border-radius:7px;color:var(--text);font-family:'Syne',sans-serif;font-size:.8rem;outline:none}
.salary-card{background:var(--surface2);border:1px solid var(--border);border-radius:12px;padding:16px;margin-bottom:10px;transition:border-color .2s}
.salary-card:hover{border-color:#7c3aed44}
.salary-card.suspended{opacity:.6;border-style:dashed;border-color:#facc1566}
.sal-header{display:flex;align-items:flex-start;gap:10px;margin-bottom:10px}
.sal-icon{font-size:1.4rem;flex-shrink:0;margin-top:2px}
.sal-info{flex:1;min-width:0}
.sal-name{font-weight:700;font-size:.92rem}
.sal-meta{font-size:.72rem;color:var(--muted);font-family:'JetBrains Mono',monospace;margin-top:3px}
.sal-amount{font-family:'JetBrains Mono',monospace;font-weight:800;font-size:1.05rem;color:var(--purple);flex-shrink:0}
.sal-target-row{display:flex;align-items:center;gap:6px;font-size:.78rem;color:var(--muted);margin-bottom:8px;flex-wrap:wrap}
.sal-status{display:inline-flex;align-items:center;gap:4px;font-size:.7rem;font-weight:700;padding:2px 8px;border-radius:20px}
.sal-status.active{background:#22c55e18;color:var(--green);border:1px solid #22c55e44}
.sal-status.suspended{background:#facc1514;color:var(--yellow);border:1px solid #facc1544}
.sal-suspend-reason{font-size:.72rem;color:#f59e0b;background:#78350f22;border:1px solid #d97706aa;border-radius:6px;padding:5px 9px;margin-top:6px;font-family:'JetBrains Mono',monospace}
.sal-footer{display:flex;align-items:center;gap:7px;margin-top:10px;flex-wrap:wrap}
.sal-next{font-size:.7rem;color:var(--muted);font-family:'JetBrains Mono',monospace}
.my-sal-card{background:linear-gradient(135deg,#1a0a3d,#2d1a6e,#3b1a5e);border:1px solid #7c3aed44;border-radius:var(--radius);padding:14px 18px;margin-bottom:8px;display:flex;align-items:center;gap:14px}
.my-sal-card.sus{opacity:.5;filter:grayscale(.4)}
.my-sal-card .msc-name{font-weight:700;font-size:.9rem}
.my-sal-card .msc-meta{font-size:.72rem;color:#a78bfa;font-family:'JetBrains Mono',monospace;margin-top:2px}
.my-sal-card .msc-amt{font-family:'JetBrains Mono',monospace;font-weight:800;font-size:1.05rem;color:var(--purple);flex-shrink:0}
.overlay{position:fixed;inset:0;background:#000b;z-index:200;display:flex;align-items:center;justify-content:center;padding:14px;backdrop-filter:blur(4px)}
.modal{background:var(--surface);border:1px solid var(--border);border-radius:18px;padding:28px;width:450px;max-width:95vw;box-shadow:0 28px 70px #000a;max-height:90vh;overflow-y:auto}
.modal h3{font-size:1rem;font-weight:800;margin-bottom:18px}
.modal-acts{display:flex;gap:9px;margin-top:18px}
.modal-acts .btn{flex:1}
.modal-divider{height:1px;background:var(--border);margin:16px 0}
.modal-section{font-size:.71rem;color:var(--muted);font-family:'JetBrains Mono',monospace;text-transform:uppercase;letter-spacing:.5px;margin-bottom:10px}
.confirm-box{background:var(--surface2);border:1px solid var(--border);border-radius:10px;padding:14px;margin-bottom:14px;font-size:.85rem;color:var(--muted);line-height:1.5}
.confirm-box strong{color:var(--text)}
.rank-row{display:flex;align-items:center;gap:10px;padding:10px 12px;background:var(--surface2);border-radius:10px;border:1px solid var(--border);margin-bottom:7px}
.rank-pos{font-family:'JetBrains Mono',monospace;font-size:.88rem;font-weight:800;width:28px;text-align:center;flex-shrink:0}
.rank-score{font-family:'JetBrains Mono',monospace;font-size:.9rem;font-weight:700;color:var(--accent3);margin-left:auto;flex-shrink:0}
.flappy-wrap{display:flex;gap:22px;flex-wrap:wrap;justify-content:center;align-items:flex-start}
.flappy-side{flex:1;min-width:210px;max-width:270px}
.ticker{background:var(--surface);border-top:1px solid var(--border);padding:7px 0;font-family:'JetBrains Mono',monospace;font-size:.72rem;color:var(--muted);white-space:nowrap;overflow:hidden}
.ticker-inner{display:inline-flex;gap:48px;animation:ticker 26s linear infinite;padding-left:100%}
@keyframes ticker{from{transform:translateX(0)}to{transform:translateX(-100%)}}
.titem{display:inline-flex;gap:8px;align-items:center}
.gv{color:var(--accent3);font-weight:700}
.footer-bar{background:var(--surface);border-top:1px solid var(--border);padding:5px 18px;display:flex;align-items:center;justify-content:space-between;flex-shrink:0}
.ver-tag{font-family:'JetBrains Mono',monospace;font-size:.67rem;color:var(--muted)}
.ver-tag .vc{color:var(--accent3)}
.egg-btn{background:transparent;border:none;font-size:1rem;cursor:pointer;opacity:.55;transition:all .25s;padding:3px 8px;border-radius:6px}
.egg-btn:hover{opacity:.9}
.notif{position:fixed;top:72px;right:18px;z-index:300;background:var(--surface);border:1px solid var(--border);border-radius:11px;padding:11px 16px;font-size:.84rem;font-weight:600;box-shadow:0 8px 30px #000a;animation:slideIn .3s ease;display:flex;align-items:center;gap:8px;max-width:300px}
@keyframes slideIn{from{opacity:0;transform:translateX(40px)}to{opacity:1;transform:translateX(0)}}
.notif.success{border-color:#4ade8055;color:var(--green)}
.notif.error{border-color:#f8717155;color:#fca5a5}
.notif.warn{border-color:#facc1555;color:var(--yellow)}
.notif.info{border-color:#60a5fa55;color:var(--blue)}
.empty{text-align:center;padding:28px;color:var(--muted);font-size:.84rem}
.empty .ie{font-size:2.2rem;margin-bottom:8px}
.online-dot{width:8px;height:8px;border-radius:50%;background:var(--green);display:inline-block;margin-right:5px;box-shadow:0 0 6px #4ade80}
`;

// ─── Main App ─────────────────────────────────────────────────────────────────
export default function GoonBank() {
  // ── realtime state (from Firebase) ──
  const [users,    setUsers]    = useState({});
  const [salaries, setSalaries] = useState({});
  const [meta,     setMeta]     = useState({});   // lastTax etc.
  const [loading,  setLoading]  = useState(true);

  // ── local session ──
  const [myId,     setMyId]     = useState(() => localStorage.getItem("goonbank_uid") || null);

  // ── UI state ──
  const [authTab,      setAuthTab]      = useState("login");
  const [form,         setForm]         = useState({ username:"", password:"", avatar:AVATARS[0] });
  const [authErr,      setAuthErr]      = useState("");
  const [view,         setView]         = useState("home");
  const [drawerOpen,   setDrawerOpen]   = useState(false);
  const [modal,        setModal]        = useState(null);
  const [modalData,    setModalData]    = useState(null);
  const [notif,        setNotif]        = useState(null);
  const [countdown,    setCountdown]    = useState(msUntilNextWeekend());
  const [eggCount,     setEggCount]     = useState(0);
  const [, forceRender] = useState(0);

  // transfer
  const [txTo,txAmt,txLabel,txPass] = [useState(""),useState(""),useState(""),useState("")];
  const [txErr,setTxErr] = useState("");
  const setTxTo=txTo[1],txToV=txTo[0];
  const setTxAmt=txAmt[1],txAmtV=txAmt[0];
  const setTxLabel=txLabel[1],txLabelV=txLabel[0];
  const setTxPass=txPass[1],txPassV=txPass[0];

  // withdraw
  const [wdAmt,setWdAmt] = useState(""); const [wdErr,setWdErr] = useState("");

  // admin
  const [roleChanges,  setRoleChanges]  = useState({});
  const [roleMsg,      setRoleMsg]      = useState(null);
  const [taxMsg,       setTaxMsg]       = useState(null);
  const [bonusTarget,  setBonusTarget]  = useState("ALL");
  const [bonusAmt,     setBonusAmt]     = useState("");
  const [bonusReason,  setBonusReason]  = useState("");
  const [bonusMsg,     setBonusMsg]     = useState(null);
  const [resetTarget,  setResetTarget]  = useState("");
  const [resetNewPass, setResetNewPass] = useState("");
  const [resetMsg,     setResetMsg]     = useState(null);

  // salary
  const [salName,   setSalName]   = useState("");
  const [salTarget, setSalTarget] = useState("ALL");
  const [salAmt,    setSalAmt]    = useState("");
  const [salPeriod, setSalPeriod] = useState("weekly");
  const [salMsg,    setSalMsg]    = useState(null);
  const [actionReason, setActionReason] = useState("");
  const [actionMsg,    setActionMsg]    = useState(null);

  // recovery
  const [recoverTab,    setRecoverTab]    = useState(false);
  const [recoverUser,   setRecoverUser]   = useState("");
  const [recoverNewPass,setRecoverNewPass]= useState("");
  const [recoverMaster, setRecoverMaster] = useState("");
  const [recoverErr,    setRecoverErr]    = useState("");
  const [recoverOk,     setRecoverOk]     = useState("");

  // ── Realtime listeners ────────────────────────────────────────────────────
  useEffect(() => {
    const unsubUsers = dbListen("users", (data) => {
      setUsers(data || {});
      setLoading(false);
    });
    const unsubSals = dbListen("salaries", (data) => setSalaries(data || {}));
    const unsubMeta = dbListen("meta",     (data) => setMeta(data || {}));
    return () => { unsubUsers(); unsubSals(); unsubMeta(); };
  }, []);

  // countdown tick
  useEffect(() => {
    const t = setInterval(() => { setCountdown(msUntilNextWeekend()); forceRender(n=>n+1); }, 1000);
    return () => clearInterval(t);
  }, []);

  // auto tax check
  useEffect(() => {
    if (!myId || !Object.keys(users).length) return;
    const me = users[myId];
    if (!me || me.role !== "ADMIN") return;
    const now = Date.now(), day = new Date().getDay();
    if (day !== 0 && day !== 6) return;
    const lastTax = meta.lastTax || 0;
    if (now - lastTax > 7 * 24 * 3600 * 1000) doRunTax(now);
  }, [myId, meta.lastTax]);

  // auto salary disbursement
  useEffect(() => {
    if (!myId || !Object.keys(users).length) return;
    const me = users[myId];
    if (!me || me.role !== "ADMIN") return;
    const interval = setInterval(async () => {
      const now = Date.now();
      const sals = Object.values(salaries);
      for (const sal of sals) {
        if (sal.status !== "active") continue;
        const pMs = PERIODS[sal.period]?.ms || 86400000;
        if (now - (sal.lastPaid || 0) < pMs) continue;
        const targets = sal.target === "ALL"
          ? Object.values(users).filter(u => u.role !== "ADMIN")
          : Object.values(users).filter(u => u.id === sal.target);
        if (!targets.length) continue;
        const updates = {};
        let totalPaid = sal.totalPaid || 0;
        for (const u of targets) {
          const txId = gid();
          updates[`users/${u.id}/balance`] = (u.balance || 0) + sal.amount;
          updates[`users/${u.id}/transactions/${txId}`] = {
            id: txId, type: "salary", amount: sal.amount,
            desc: `Salário: ${sal.name} 💼`, ts: now
          };
          totalPaid += sal.amount;
        }
        updates[`salaries/${sal.id}/lastPaid`]  = now;
        updates[`salaries/${sal.id}/totalPaid`] = totalPaid;
        await update(ref(db), updates);
        notify("💼 Salários pagos automaticamente!", "info");
      }
    }, 10000);
    return () => clearInterval(interval);
  }, [myId, salaries, users]);

  const notify = (msg, type = "success") => {
    setNotif({ msg, type });
    setTimeout(() => setNotif(null), 4000);
  };

  const me       = myId ? users[myId] : null;
  const isAdmin  = me?.role === "ADMIN";
  const isMod    = me?.role === "MOD";
  const isStaff  = isAdmin || isMod;
  const allUsers = Object.values(users);
  const totalCirc = allUsers.reduce((s, u) => s + (u.balance || 0), 0);
  const taxableCount = allUsers.filter(u => u.role !== "ADMIN").length;
  const activeSalaries = Object.values(salaries).filter(s => s.status !== "deleted");
  const mySalaries = me ? Object.values(salaries).filter(s => {
    if (s.status === "deleted") return false;
    if (s.target === "ALL") return me.role !== "ADMIN";
    return s.target === myId;
  }) : [];
  const flappyRanking = [...allUsers].sort((a, b) => (b.flappyBest || 0) - (a.flappyBest || 0));
  const medal = i => i===0?"🥇":i===1?"🥈":i===2?"🥉":`#${i+1}`;
  const targetLabel = t => t === "ALL" ? "🌍 Todos os usuários" : (users[t]?.username || t);
  const nextPayIn = sal => {
    if (sal.status !== "active") return null;
    const ms = PERIODS[sal.period]?.ms || 86400000;
    const rem = ms - (Date.now() - (sal.lastPaid || 0));
    return rem > 0 ? fmtCountdown(rem) : "Em breve...";
  };

  // ── AUTH ──────────────────────────────────────────────────────────────────
  const handleAuth = async () => {
    setAuthErr("");
    const { username, password, avatar } = form;
    if (!username.trim() || !password.trim()) return setAuthErr("Preencha todos os campos.");
    if (authTab === "register") {
      const dup = allUsers.some(u => u.username.toLowerCase() === username.toLowerCase());
      if (dup) return setAuthErr("Nome de usuário já existe.");
      const id = gid();
      const isFirst = !Object.keys(users).length;
      const role = isFirst ? "ADMIN" : "USER";
      const txId = gid();
      const newUser = {
        id, username, password, avatar, role,
        balance: 100, createdAt: Date.now(), flappyBest: 0,
        transactions: {
          [txId]: { id: txId, type: "bonus", amount: 100, desc: "Bônus de boas-vindas 🎉", ts: Date.now() }
        }
      };
      await dbSet(`users/${id}`, newUser);
      localStorage.setItem("goonbank_uid", id);
      setMyId(id);
      notify(`Bem-vindo(a), ${username}! ${isFirst ? "👑 Você é o Admin!" : "Ganhou ₹100 de bônus!"}`);
    } else {
      const found = allUsers.find(u =>
        u.username.toLowerCase() === username.toLowerCase() && u.password === password
      );
      if (!found) return setAuthErr("Usuário ou senha incorretos.");
      localStorage.setItem("goonbank_uid", found.id);
      setMyId(found.id);
      notify(`Olá, ${found.username}! Bem-vindo(a) de volta.`);
    }
  };

  const handleLogout = () => {
    localStorage.removeItem("goonbank_uid");
    setMyId(null);
    setView("home");
  };

  // ── RECOVERY ──────────────────────────────────────────────────────────────
  const handleRecoverPassword = async () => {
    setRecoverErr(""); setRecoverOk("");
    if (!recoverUser.trim()) return setRecoverErr("Informe o nome de usuário.");
    if (!recoverNewPass.trim() || recoverNewPass.length < 4) return setRecoverErr("Nova senha deve ter pelo menos 4 caracteres.");
    if (recoverMaster.trim() !== MASTER_CODE) return setRecoverErr("Código mestre incorreto.");
    const target = allUsers.find(u => u.username.toLowerCase() === recoverUser.toLowerCase());
    if (!target) return setRecoverErr("Usuário não encontrado.");
    await dbUpdate(`users/${target.id}`, { password: recoverNewPass.trim() });
    setRecoverOk(`Senha de "${target.username}" redefinida!`);
    setRecoverUser(""); setRecoverNewPass(""); setRecoverMaster("");
  };

  // ── TAX ───────────────────────────────────────────────────────────────────
  const doRunTax = async (now) => {
    const admins = allUsers.filter(u => u.role === "ADMIN");
    if (!admins.length) return;
    let collected = 0;
    const updates = {};
    allUsers.forEach(u => {
      if (u.role === "ADMIN") return;
      const paid = Math.min(TAX_AMOUNT, u.balance || 0);
      collected += paid;
      const txId = gid();
      updates[`users/${u.id}/balance`] = (u.balance || 0) - paid;
      updates[`users/${u.id}/transactions/${txId}`] = { id:txId, type:"tax", amount:paid, desc:"Imposto Semanal 📋", ts:now };
    });
    const share = collected / admins.length;
    admins.forEach(a => {
      const txId = gid();
      updates[`users/${a.id}/balance`] = (a.balance || 0) + share;
      updates[`users/${a.id}/transactions/${txId}`] = { id:txId, type:"tax_recv", amount:share, desc:`Arrecadação fiscal (${taxableCount} usuários)`, ts:now };
    });
    updates["meta/lastTax"] = now;
    await update(ref(db), updates);
    notify(`📋 Imposto de ${SYM}${TAX_AMOUNT} cobrado!`, "warn");
    setTaxMsg({ type:"ok", text:`Cobrado! Total: ${SYM}${fmt(collected)}` });
  };

  // ── TRANSFER ──────────────────────────────────────────────────────────────
  const handleTransfer = async () => {
    setTxErr("");
    const amt = parseFloat(txAmtV.replace(",", "."));
    if (!txToV.trim())         return setTxErr("Informe o destinatário.");
    if (isNaN(amt) || amt<=0)  return setTxErr("Valor inválido.");
    if (amt > (me?.balance||0)) return setTxErr("Saldo insuficiente.");
    if (!txPassV)              return setTxErr("Digite sua senha.");
    if (txPassV !== me.password) return setTxErr("Senha incorreta.");
    const target = allUsers.find(u =>
      u.id === txToV.toUpperCase() || u.username.toLowerCase() === txToV.toLowerCase()
    );
    if (!target)            return setTxErr("Usuário não encontrado.");
    if (target.id === myId) return setTxErr("Não pode transferir para si mesmo.");
    const label = txLabelV.trim() || `Para ${target.username}`;
    const ts = Date.now(), tid = gid(), tid2 = gid();
    const updates = {};
    updates[`users/${myId}/balance`] = (me.balance || 0) - amt;
    updates[`users/${myId}/transactions/${tid}`] = { id:tid, type:"transfer_out", amount:amt, desc:label, ts };
    updates[`users/${target.id}/balance`] = (target.balance || 0) + amt;
    updates[`users/${target.id}/transactions/${tid2}`] = { id:tid2, type:"transfer_in", amount:amt, desc:`${label} (de ${me.username})`, ts };
    await update(ref(db), updates);
    setModal(null); setTxTo(""); setTxAmt(""); setTxLabel(""); setTxPass("");
    notify(`${SYM}${fmt(amt)} enviado para ${target.username}!`);
  };

  // ── WITHDRAW ──────────────────────────────────────────────────────────────
  const handleWithdraw = async () => {
    setWdErr("");
    const amt = parseFloat(wdAmt.replace(",", "."));
    if (isNaN(amt) || amt<=0) return setWdErr("Valor inválido.");
    if (amt > (me?.balance||0)) return setWdErr("Saldo insuficiente.");
    const admins = allUsers.filter(u => u.role === "ADMIN");
    if (!admins.length) return setWdErr("Nenhum administrador encontrado.");
    const share = amt / admins.length;
    const ts = Date.now();
    const updates = {};
    const tid = gid();
    updates[`users/${myId}/balance`] = (me.balance || 0) - amt;
    updates[`users/${myId}/transactions/${tid}`] = { id:tid, type:"withdraw", amount:amt, desc:"Saque 🏧", ts };
    admins.forEach(a => {
      const aid = gid();
      updates[`users/${a.id}/balance`] = (a.balance || 0) + share;
      updates[`users/${a.id}/transactions/${aid}`] = { id:aid, type:"withdraw_recv", amount:share, desc:`Saque de ${me.username} 🏧`, ts };
    });
    await update(ref(db), updates);
    setModal(null); setWdAmt("");
    notify(`Saque de ${SYM}${fmt(amt)} realizado!`);
  };

  // ── BONUS ─────────────────────────────────────────────────────────────────
  const handleBonus = async () => {
    setBonusMsg(null);
    const amt = parseFloat(bonusAmt.replace(",", "."));
    if (isNaN(amt) || amt<=0) return setBonusMsg({ type:"err", text:"Valor inválido." });
    const reason = bonusReason.trim() || "Bônus especial 🎁";
    const ts = Date.now();
    const updates = {};
    const targets = bonusTarget === "ALL"
      ? allUsers.filter(u => u.id !== myId)
      : allUsers.filter(u => u.username === bonusTarget);
    if (!targets.length) return setBonusMsg({ type:"err", text:"Nenhum destinatário." });
    targets.forEach(u => {
      const tid = gid();
      updates[`users/${u.id}/balance`] = (u.balance || 0) + amt;
      updates[`users/${u.id}/transactions/${tid}`] = { id:tid, type:"bonus", amount:amt, desc:reason, ts };
    });
    await update(ref(db), updates);
    notify(`🎁 ${SYM}${fmt(amt)} enviado para ${targets.length} usuário(s)!`);
    setBonusMsg({ type:"ok", text:`Bônus enviado para ${targets.length} usuário(s)!` });
    setBonusAmt(""); setBonusReason("");
  };

  // ── ROLE ──────────────────────────────────────────────────────────────────
  const changeRole = async (uid, newRole) => {
    setRoleMsg(null);
    if (uid === myId) return setRoleMsg({ type:"err", text:"Não pode mudar seu próprio cargo." });
    await dbUpdate(`users/${uid}`, { role: newRole });
    setRoleChanges(r => { const n={...r}; delete n[uid]; return n; });
    setRoleMsg({ type:"ok", text:`${users[uid]?.username} agora é ${ROLES[newRole].label}!` });
  };

  // ── ADMIN RESET PASSWORD ───────────────────────────────────────────────────
  const handleAdminResetPassword = async () => {
    setResetMsg(null);
    if (!resetTarget.trim()) return setResetMsg({ type:"err", text:"Informe o usuário." });
    if (!resetNewPass.trim() || resetNewPass.length < 4) return setResetMsg({ type:"err", text:"Senha deve ter pelo menos 4 caracteres." });
    const target = allUsers.find(u =>
      u.id === resetTarget.toUpperCase() || u.username.toLowerCase() === resetTarget.toLowerCase()
    );
    if (!target)            return setResetMsg({ type:"err", text:"Usuário não encontrado." });
    if (target.id === myId) return setResetMsg({ type:"err", text:"Use as configurações para mudar sua própria senha." });
    await dbUpdate(`users/${target.id}`, { password: resetNewPass.trim() });
    setResetMsg({ type:"ok", text:`Senha de "${target.username}" redefinida!` });
    setResetTarget(""); setResetNewPass("");
    notify(`🔑 Senha de ${target.username} redefinida.`, "warn");
  };

  // ── SALARY ────────────────────────────────────────────────────────────────
  const handleCreateSalary = async () => {
    setSalMsg(null);
    const amt = parseFloat(salAmt.replace(",", "."));
    if (!salName.trim())    return setSalMsg({ type:"err", text:"Nome obrigatório." });
    if (isNaN(amt)||amt<=0) return setSalMsg({ type:"err", text:"Valor inválido." });
    const id = gid();
    await dbSet(`salaries/${id}`, {
      id, name:salName.trim(), target:salTarget, amount:amt, period:salPeriod,
      status:"active", createdAt:Date.now(), createdBy:me.username,
      lastPaid:0, totalPaid:0, suspendReason:"", suspendedAt:null, suspendedBy:""
    });
    setSalName(""); setSalAmt(""); setSalTarget("ALL"); setSalPeriod("weekly");
    setSalMsg({ type:"ok", text:`Salário "${salName}" criado!` });
    notify(`💼 Salário criado!`);
  };

  const handleSuspendSalary = async () => {
    setActionMsg(null);
    if (!actionReason.trim()) return setActionMsg({ type:"err", text:"Motivo obrigatório." });
    await dbUpdate(`salaries/${modalData.id}`, {
      status:"suspended", suspendReason:actionReason.trim(),
      suspendedAt:Date.now(), suspendedBy:me.username
    });
    setModal(null); setActionReason(""); setModalData(null);
    notify(`⏸️ Salário suspenso.`, "warn");
  };

  const handleResumeSalary = async (id) => {
    await dbUpdate(`salaries/${id}`, { status:"active", suspendReason:"", suspendedAt:null, suspendedBy:"" });
    notify(`▶️ Salário reativado!`);
  };

  const handleDeleteSalary = async () => {
    setActionMsg(null);
    if (!actionReason.trim()) return setActionMsg({ type:"err", text:"Motivo obrigatório." });
    await dbUpdate(`salaries/${modalData.id}`, {
      status:"deleted", deleteReason:actionReason.trim(),
      deletedAt:Date.now(), deletedBy:me.username
    });
    setModal(null); setActionReason(""); setModalData(null);
    notify(`🗑️ Salário deletado.`, "warn");
  };

  // ── FLAPPY ────────────────────────────────────────────────────────────────
  const saveFlappyScore = async (score) => {
    if (!myId || !me) return;
    const best = Math.max(me.flappyBest || 0, score);
    if (best > (me.flappyBest || 0)) await dbUpdate(`users/${myId}`, { flappyBest: best });
  };

  const handleEgg = () => {
    const next = eggCount + 1; setEggCount(next);
    if (next >= 3) { setView("flappy"); setEggCount(0); }
    setTimeout(() => setEggCount(c => c > 0 ? c - 1 : 0), 1500);
  };

  // ── MY TX LIST (convert object to sorted array) ───────────────────────────
  const myTxList = me?.transactions
    ? Object.values(me.transactions).sort((a,b) => b.ts - a.ts)
    : [];

  // ─── RENDER ──────────────────────────────────────────────────────────────
  if (loading) return (
    <>
      <style>{css}</style>
      <div className="loading-screen">
        <div className="spin">🪙</div>
        <p>Conectando ao GoonBank...</p>
      </div>
    </>
  );

  return (
    <>
      <style>{css}</style>
      <div className="app">
        {notif && (
          <div className={`notif ${notif.type}`}>
            {notif.type==="success"?"✅":notif.type==="warn"?"⚠️":notif.type==="info"?"ℹ️":"❌"} {notif.msg}
          </div>
        )}

        {/* ── AUTH ── */}
        {!me ? (
          <div className="auth-wrap">
            <div className="auth-card">
              <div className="auth-logo">
                <div className="coin">🪙</div>
                <h1>Goon<span>Bank</span></h1>
                <p>// o banco da aura e do ego</p>
              </div>
              {!recoverTab ? (
                <>
                  <div className="tabs">
                    {["login","register"].map(t => (
                      <button key={t} className={`tab-btn ${authTab===t?"active":""}`}
                        onClick={() => { setAuthTab(t); setAuthErr(""); }}>
                        {t==="login"?"Entrar":"Criar Conta"}
                      </button>
                    ))}
                  </div>
                  {authErr && <div className="error-msg">{authErr}</div>}
                  {authTab==="register" && (
                    <>
                      <div className="field"><label>Avatar</label>
                        <div className="avatar-grid">
                          {AVATARS.map(a => (
                            <div key={a} className={`avatar-opt ${form.avatar===a?"sel":""}`}
                              onClick={() => setForm(f => ({...f, avatar:a}))}>{a}</div>
                          ))}
                        </div>
                      </div>
                      {!Object.keys(users).length && <div className="hint-box">👑 Primeiro usuário = Administrador!</div>}
                    </>
                  )}
                  <div className="field" style={{marginTop:12}}><label>Usuário</label>
                    <input value={form.username} onChange={e => setForm(f=>({...f,username:e.target.value}))}
                      placeholder="ex: goonzao123" onKeyDown={e=>e.key==="Enter"&&handleAuth()}/></div>
                  <div className="field"><label>Senha</label>
                    <input type="password" value={form.password} onChange={e=>setForm(f=>({...f,password:e.target.value}))}
                      placeholder="••••••••" onKeyDown={e=>e.key==="Enter"&&handleAuth()}/></div>
                  <button className="btn btn-primary" onClick={handleAuth}>
                    {authTab==="login"?"Entrar":"Criar conta"}
                  </button>
                  {authTab==="login" && (
                    <button style={{background:"transparent",border:"none",color:"var(--muted)",fontSize:".78rem",cursor:"pointer",marginTop:10,width:"100%",fontFamily:"'Syne',sans-serif"}}
                      onClick={() => { setRecoverTab(true); setRecoverErr(""); setRecoverOk(""); }}>
                      🔑 Esqueceu a senha?
                    </button>
                  )}
                </>
              ) : (
                <>
                  <div style={{marginBottom:16}}>
                    <div style={{fontSize:".82rem",fontWeight:700,marginBottom:4}}>🔑 Redefinir Senha</div>
                    <div style={{fontSize:".75rem",color:"var(--muted)"}}>Somente o Administrador possui o código mestre.</div>
                  </div>
                  {recoverErr && <div className="error-msg">{recoverErr}</div>}
                  {recoverOk  && <div className="ok-msg">{recoverOk}</div>}
                  <div className="field"><label>Nome de Usuário</label>
                    <input value={recoverUser} onChange={e=>setRecoverUser(e.target.value)} placeholder="ex: goonzao123"/></div>
                  <div className="field"><label>Nova Senha</label>
                    <input type="password" value={recoverNewPass} onChange={e=>setRecoverNewPass(e.target.value)} placeholder="Mínimo 4 caracteres"/></div>
                  <div className="field"><label>Código Mestre</label>
                    <input type="password" value={recoverMaster} onChange={e=>setRecoverMaster(e.target.value)} placeholder="••••••••••••••••"/></div>
                  <button className="btn btn-primary" onClick={handleRecoverPassword}>Redefinir Senha</button>
                  <button style={{background:"transparent",border:"none",color:"var(--muted)",fontSize:".78rem",cursor:"pointer",marginTop:10,width:"100%",fontFamily:"'Syne',sans-serif"}}
                    onClick={() => { setRecoverTab(false); setRecoverErr(""); setRecoverOk(""); }}>
                    ← Voltar ao login
                  </button>
                </>
              )}
            </div>
          </div>
        ) : (
          <>
            {/* DRAWER */}
            {drawerOpen && (
              <div className="drawer-backdrop" onClick={() => setDrawerOpen(false)}>
                <div className="drawer" onClick={e => e.stopPropagation()}>
                  <div className="drawer-header">
                    <div className="drawer-logo">Goon<span>Bank</span></div>
                    <div className="drawer-tagline">// o banco da aura e do ego</div>
                    <div className="drawer-user">
                      <span className="dav">{me.avatar}</span>
                      <div>
                        <div className="dun">{me.username} <span style={{color:ROLES[me.role]?.color,fontSize:".72rem"}}>{ROLES[me.role]?.icon}</span></div>
                        <div className="duid"><span className="online-dot"/>online • #{me.id}</div>
                      </div>
                    </div>
                  </div>
                  <div className="drawer-nav">
                    <div className="drawer-section">Menu Principal</div>
                    {[
                      {id:"home",    icon:"🏠", label:"Início"},
                      {id:"history", icon:"📋", label:"Extrato"},
                      {id:"users",   icon:"👥", label:"Usuários"},
                    ].map(item => (
                      <button key={item.id} className={`drawer-item ${view===item.id?"active":""}`}
                        onClick={() => { setView(item.id); setDrawerOpen(false); }}>
                        <span className="di-icon">{item.icon}</span>
                        <span className="di-label">{item.label}</span>
                        {view===item.id && <span className="di-badge">atual</span>}
                      </button>
                    ))}
                    {isStaff && (
                      <>
                        <div className="drawer-section">Staff</div>
                        <button className={`drawer-item ${view==="salaries"?"active":""}`}
                          onClick={() => { setView("salaries"); setDrawerOpen(false); }}>
                          <span className="di-icon">💼</span>
                          <span className="di-label">Salários</span>
                          {activeSalaries.filter(s=>s.status==="active").length > 0 &&
                            <span className="di-badge">{activeSalaries.filter(s=>s.status==="active").length}</span>}
                        </button>
                        <button className={`drawer-item ${view==="admin"?"active":""}`}
                          onClick={() => { setView("admin"); setDrawerOpen(false); }}>
                          <span className="di-icon">👑</span>
                          <span className="di-label">Admin</span>
                        </button>
                      </>
                    )}
                    {view === "flappy" && (
                      <button className="drawer-item active" onClick={() => setDrawerOpen(false)}>
                        <span className="di-icon">🦇</span>
                        <span className="di-label">Flappy Goon</span>
                        <span className="di-badge">secreto</span>
                      </button>
                    )}
                  </div>
                  <div className="drawer-footer">
                    <button className="drawer-logout" onClick={() => { handleLogout(); setDrawerOpen(false); }}>
                      <span style={{fontSize:"1.1rem"}}>🚪</span> Sair da conta
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* TOPBAR */}
            <div className="topbar">
              <button className={`hamburger ${drawerOpen?"open":""}`} onClick={() => setDrawerOpen(o=>!o)}>
                <span className="ham-line"/><span className="ham-line"/><span className="ham-line"/>
              </button>
              <div className="topbar-logo">Goon<span>Bank</span></div>
              <div className="topbar-right">
                <div className="user-badge">
                  <span className="av">{me.avatar}</span>
                  <div>
                    <div className="un">{me.username} <span style={{color:ROLES[me.role]?.color,fontSize:".72rem"}}>{ROLES[me.role]?.icon}</span></div>
                    <div className="uid"><span className="online-dot"/>#{me.id}</div>
                  </div>
                </div>
              </div>
            </div>

            <div className="main">

              {/* HOME */}
              {view==="home" && (<>
                <div className="balance-card">
                  <div className="lbl">saldo disponível</div>
                  <div className="amt"><span className="cur">{SYM}</span>{fmt(me.balance)}</div>
                  <div className="acct">Conta #{me.id} • GoonBank S.A. • {ROLES[me.role]?.icon} {ROLES[me.role]?.label}</div>
                  <div className="bal-actions">
                    <button className="btn btn-sm btn-goon" onClick={() => { setModal("transfer"); setTxErr(""); setTxTo(""); setTxAmt(""); setTxLabel(""); setTxPass(""); }}>📤 Transferir</button>
                    <button className="btn btn-sm btn-outline" onClick={() => { setModal("withdraw"); setWdErr(""); setWdAmt(""); }}>🏧 Sacar</button>
                  </div>
                </div>
                {me.role !== "ADMIN" && (
                  <div className="tax-alert">
                    <span className="ti">📋</span>
                    <div><div className="tt">Imposto Semanal — {SYM}{fmt(TAX_AMOUNT)}</div><div className="ts">Cobrado automaticamente todo fim de semana</div></div>
                    <div className="tax-cd">{fmtCountdown(countdown)}</div>
                  </div>
                )}
                {mySalaries.length > 0 && (
                  <div className="panel">
                    <h3>💼 Meus Salários</h3>
                    {mySalaries.map(sal => (
                      <div key={sal.id} className={`my-sal-card ${sal.status==="suspended"?"sus":""}`}>
                        <span style={{fontSize:"1.5rem"}}>💼</span>
                        <div style={{flex:1}}>
                          <div className="msc-name">{sal.name}</div>
                          <div className="msc-meta">{PERIODS[sal.period]?.label} • {sal.status==="suspended"?"⏸️ Suspenso":"Próximo: "+nextPayIn(sal)}</div>
                          {sal.status==="suspended" && <div style={{fontSize:".7rem",color:"#f59e0b",marginTop:2}}>Motivo: {sal.suspendReason}</div>}
                        </div>
                        <div className="msc-amt">{SYM}{fmt(sal.amount)}</div>
                      </div>
                    ))}
                  </div>
                )}
                <div className="grid3">
                  <div className="mstat"><div className="ml">Entradas</div><div className="mv" style={{color:"var(--green)"}}>{SYM}{fmt(myTxList.filter(t=>["transfer_in","bonus","tax_recv","salary"].includes(t.type)).reduce((s,t)=>s+t.amount,0))}</div></div>
                  <div className="mstat"><div className="ml">Saídas</div><div className="mv" style={{color:"var(--red)"}}>{SYM}{fmt(myTxList.filter(t=>["transfer_out","withdraw","tax"].includes(t.type)).reduce((s,t)=>s+t.amount,0))}</div></div>
                  <div className="mstat"><div className="ml">Transações</div><div className="mv">{myTxList.length}</div></div>
                </div>
                <div className="panel">
                  <h3>⚡ Últimas Transações</h3>
                  {!myTxList.length ? <div className="empty"><div className="ie">💸</div>Nenhuma transação ainda.</div> : (
                    <div className="tx-list">
                      {myTxList.slice(0,6).map(tx => { const i=txInfo(tx.type); return (
                        <div key={tx.id} className="tx-item">
                          <div className="tx-icon">{i.icon}</div>
                          <div className="tx-info"><div className="tx-title">{tx.desc}</div><div className="tx-sub">{i.label} • {timeAgo(tx.ts)}</div></div>
                          <div className={`tx-amt ${i.sign==="+"?"pos":"neg"}`}>{i.sign}{SYM}{fmt(tx.amount)}</div>
                        </div>
                      ); })}
                    </div>
                  )}
                </div>
              </>)}

              {/* HISTORY */}
              {view==="history" && (
                <div className="panel">
                  <h3>📋 Extrato Completo</h3>
                  {!myTxList.length ? <div className="empty"><div className="ie">📭</div>Nenhuma transação.</div> : (
                    <div className="tx-list">
                      {myTxList.map(tx => { const i=txInfo(tx.type); return (
                        <div key={tx.id} className="tx-item">
                          <div className="tx-icon">{i.icon}</div>
                          <div className="tx-info"><div className="tx-title">{tx.desc}</div><div className="tx-sub">{i.label} • {timeAgo(tx.ts)} • #{tx.id}</div></div>
                          <div className={`tx-amt ${i.sign==="+"?"pos":"neg"}`}>{i.sign}{SYM}{fmt(tx.amount)}</div>
                        </div>
                      ); })}
                    </div>
                  )}
                </div>
              )}

              {/* USERS */}
              {view==="users" && (
                <div className="panel">
                  <h3>👥 Usuários do Banco <span style={{marginLeft:"auto",fontSize:".75rem",fontWeight:400,color:"var(--muted)"}}>{allUsers.length} cadastrados</span></h3>
                  <div className="users-list">
                    {[...allUsers].sort((a,b)=>b.balance-a.balance).map(u => (
                      <div key={u.id} className={`user-row ${u.id!==myId?"click":""}`}
                        onClick={() => { if(u.id!==myId){ setModal("transfer"); setTxTo(u.username); setTxErr(""); setTxAmt(""); setTxLabel(""); setTxPass(""); }}}>
                        <span style={{fontSize:"1.25rem"}}>{u.avatar}</span>
                        <div style={{flex:1}}>
                          <div style={{display:"flex",alignItems:"center",gap:6,flexWrap:"wrap"}}>
                            <span className="uname">{u.username}</span>
                            <span className="rpill" style={rStyle(u.role)}>{ROLES[u.role]?.icon} {ROLES[u.role]?.label}</span>
                            {u.id===myId && <span style={{fontSize:".7rem",color:"var(--muted)"}}>(você)</span>}
                          </div>
                          <div className="uid2">#{u.id} • desde {new Date(u.createdAt).toLocaleDateString("pt-BR")}</div>
                        </div>
                        <span className="ubal">{SYM}{fmt(u.balance)}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* SALARIES */}
              {view==="salaries" && isStaff && (<>
                <div style={{display:"flex",alignItems:"center",gap:10,marginBottom:20}}>
                  <h2 style={{fontSize:"1.15rem",fontWeight:800}}>💼 Gerenciar Salários</h2>
                  <span className="rpill" style={rStyle(me.role)}>{ROLES[me.role]?.icon} {ROLES[me.role]?.label}</span>
                </div>
                <div className="panel">
                  <h3>➕ Criar Novo Salário</h3>
                  <div className="grid2" style={{marginBottom:0}}>
                    <div className="field"><label>Nome</label><input value={salName} onChange={e=>setSalName(e.target.value)} placeholder='ex: "Salário Básico"'/></div>
                    <div className="field"><label>Valor ({SYM})</label><input type="number" value={salAmt} onChange={e=>setSalAmt(e.target.value)} placeholder="0,00" min="0" step="0.01"/></div>
                    <div className="field"><label>Período</label>
                      <select value={salPeriod} onChange={e=>setSalPeriod(e.target.value)}>
                        {Object.entries(PERIODS).map(([k,v])=><option key={k} value={k}>{v.label}</option>)}
                      </select>
                    </div>
                    <div className="field"><label>Destinatário</label>
                      <select value={salTarget} onChange={e=>setSalTarget(e.target.value)}>
                        <option value="ALL">🌍 Todos (exceto admins)</option>
                        {allUsers.filter(u=>u.role!=="ADMIN").map(u=><option key={u.id} value={u.id}>{u.avatar} {u.username}</option>)}
                      </select>
                    </div>
                  </div>
                  {salMsg && <div className={salMsg.type==="ok"?"ok-msg":"error-msg"} style={{marginBottom:10}}>{salMsg.text}</div>}
                  <button className="btn btn-salary" onClick={handleCreateSalary}>💼 Criar Salário</button>
                </div>
                <div className="panel">
                  <h3>📋 Salários Registrados <span style={{marginLeft:"auto",fontSize:".75rem",fontWeight:400,color:"var(--muted)"}}>{activeSalaries.length} registros</span></h3>
                  {!activeSalaries.length ? <div className="empty"><div className="ie">💼</div>Nenhum salário criado.</div> : (
                    activeSalaries.map(sal => (
                      <div key={sal.id} className={`salary-card ${sal.status}`}>
                        <div className="sal-header">
                          <span className="sal-icon">💼</span>
                          <div className="sal-info">
                            <div className="sal-name">{sal.name}</div>
                            <div className="sal-meta">{PERIODS[sal.period]?.label} • Criado por {sal.createdBy} • {timeAgo(sal.createdAt)}</div>
                          </div>
                          <div className="sal-amount">{SYM}{fmt(sal.amount)}</div>
                        </div>
                        <div className="sal-target-row">
                          <span>👤</span><strong style={{color:"var(--text)"}}>{targetLabel(sal.target)}</strong>
                          <span className={`sal-status ${sal.status}`}>{sal.status==="active"?"● Ativo":"⏸ Suspenso"}</span>
                        </div>
                        {sal.status==="suspended" && <div className="sal-suspend-reason">⚠️ Suspenso por {sal.suspendedBy}: "{sal.suspendReason}"</div>}
                        <div className="sal-footer">
                          <span style={{fontSize:".7rem",color:"var(--muted)"}}>Total pago: {SYM}{fmt(sal.totalPaid||0)}</span>
                          {sal.status==="active" && <span className="sal-next">Próximo: {nextPayIn(sal)}</span>}
                          <div style={{display:"flex",gap:6,marginLeft:"auto"}}>
                            {sal.status==="active"
                              ? <button className="btn btn-xs btn-suspend" onClick={()=>{setModal("suspendSalary");setModalData(sal);setActionReason("");setActionMsg(null);}}>⏸ Suspender</button>
                              : <button className="btn btn-xs btn-primary" style={{width:"auto"}} onClick={()=>handleResumeSalary(sal.id)}>▶ Reativar</button>}
                            <button className="btn btn-xs btn-danger" onClick={()=>{setModal("deleteSalary");setModalData(sal);setActionReason("");setActionMsg(null);}}>🗑</button>
                          </div>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </>)}

              {/* ADMIN */}
              {view==="admin" && isStaff && (<>
                <div className="grid3">
                  <div className="mstat"><div className="ml">Circulação</div><div className="mv" style={{color:"var(--accent3)"}}>{SYM}{fmt(totalCirc)}</div></div>
                  <div className="mstat"><div className="ml">Usuários</div><div className="mv">{allUsers.length}</div></div>
                  <div className="mstat"><div className="ml">Transações</div><div className="mv">{allUsers.reduce((s,u)=>s+Object.keys(u.transactions||{}).length,0)}</div></div>
                </div>
                {isAdmin && (<div className="panel">
                  <h3>📋 Impostos</h3>
                  <div className="grid2" style={{marginBottom:14}}>
                    <div className="mstat"><div className="ml">Taxa semanal</div><div className="mv" style={{color:"var(--yellow)"}}>{SYM}{fmt(TAX_AMOUNT)}/usuário</div></div>
                    <div className="mstat"><div className="ml">Próxima</div><div className="mv" style={{fontSize:"1.1rem",color:"#fbbf24"}}>{fmtCountdown(countdown)}</div></div>
                    <div className="mstat"><div className="ml">Esperado</div><div className="mv" style={{color:"var(--green)"}}>{SYM}{fmt(taxableCount*TAX_AMOUNT)}</div></div>
                    <div className="mstat"><div className="ml">Isentos</div><div className="mv">{allUsers.filter(u=>u.role==="ADMIN").length}</div></div>
                  </div>
                  {taxMsg && <div className={taxMsg.type==="ok"?"ok-msg":"error-msg"} style={{marginBottom:12}}>{taxMsg.text}</div>}
                  <button className="btn btn-warn" onClick={()=>doRunTax(Date.now())}>⚡ Cobrar Imposto Agora</button>
                </div>)}
                {isAdmin && (<div className="panel">
                  <h3>🎁 Criar Bônus</h3>
                  <div className="field"><label>Destinatário</label>
                    <select value={bonusTarget} onChange={e=>setBonusTarget(e.target.value)}>
                      <option value="ALL">🌍 Todos os usuários</option>
                      {allUsers.map(u=><option key={u.id} value={u.username}>{u.avatar} {u.username}</option>)}
                    </select>
                  </div>
                  <div className="field"><label>Valor ({SYM})</label><input type="number" value={bonusAmt} onChange={e=>setBonusAmt(e.target.value)} placeholder="0,00" min="0" step="0.01"/></div>
                  <div className="field"><label>Motivo</label><input value={bonusReason} onChange={e=>setBonusReason(e.target.value)} placeholder="ex: Bônus de aniversário!"/></div>
                  {bonusMsg && <div className={bonusMsg.type==="ok"?"ok-msg":"error-msg"}>{bonusMsg.text}</div>}
                  <button className="btn btn-bonus" onClick={handleBonus}>🎁 Distribuir Bônus</button>
                </div>)}
                {isAdmin && (<div className="panel">
                  <h3>🔑 Redefinir Senha de Usuário</h3>
                  <div style={{fontSize:".8rem",color:"var(--muted)",marginBottom:14}}>A senha antiga deixa de funcionar imediatamente.</div>
                  <div className="grid2" style={{marginBottom:0}}>
                    <div className="field"><label>Usuário ou ID</label><input value={resetTarget} onChange={e=>setResetTarget(e.target.value)} placeholder="ex: goonzao123"/></div>
                    <div className="field"><label>Nova Senha</label><input type="password" value={resetNewPass} onChange={e=>setResetNewPass(e.target.value)} placeholder="Mín. 4 caracteres"/></div>
                  </div>
                  {resetMsg && <div className={resetMsg.type==="ok"?"ok-msg":"error-msg"} style={{marginBottom:10}}>{resetMsg.text}</div>}
                  <button className="btn btn-warn" onClick={handleAdminResetPassword}>🔑 Redefinir Senha</button>
                </div>)}
                {isAdmin && (<div className="panel">
                  <h3>🛡️ Gerenciar Cargos</h3>
                  {roleMsg && <div className={roleMsg.type==="ok"?"ok-msg":"error-msg"} style={{marginBottom:12}}>{roleMsg.text}</div>}
                  {allUsers.map(u => (
                    <div key={u.id} className="admin-row">
                      <span style={{fontSize:"1.25rem"}}>{u.avatar}</span>
                      <div className="ar-info">
                        <div className="ar-name">{u.username}{u.id===myId&&<span style={{color:"var(--muted)",fontSize:".72rem",fontWeight:400}}> (você)</span>}</div>
                        <div className="ar-sub">#{u.id} • {SYM}{fmt(u.balance)}</div>
                      </div>
                      <div className="ar-acts">
                        <select value={roleChanges[u.id]??u.role} onChange={e=>setRoleChanges(r=>({...r,[u.id]:e.target.value}))}>
                          {Object.entries(ROLES).map(([k,v])=><option key={k} value={k}>{v.icon} {v.label}</option>)}
                        </select>
                        <button className="btn btn-xs btn-primary" style={{width:"auto"}}
                          disabled={!roleChanges[u.id]||roleChanges[u.id]===u.role||u.id===myId}
                          onClick={()=>changeRole(u.id,roleChanges[u.id])}>Salvar</button>
                      </div>
                    </div>
                  ))}
                </div>)}
              </>)}

              {/* FLAPPY */}
              {view==="flappy" && (<>
                <div style={{display:"flex",alignItems:"center",gap:10,marginBottom:20}}>
                  <h2 style={{fontSize:"1.15rem",fontWeight:800}}>🦇 Flappy Goon</h2>
                  <button className="btn btn-sm btn-outline" style={{marginLeft:"auto"}} onClick={()=>setView("home")}>← Voltar</button>
                </div>
                <div className="flappy-wrap">
                  <FlappyGame onScore={saveFlappyScore}/>
                  <div className="flappy-side">
                    <div className="panel" style={{marginBottom:16,textAlign:"center"}}>
                      <h3 style={{justifyContent:"center",marginBottom:10}}>🏅 Seu Recorde</h3>
                      <div style={{fontSize:"2.8rem",fontWeight:800,color:"var(--accent3)",fontFamily:"JetBrains Mono,monospace"}}>{me.flappyBest||0}</div>
                      <div style={{fontSize:".74rem",color:"var(--muted)",marginTop:4}}>pontos</div>
                    </div>
                    <div className="panel">
                      <h3 style={{marginBottom:14}}>🏆 Ranking Global</h3>
                      {flappyRanking.map((u,i) => (
                        <div key={u.id} className="rank-row" style={{background:u.id===myId?"#22c55e0a":undefined,borderColor:u.id===myId?"#22c55e44":undefined}}>
                          <span className="rank-pos" style={{color:i===0?"#facc15":i===1?"#d1d5db":i===2?"#cd7c2f":"var(--muted)"}}>{medal(i)}</span>
                          <span style={{fontSize:"1.1rem"}}>{u.avatar}</span>
                          <div style={{flex:1,minWidth:0}}>
                            <div style={{fontSize:".84rem",fontWeight:700,overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap"}}>{u.username}{u.id===myId&&<span style={{color:"var(--muted)",fontWeight:400,fontSize:".7rem"}}> (você)</span>}</div>
                            <span className="rpill" style={rStyle(u.role)}>{ROLES[u.role]?.icon} {ROLES[u.role]?.label}</span>
                          </div>
                          <span className="rank-score">{u.flappyBest||0}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              </>)}

            </div>

            {/* TICKER */}
            <div className="ticker">
              <div className="ticker-inner">
                <span className="titem">GOON/BRL <span className="gv">{SYM}1 = R$0,47</span> ▲2.3%</span>
                <span className="titem">GOON/USD <span className="gv">{SYM}1 = $0,09</span> ▲1.8%</span>
                <span className="titem">GOON/EUR <span className="gv">{SYM}1 = €0,08</span> ▼0.4%</span>
                <span className="titem">SALÁRIOS ATIVOS <span className="gv">{activeSalaries.filter(s=>s.status==="active").length}</span></span>
                <span className="titem">CIRCULAÇÃO <span className="gv">{SYM}{fmt(totalCirc)}</span></span>
                <span className="titem">IMPOSTO EM <span className="gv">{fmtCountdown(countdown)}</span></span>
                <span className="titem">🦇 TOP FLAPPY <span className="gv">{flappyRanking[0]?.username||"—"} ({flappyRanking[0]?.flappyBest||0} pts)</span></span>
              </div>
            </div>

            {/* FOOTER */}
            <div className="footer-bar">
              <span className="ver-tag">GoonBank <span className="vc">v{VERSION}</span> — Firebase Edition</span>
              <button className="egg-btn" onClick={handleEgg} title="...">🦇</button>
            </div>
          </>
        )}

        {/* MODAL: TRANSFER */}
        {modal==="transfer" && (
          <div className="overlay" onClick={()=>setModal(null)}>
            <div className="modal" onClick={e=>e.stopPropagation()}>
              <h3>📤 Nova Transferência</h3>
              {txErr && <div className="error-msg">{txErr}</div>}
              <div className="field"><label>Destinatário (usuário ou ID)</label><input value={txToV} onChange={e=>setTxTo(e.target.value)} placeholder="ex: goonzao123 ou ABC12345"/></div>
              <div className="field"><label>Valor ({SYM})</label><input type="number" value={txAmtV} onChange={e=>setTxAmt(e.target.value)} placeholder="0,00" min="0" step="0.01"/></div>
              <div className="modal-divider"/>
              <div className="modal-section">🏷️ Identificação</div>
              <div className="field"><label>Nome / Descrição (opcional)</label><input value={txLabelV} onChange={e=>setTxLabel(e.target.value)} placeholder='ex: "Aluguel", "Empréstimo"'/><div className="field-hint">Aparece no extrato de ambos.</div></div>
              <div className="modal-divider"/>
              <div className="modal-section">🔒 Confirmação de Segurança</div>
              <div className="field"><label>Sua Senha</label><input type="password" value={txPassV} onChange={e=>setTxPass(e.target.value)} placeholder="Digite sua senha para autorizar"/></div>
              <div className="modal-acts">
                <button className="btn btn-outline" onClick={()=>setModal(null)}>Cancelar</button>
                <button className="btn btn-goon" onClick={handleTransfer}>✅ Confirmar</button>
              </div>
            </div>
          </div>
        )}

        {/* MODAL: WITHDRAW */}
        {modal==="withdraw" && (
          <div className="overlay" onClick={()=>setModal(null)}>
            <div className="modal" onClick={e=>e.stopPropagation()}>
              <h3>🏧 Sacar Goons</h3>
              {wdErr && <div className="error-msg">{wdErr}</div>}
              <div className="field"><label>Valor ({SYM})</label><input type="number" value={wdAmt} onChange={e=>setWdAmt(e.target.value)} placeholder="0,00" min="0" step="0.01"/></div>
              <div className="modal-acts">
                <button className="btn btn-outline" onClick={()=>setModal(null)}>Cancelar</button>
                <button className="btn btn-danger" onClick={handleWithdraw}>Sacar</button>
              </div>
            </div>
          </div>
        )}

        {/* MODAL: SUSPEND SALARY */}
        {modal==="suspendSalary" && modalData && (
          <div className="overlay" onClick={()=>setModal(null)}>
            <div className="modal" onClick={e=>e.stopPropagation()}>
              <h3>⏸️ Suspender Salário</h3>
              <div className="confirm-box">Suspendendo <strong>"{modalData.name}"</strong> de <strong>{SYM}{fmt(modalData.amount)}</strong> para <strong>{targetLabel(modalData.target)}</strong>.<br/><br/>Pagamentos pausados até reativação.</div>
              {actionMsg && <div className={actionMsg.type==="ok"?"ok-msg":"error-msg"}>{actionMsg.text}</div>}
              <div className="field"><label>Motivo (obrigatório)</label><textarea value={actionReason} onChange={e=>setActionReason(e.target.value)} placeholder="ex: Revisão orçamentária..." rows={3}/></div>
              <div className="modal-acts">
                <button className="btn btn-outline" onClick={()=>setModal(null)}>Cancelar</button>
                <button className="btn btn-suspend" onClick={handleSuspendSalary}>⏸️ Suspender</button>
              </div>
            </div>
          </div>
        )}

        {/* MODAL: DELETE SALARY */}
        {modal==="deleteSalary" && modalData && (
          <div className="overlay" onClick={()=>setModal(null)}>
            <div className="modal" onClick={e=>e.stopPropagation()}>
              <h3>🗑️ Deletar Salário</h3>
              <div className="confirm-box"><strong>Ação permanente.</strong> Deletando <strong>"{modalData.name}"</strong>. Não pode ser desfeito.</div>
              {actionMsg && <div className={actionMsg.type==="ok"?"ok-msg":"error-msg"}>{actionMsg.text}</div>}
              <div className="field"><label>Motivo (obrigatório)</label><textarea value={actionReason} onChange={e=>setActionReason(e.target.value)} placeholder="ex: Cargo encerrado..." rows={3}/></div>
              <div className="modal-acts">
                <button className="btn btn-outline" onClick={()=>setModal(null)}>Cancelar</button>
                <button className="btn btn-danger" onClick={handleDeleteSalary}>🗑️ Deletar</button>
              </div>
            </div>
          </div>
        )}

      </div>
    </>
  );
}
