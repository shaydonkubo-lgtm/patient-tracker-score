import { useState, useEffect } from 'react';
import Head from 'next/head';

const RULES = {
  'SAM WC':  { days: 36, device: 'SAM', payer: 'Work Comp' },
  'SAM VA':  { days: 30, device: 'SAM', payer: 'VA' },
  'VT WC':   { days: 30, device: 'Vascutherm', payer: 'Work Comp' },
  'VT VA':   { days: 30, device: 'Vascutherm', payer: 'VA' },
  'VT CASH': { days: 14, device: 'Vascutherm', payer: 'Cash Pay' },
  'VT':      { days: 14, device: 'Vascutherm', payer: 'Cash Pay' },
  'SAM':     { days: 30, device: 'SAM', payer: 'Unknown' },
};

function parseCard(title) {
  const up = title.toUpperCase();
  const dateMatch = title.match(/\b(\d{1,2}[\/\-]\d{1,2}[\/\-]\d{2,4})\b/);
  let startDate = null;
  if (dateMatch) {
    const parts = dateMatch[1].split(/[\/\-]/);
    let y = parseInt(parts[2]), m = parseInt(parts[0]) - 1, d = parseInt(parts[1]);
    if (y < 100) y += 2000;
    startDate = new Date(y, m, d);
    if (isNaN(startDate.getTime())) startDate = null;
  }
  const isSX = /\bSX\b/i.test(title);
  let rule = null, ruleKey = null;
  if (/SAM\s*WC/i.test(up))       { rule = RULES['SAM WC'];  ruleKey = 'SAM WC'; }
  else if (/SAM\s*VA/i.test(up))  { rule = RULES['SAM VA'];  ruleKey = 'SAM VA'; }
  else if (/VT\s*WC/i.test(up))   { rule = RULES['VT WC'];   ruleKey = 'VT WC'; }
  else if (/VT\s*VA/i.test(up))   { rule = RULES['VT VA'];   ruleKey = 'VT VA'; }
  else if (/VT\s*CASH/i.test(up)) { rule = RULES['VT CASH']; ruleKey = 'VT Cash'; }
  else if (/\bVT\b/i.test(up))    { rule = RULES['VT'];      ruleKey = 'VT (Cash)'; }
  else if (/\bSAM\b/i.test(up))   { rule = RULES['SAM'];     ruleKey = 'SAM'; }
  return { startDate, isSX, rule, ruleKey };
}

function nextMonday(date) {
  const d = new Date(date);
  const day = d.getDay();
  const diff = day === 1 ? 7 : (8 - day) % 7 || 7;
  d.setDate(d.getDate() + diff);
  return d;
}

function addDays(date, n) { const d = new Date(date); d.setDate(d.getDate() + n); return d; }
function daysDiff(a, b) { return Math.round((a - b) / 86400000); }
function fmt(date) { return date.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' }); }

function processCards(cards) {
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const pickupOverdue = [], pickupSoon = [], callsThisWeek = [], extensionCalls = [], active = [], noDate = [], noDevice = [];
  cards.forEach(card => {
    const { startDate, isSX, rule, ruleKey } = parseCard(card.name);
    if (!rule) { noDevice.push(card.name); return; }
    if (!startDate) { noDate.push({ name: card.name, ruleKey }); return; }
    const callDate = nextMonday(startDate);
    const pickupDate = addDays(startDate, rule.days);
    const daysElapsed = daysDiff(today, startDate);
    const daysLeft = rule.days - daysElapsed;
    const callDiff = daysDiff(callDate, today);
    const pickupDiff = daysDiff(pickupDate, today);
    const extCallDate = nextMonday(addDays(pickupDate, -17));
    const extCallDiff = daysDiff(extCallDate, today);
    const item = { name: card.name, device: rule.device, payer: rule.payer, ruleKey, startDate, callDate, pickupDate, daysElapsed, daysLeft, isSX, callDiff, pickupDiff, extCallDate, extCallDiff };
    if (pickupDiff < 0) pickupOverdue.push(item);
    else if (pickupDiff <= 5) pickupSoon.push(item);
    else {
      if (extCallDiff >= 0 && extCallDiff <= 7) extensionCalls.push(item);
      if (callDiff >= 0 && callDiff <= 7) callsThisWeek.push(item);
      if (daysLeft > 0) active.push(item);
    }
  });
  pickupOverdue.sort((a, b) => a.pickupDiff - b.pickupDiff);
  pickupSoon.sort((a, b) => a.pickupDiff - b.pickupDiff);
  callsThisWeek.sort((a, b) => a.callDiff - b.callDiff);
  extensionCalls.sort((a, b) => a.extCallDiff - b.extCallDiff);
  active.sort((a, b) => a.daysLeft - b.daysLeft);
  return { pickupOverdue, pickupSoon, callsThisWeek, extensionCalls, active, noDate, noDevice };
}

const STORAGE_KEY = 'pt_creds';

export default function Home() {
  const [apiKey, setApiKey] = useState('');
  const [token, setToken] = useState('');
  const [boardId, setBoardId] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [data, setData] = useState(null);
  const [lastFetched, setLastFetched] = useState(null);
  const [expandedSections, setExpandedSections] = useState({});

  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
      if (saved.apiKey) { setApiKey(saved.apiKey); setToken(saved.token); setBoardId(saved.boardId); }
    } catch {}
  }, []);

  function getBoardId(input) {
    const match = input.match(/trello\.com\/b\/([^\/]+)/);
    return match ? match[1] : input.trim();
  }

  async function fetchBoard() {
    if (!apiKey || !token || !boardId) { setError('Please fill in all fields.'); return; }
    setLoading(true); setError('');
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ apiKey, token, boardId }));
      const res = await fetch('/api/trello', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ apiKey, token, boardId: getBoardId(boardId) })
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Unknown error');
      setData({ ...processCards(json.cards), boardName: json.boardName });
      setLastFetched(new Date());
      setExpandedSections({ pickupOverdue: true, pickupSoon: true, callsThisWeek: true, extensionCalls: true });
    } catch (e) { setError(e.message); }
    finally { setLoading(false); }
  }

  function toggleSection(key) { setExpandedSections(s => ({ ...s, [key]: !s[key] })); }

  const today = new Date();
  const dateLabel = today.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' });

  return (
    <>
      <Head>
        <title>Patient Tracker</title>
        <meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1" />
        <meta name="apple-mobile-web-app-capable" content="yes" />
        <meta name="apple-mobile-web-app-title" content="Patient Tracker" />
        <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=DM+Mono:wght@400;500&family=DM+Sans:wght@300;400;500;600&display=swap" />
      </Head>
      <style>{`*,*::before,*::after{box-sizing:border-box;margin:0;padding:0}:root{--bg:#0c0e14;--surface:#13151e;--surface2:#1a1d28;--border:rgba(255,255,255,0.06);--border2:rgba(255,255,255,0.12);--text:#e8ecf5;--muted:#6b7088;--accent:#4f8ef7;--danger:#f75c5c;--warning:#f7a94f;--success:#4fcf8e;--purple:#a97ef5;--sans:'DM Sans',sans-serif;--mono:'DM Mono',monospace}html,body{background:var(--bg);color:var(--text);font-family:var(--sans);font-size:15px;min-height:100vh;-webkit-font-smoothing:antialiased}input{font-family:var(--mono);font-size:13px;background:var(--bg);border:1px solid var(--border2);border-radius:8px;padding:11px 14px;color:var(--text);width:100%;outline:none;transition:border-color 0.15s}input:focus{border-color:var(--accent)}input::placeholder{color:var(--muted)}button{font-family:var(--sans);cursor:pointer;border:none}@keyframes spin{to{transform:rotate(360deg)}}`}</style>

      <div style={{borderBottom:'1px solid var(--border)',padding:'14px 20px',display:'flex',alignItems:'center',gap:10,position:'sticky',top:0,background:'var(--bg)',zIndex:10}}>
        <div style={{width:30,height:30,background:'var(--accent)',borderRadius:8,display:'flex',alignItems:'center',justifyContent:'center',flexShrink:0}}>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="white"><path d="M19 3H5c-1.1 0-2 .9-2 2v14c0 1.1.9 2 2 2h14c1.1 0 2-.9 2-2V5c0-1.1-.9-2-2-2zm-7 3c1.93 0 3.5 1.57 3.5 3.5S13.93 13 12 13s-3.5-1.57-3.5-3.5S10.07 6 12 6zm7 13H5v-.23c0-.62.28-1.2.76-1.58C7.47 15.82 9.64 15 12 15s4.53.82 6.24 2.19c.48.38.76.97.76 1.58V19z"/></svg>
        </div>
        <div style={{flex:1}}>
          <div style={{fontSize:15,fontWeight:600}}>Patient Tracker</div>
          <div style={{fontSize:11,color:'var(--muted)',fontFamily:'var(--mono)'}}>{dateLabel}</div>
        </div>
        {data && <button onClick={fetchBoard} style={{background:'var(--surface2)',border:'1px solid var(--border2)',borderRadius:8,color:'var(--muted)',padding:'7px 12px',fontSize:12}}>↻ Refresh</button>}
      </div>

      <div style={{padding:'20px 16px',maxWidth:640,margin:'0 auto'}}>
        {!data && !loading && (
          <div style={{background:'var(--surface)',border:'1px solid var(--border)',borderRadius:14,padding:'22px 18px',marginBottom:20}}>
            <div style={{fontSize:16,fontWeight:600,marginBottom:5}}>Connect your board</div>
            <div style={{fontSize:13,color:'var(--muted)',marginBottom:20,lineHeight:1.6}}>Your credentials are saved locally on your device.</div>
            {[['API Key','text',apiKey,setApiKey,'e9dd6cb9...'],['Token','password',token,setToken,'ATTA...'],['Board URL','text',boardId,setBoardId,'https://trello.com/b/...']].map(([label,type,val,setter,ph]) => (
              <div key={label} style={{marginBottom:14}}>
                <label style={{display:'block',fontSize:11,color:'var(--muted)',fontFamily:'var(--mono)',textTransform:'uppercase',letterSpacing:'0.06em',marginBottom:7}}>{label}</label>
                <input type={type} value={val} onChange={e=>setter(e.target.value)} placeholder={ph} />
              </div>
            ))}
            <button onClick={fetchBoard} style={{background:'var(--accent)',color:'white',borderRadius:10,padding:'13px 0',width:'100%',fontSize:15,fontWeight:600}}>Generate Monday List</button>
            {error && <div style={{marginTop:14,padding:'10px 14px',background:'rgba(247,92,92,0.1)',border:'1px solid rgba(247,92,92,0.2)',borderRadius:8,fontSize:13,color:'var(--danger)'}}>{error}</div>}
          </div>
        )}

        {loading && (
          <div style={{textAlign:'center',padding:'60px 0'}}>
            <div style={{width:36,height:36,border:'2px solid var(--border2)',borderTopColor:'var(--accent)',borderRadius:'50%',animation:'spin 0.8s linear infinite',margin:'0 auto 16px'}}/>
            <div style={{fontSize:13,color:'var(--muted)'}}>Reading your board...</div>
          </div>
        )}

        {data && !loading && (
          <>
            <div style={{display:'grid',gridTemplateColumns:'1fr 1fr',gap:10,marginBottom:16}}>
              {[
                {label:'Overdue Pick-ups',value:data.pickupOverdue.length,color:'var(--danger)'},
                {label:'Pick-ups This Week',value:data.pickupSoon.length,color:'var(--warning)'},
                {label:'Follow-up Calls',value:data.callsThisWeek.length,color:'var(--accent)'},
                {label:'Extension Reminders',value:data.extensionCalls.length,color:'var(--purple)'},
              ].map(s => (
                <div key={s.label} style={{background:'var(--surface)',border:'1px solid var(--border)',borderRadius:12,padding:'14px 16px'}}>
                  <div style={{fontSize:11,color:'var(--muted)',marginBottom:8,display:'flex',alignItems:'center',gap:6}}>
                    <span style={{width:6,height:6,borderRadius:'50%',background:s.color,display:'inline-block'}}/>
                    {s.label}
                  </div>
                  <div style={{fontSize:28,fontWeight:300,letterSpacing:'-0.03em',color:s.value>0?s.color:'var(--muted)'}}>{s.value}</div>
                </div>
              ))}
            </div>

            <div style={{background:'var(--surface)',border:'1px solid var(--border)',borderRadius:12,padding:'12px 16px',marginBottom:16,display:'flex',alignItems:'center',justifyContent:'space-between'}}>
              <span style={{fontSize:13,color:'var(--muted)'}}>Active rentals</span>
              <span style={{fontSize:20,fontWeight:400,color:'var(--success)'}}>{data.active.length}</span>
            </div>

            {[
              {key:'pickupOverdue',emoji:'🔴',title:'Overdue — Schedule Pick-Up',items:data.pickupOverdue,badgeColor:'rgba(247,92,92,0.15)',badgeText:'var(--danger)',badge:i=>`${Math.abs(i.pickupDiff)}d overdue`},
              {key:'pickupSoon',emoji:'🟡',title:'Pick-Up Due This Week',items:data.pickupSoon,badgeColor:'rgba(247,169,79,0.15)',badgeText:'var(--warning)',badge:i=>`Due ${fmt(i.pickupDate)}`},
              {key:'callsThisWeek',emoji:'📞',title:'Follow-Up Calls This Week',items:data.callsThisWeek,badgeColor:'rgba(79,142,247,0.15)',badgeText:'var(--accent)',badge:i=>`Call ${fmt(i.callDate)}`},
              {key:'extensionCalls',emoji:'🔔',title:'Extension Reminder Calls',items:data.extensionCalls,badgeColor:'rgba(169,126,245,0.15)',badgeText:'var(--purple)',badge:i=>`Call ${fmt(i.extCallDate)}`},
              {key:'active',emoji:'✅',title:'All Active Rentals',items:data.active,badgeColor:'rgba(79,207,142,0.15)',badgeText:'var(--success)',badge:i=>`${i.daysLeft}d left`},
            ].map(section => section.items.length > 0 && (
              <div key={section.key} style={{marginBottom:12}}>
                <button onClick={()=>toggleSection(section.key)} style={{width:'100%',background:'var(--surface)',border:'1px solid var(--border)',borderRadius:expandedSections[section.key]?'12px 12px 0 0':'12px',padding:'13px 16px',display:'flex',alignItems:'center',gap:8,color:'var(--text)'}}>
                  <span>{section.emoji}</span>
                  <span style={{flex:1,textAlign:'left',fontSize:14,fontWeight:500}}>{section.title}</span>
                  <span style={{fontSize:12,fontFamily:'var(--mono)',background:'var(--surface2)',border:'1px solid var(--border2)',borderRadius:5,padding:'2px 8px',color:'var(--muted)'}}>{section.items.length}</span>
                  <span style={{color:'var(--muted)',fontSize:11}}>{expandedSections[section.key]?'▲':'▼'}</span>
                </button>
                {expandedSections[section.key] && (
                  <div style={{background:'var(--surface)',border:'1px solid var(--border)',borderTop:'none',borderRadius:'0 0 12px 12px'}}>
                    {section.items.map((item,idx) => (
                      <div key={idx} style={{padding:'13px 16px',borderBottom:idx<section.items.length-1?'1px solid var(--border)':'none'}}>
                        <div style={{display:'flex',alignItems:'flex-start',justifyContent:'space-between',gap:10}}>
                          <div style={{flex:1,minWidth:0}}>
                            <div style={{fontSize:14,fontWeight:500,marginBottom:5,lineHeight:1.4}}>{item.name}</div>
                            <div style={{fontSize:11,color:'var(--muted)',fontFamily:'var(--mono)',display:'flex',flexWrap:'wrap',gap:'4px 10px'}}>
                              <span>{item.device}</span><span>{item.payer}</span>
                              <span>started {fmt(item.startDate)}{item.isSX?' · SX':''}</span>
                              <span>ends {fmt(item.pickupDate)}</span>
                            </div>
                          </div>
                          <span style={{flexShrink:0,fontSize:11,fontFamily:'var(--mono)',fontWeight:500,padding:'4px 10px',borderRadius:6,background:section.badgeColor,color:section.badgeText,whiteSpace:'nowrap'}}>{section.badge(item)}</span>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ))}

            {(data.noDate.length > 0 || data.noDevice.length > 0) && (
              <div style={{marginBottom:12}}>
                <button onClick={()=>toggleSection('review')} style={{width:'100%',background:'var(--surface)',border:'1px solid var(--border)',borderRadius:expandedSections['review']?'12px 12px 0 0':'12px',padding:'13px 16px',display:'flex',alignItems:'center',gap:8,color:'var(--text)'}}>
                  <span>⚠️</span>
                  <span style={{flex:1,textAlign:'left',fontSize:14,fontWeight:500}}>Cards Needing Review</span>
                  <span style={{fontSize:12,fontFamily:'var(--mono)',background:'var(--surface2)',border:'1px solid var(--border2)',borderRadius:5,padding:'2px 8px',color:'var(--muted)'}}>{data.noDate.length+data.noDevice.length}</span>
                  <span style={{color:'var(--muted)',fontSize:11}}>{expandedSections['review']?'▲':'▼'}</span>
                </button>
                {expandedSections['review'] && (
                  <div style={{background:'var(--surface)',border:'1px solid var(--border)',borderTop:'none',borderRadius:'0 0 12px 12px'}}>
                    {[...data.noDate.map(c=>({name:c.name,issue:'no date found'})),...data.noDevice.map(n=>({name:n,issue:'no device type'}))].map((item,idx,arr)=>(
                      <div key={idx} style={{padding:'12px 16px',borderBottom:idx<arr.length-1?'1px solid var(--border)':'none',display:'flex',justifyContent:'space-between',alignItems:'center',gap:10}}>
                        <div style={{fontSize:13,flex:1}}>{item.name}</div>
                        <span style={{fontSize:11,fontFamily:'var(--mono)',padding:'3px 8px',borderRadius:5,background:'var(--surface2)',color:'var(--muted)',whiteSpace:'nowrap'}}>{item.issue}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            <div style={{textAlign:'center',paddingTop:10,paddingBottom:30}}>
              <button onClick={()=>setData(null)} style={{background:'transparent',color:'var(--muted)',fontSize:12,padding:'8px 16px',border:'1px solid var(--border2)',borderRadius:8}}>← Change board</button>
              {lastFetched && <div style={{fontSize:11,color:'var(--muted)',fontFamily:'var(--mono)',marginTop:10}}>Updated {lastFetched.toLocaleTimeString()}</div>}
            </div>
          </>
        )}
      </div>
    </>
  );
}
