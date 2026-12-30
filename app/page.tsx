"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  ArrowUp, Bot, Check, ChevronDown, CircleHelp, CircleUserRound, Command,
  Compass, LogOut, MessageSquarePlus, Plus, Settings2, ShieldCheck, Sparkles,
  WandSparkles, X
} from "lucide-react";

type Message = { role: "user" | "assistant"; content: string };
type Me = { id: string; username: string; avatar: string | null; plan: string; credits: number; dailyCredits: number; requestsRemaining: number; isAdmin: boolean } | null;

const starters = [
  { icon: Compass, title: "Explore an idea", prompt: "Help me explore and develop an idea." },
  { icon: WandSparkles, title: "Create something", prompt: "Help me create something thoughtful and original." },
  { icon: Command, title: "Build with code", prompt: "Help me plan, write, or debug some code." },
];

export default function Home() {
  const [me, setMe] = useState<Me>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [adminOpen, setAdminOpen] = useState(false);
  const [plans, setPlans] = useState<any[]>([]);
  const [prompt, setPrompt] = useState("");
  const [notice, setNotice] = useState("");
  const [planName, setPlanName] = useState("Pro");
  const [planCredits, setPlanCredits] = useState("50");
  const [editingPlanId, setEditingPlanId] = useState<string | null>(null);
  const [userCount, setUserCount] = useState(0);
  const [requestCount, setRequestCount] = useState(0);
  const endRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  const refresh = useCallback(async () => {
    const r = await fetch("/api/me", { cache: "no-store" });
    const d = await r.json();
    setMe(d.user);
  }, []);

  useEffect(() => { refresh(); }, [refresh]);
  const loadAdmin = useCallback(async () => {
    const r = await fetch("/api/admin", { cache: "no-store" });
    const d = await r.json();
    if (!r.ok) { setNotice(d.error || "Admin access denied."); return; }
    setPlans(d.plans); setPrompt(d.systemPrompt); setUserCount(d.users); setRequestCount(d.requests); setNotice("");
  }, []);
  useEffect(() => {
    const sync = () => {
      const open = location.hash === "#admin";
      setAdminOpen(open);
      if (open) loadAdmin();
    };
    sync(); window.addEventListener("hashchange", sync);
    return () => window.removeEventListener("hashchange", sync);
  }, [loadAdmin]);
  useEffect(() => { endRef.current?.scrollIntoView({ behavior: "smooth" }); }, [messages]);

  const openAdmin = () => {
    setAdminOpen(true);
    if (location.hash !== "#admin") location.hash = "admin";
    else loadAdmin();
  };
  const send = async () => {
    const text = input.trim();
    if (!text || busy || !me) return;
    const next = [...messages, { role: "user" as const, content: text }];
    setMessages([...next, { role: "assistant", content: "" }]); setInput(""); setBusy(true);
    try {
      const response = await fetch("/api/chat", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ messages: next }) });
      if (!response.ok || !response.body) {
        const error = await response.json().catch(() => ({ error: "Request failed." }));
        setMessages([...next, { role: "assistant", content: error.error || "Something went wrong." }]);
      } else {
        const reader = response.body.getReader(); const decoder = new TextDecoder(); let buffer = ""; let answer = "";
        while (true) {
          const { value, done } = await reader.read(); if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split("\n"); buffer = lines.pop() || "";
          for (const line of lines) if (line.startsWith("data: ") && line !== "data: [DONE]") {
            try { const data = JSON.parse(line.slice(6)); answer += data.choices?.[0]?.delta?.content || ""; } catch {}
          }
          setMessages([...next, { role: "assistant", content: answer }]);
        }
      }
    } catch { setMessages([...next, { role: "assistant", content: "Unable to reach Aivink. Please try again." }]); }
    finally { setBusy(false); refresh(); }
  };
  const savePrompt = async () => {
    const r = await fetch("/api/admin", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "prompt", value: prompt }) });
    setNotice(r.ok ? "System prompt saved." : "Could not save system prompt.");
  };
  const savePlan = async () => {
    const r = await fetch("/api/admin", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "save-plan", id: editingPlanId, name: planName, dailyCredits: Number(planCredits) }) });
    const d = await r.json();
    if (r.ok) { setEditingPlanId(null); setPlanName("Pro"); setPlanCredits("50"); await loadAdmin(); setNotice(editingPlanId ? "Plan updated." : "Plan created."); }
    else setNotice(d.error || "Could not save plan.");
  };

  return <main className="app-shell">
    <aside className="sidebar">
      <a className="brand" href="/" aria-label="Aivink home"><span className="brand-symbol">a</span><span className="brand-name">aivink</span></a>
      <button className="new-chat" onClick={() => { setMessages([]); setInput(""); inputRef.current?.focus(); }}><MessageSquarePlus size={17}/> <span>New chat</span><span className="shortcut">⌘ K</span></button>
      <div className="sidebar-section"><span className="sidebar-label">WORKSPACE</span><button className="side-link active"><MessageSquarePlus size={16}/> Chat</button></div>
      <div className="sidebar-spacer"/>
      <div className="sidebar-foot">
        <a className="side-link" href="https://aivink.xyz" target="_blank" rel="noreferrer"><CircleHelp size={16}/> Help & about</a>
        {me ? <div className="account-card">
          <div className="avatar">{me.avatar ? <img src={me.avatar} alt=""/> : <CircleUserRound size={18}/>}</div>
          <div className="account-info"><b>{me.username}</b><small>{me.plan} plan</small></div>
          <button className="quiet-icon" title="Sign out" onClick={async()=>{await fetch("/api/auth/logout",{method:"POST"});setMe(null);setMessages([]);}}><LogOut size={16}/></button>
        </div> : <a className="discord-button" href="/api/auth/discord">Continue with Discord</a>}
      </div>
    </aside>

    <section className="main-panel">
      <header className="topbar">
        <div className="topbar-left"><span className="mobile-brand">aivink</span><span className="workspace-title">AI workspace</span><span className="topbar-divider">/</span><button className="model-select">Aivink Agent <ChevronDown size={14}/></button></div>
        <div className="top-actions">
          {me && <div className="credit-balance"><span className="credit-dot"/><b>{me.credits.toFixed(2)}</b><span>credits</span></div>}
          {me?.isAdmin && <button className="quiet-icon" title="Administration" onClick={openAdmin}><ShieldCheck size={18}/></button>}
          {!me && <a className="top-signin" href="/api/auth/discord">Sign in <ArrowUp size={14}/></a>}
        </div>
      </header>

      {adminOpen ? <div className="admin-wrap">
        <div className="admin-head"><div><span className="eyebrow">AIVINK / ADMIN</span><h1>Control center</h1><p>Manage access, usage allowances, and agent behavior.</p></div><button className="secondary" onClick={()=>{setAdminOpen(false);location.hash="";}}> <X size={15}/> Close</button></div>
        <div className="stats"><div><small>Registered users</small><b>{userCount.toLocaleString()}</b></div><div><small>Successful requests</small><b>{requestCount.toLocaleString()}</b></div><div><small>Daily reset</small><b>00:00 PHT</b></div></div>
        <div className="admin-grid">
          <section className="panel"><div className="panel-heading"><div><h2>Plans & allowances</h2><p>Daily credits reset at midnight Philippine Time. 1 credit = 50 requests.</p></div><Settings2 size={18}/></div>
            {plans.map(p=><div className="plan-row" key={p.id}><div><b>{p.name}</b><small>{p.description || "No description"} · {p.active ? "Active" : "Inactive"}</small></div><strong>{p.dailyCredits} credits/day</strong><button className="secondary" onClick={()=>{setEditingPlanId(p.id);setPlanName(p.name);setPlanCredits(String(p.dailyCredits));}}>Edit</button></div>)}
            <div className="plan-create"><input value={planName} onChange={e=>setPlanName(e.target.value)} aria-label="Plan name" placeholder="Plan name"/><input value={planCredits} onChange={e=>setPlanCredits(e.target.value)} aria-label="Daily credits" type="number" min="0"/><button className="primary" onClick={savePlan}>{editingPlanId ? "Save changes" : "Add plan"}</button></div>
          </section>
          <section className="panel"><div className="panel-heading"><div><h2>Global system prompt</h2><p>Prepended to every agent conversation.</p></div><Bot size={18}/></div><textarea value={prompt} onChange={e=>setPrompt(e.target.value)} rows={12}/><button className="primary" onClick={savePrompt}><Check size={15}/> Save changes</button></section>
        </div>{notice && <p className="notice">{notice}</p>}
      </div> : <div className="chat-layout">
        {messages.length === 0 ? <div className="welcome">
          <div className="welcome-kicker"><span className="live-indicator"/> ONE GATEWAY. ENDLESS INTELLIGENCE.</div>
          <h1>Make room for<br/><span>what’s possible.</span></h1>
          <p className="welcome-copy">Your AI workspace for thinking, creating, and getting things done.</p>
          <div className="starter-grid">{starters.map(({icon: Icon,title,prompt})=><button className="starter-card" key={title} onClick={()=>{setInput(prompt);inputRef.current?.focus();}}><span className="starter-icon"><Icon size={18}/></span><span>{title}</span><ArrowUp size={14} className="starter-arrow"/></button>)}</div>
        </div> : <div className="messages">{messages.map((m,i)=><article className={`message ${m.role}`} key={i}><div className="message-avatar">{m.role==="user" ? (me?.avatar ? <img src={me.avatar} alt=""/> : <CircleUserRound size={17}/>) : <span className="assistant-mark">a</span>}</div><div className="message-body"><div className="message-name">{m.role==="user" ? me?.username || "You" : "Aivink"}</div><div className="message-content">{m.content || (busy ? "Thinking…" : "")}</div></div></article>)}<div ref={endRef}/></div>}
        <div className="composer-area">
          {!me && <div className="signin-note">Sign in with Discord to start using your AI workspace.</div>}
          <div className="composer"><textarea ref={inputRef} value={input} onChange={e=>setInput(e.target.value)} onKeyDown={e=>{if(e.key==="Enter"&&!e.shiftKey){e.preventDefault();send();}}} placeholder={me ? "Message Aivink…" : "Sign in to start a conversation"} disabled={!me || busy} rows={1}/><div className="composer-bottom"><span className="composer-hint">AI can make mistakes. Check important details.</span><button className="send-button" onClick={send} disabled={!me || busy || !input.trim()} aria-label="Send message"><ArrowUp size={18}/></button></div></div>
          <div className="composer-foot"><span>Powered by Aivink</span><span>Enter to send <kbd>↵</kbd></span></div>
        </div>
      </div>}
    </section>
  </main>;
}
