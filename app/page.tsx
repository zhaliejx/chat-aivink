"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowUp, Bot, ChevronDown, CircleUserRound, LogOut, Plus, Settings2, Shield, Sparkles } from "lucide-react";

type Message = { role: "user" | "assistant"; content: string };
type Me = { id: string; username: string; avatar: string | null; plan: string; credits: number; dailyCredits: number; requestsRemaining: number; isAdmin: boolean } | null;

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

  return <main className="shell">
    <aside className="sidebar">
      <a className="brand" href="/"><span className="brand-mark">a</span><span>AIVINK</span></a>
      <button className="new-chat" onClick={() => setMessages([])}><Plus size={17}/> New chat</button>
      <div className="side-bottom">
        {me ? <div className="account"><div className="avatar">{me.avatar ? <img src={me.avatar} alt=""/> : <CircleUserRound/>}</div><div className="account-info"><b>{me.username}</b><small>{me.plan} · {me.credits.toFixed(2)} credits</small></div><button title="Sign out" onClick={async()=>{await fetch("/api/auth/logout",{method:"POST"});setMe(null);setMessages([]);}}><LogOut size={16}/></button></div> : <a className="discord" href="/api/auth/discord">Continue with Discord</a>}
      </div>
    </aside>
    <section className="workspace">
      <header className="topbar"><span className="model-label"><Sparkles size={15}/> Aivink Agent <span className="muted">/</span> <span className="muted">Standard</span></span><div className="top-actions">{me && <span className="credit-pill">{me.credits.toFixed(2)} credits</span>}{me?.isAdmin && <button className="icon-button" title="Admin" onClick={openAdmin}><Shield size={17}/></button>}{me && <button className="icon-button" title="Account"><CircleUserRound size={18}/></button>}</div></header>
      {adminOpen ? <div className="admin-wrap"><div className="admin-head"><div><span className="eyebrow">CONTROL CENTER</span><h1>Administration</h1><p>Manage plans, allowances, and the agent's global behavior.</p></div><button className="secondary" onClick={()=>{setAdminOpen(false);location.hash="";}}>Back to chat</button></div>
        <div className="stats"><div><small>Registered users</small><b>{userCount.toLocaleString()}</b></div><div><small>Successful requests</small><b>{requestCount.toLocaleString()}</b></div><div><small>Daily reset</small><b>00:00 PHT</b></div></div>
        <div className="admin-grid"><section className="panel"><h2>Plans & allowances</h2><p className="muted">Daily credits reset at midnight Philippine Time. 1 credit represents 50 requests.</p>{plans.map(p=><div className="plan-row" key={p.id}><div><b>{p.name}</b><small>{p.description || "No description"} · {p.active ? "Active" : "Inactive"}</small></div><strong>{p.dailyCredits} credits/day</strong><button className="secondary" onClick={()=>{setEditingPlanId(p.id);setPlanName(p.name);setPlanCredits(String(p.dailyCredits));}}>Edit</button></div>)}<div className="plan-create"><input value={planName} onChange={e=>setPlanName(e.target.value)} aria-label="Plan name" placeholder="Plan name"/><input value={planCredits} onChange={e=>setPlanCredits(e.target.value)} aria-label="Daily credits" type="number" min="0"/><button className="primary" onClick={savePlan}>{editingPlanId ? "Save changes" : "Add plan"}</button></div></section>
        <section className="panel"><h2>Global system prompt</h2><p className="muted">This instruction is prepended to every agent conversation.</p><textarea value={prompt} onChange={e=>setPrompt(e.target.value)} rows={12}/><button className="primary" onClick={savePrompt}>Save system prompt</button></section></div>{notice && <p className="notice">{notice}</p>}
      </div> : <div className="chat-area">{messages.length === 0 ? <div className="welcome"><div className="welcome-icon"><Bot size={25}/></div><span className="eyebrow">YOUR AI WORKSPACE</span><h1>What can I help you<br/><em>work through?</em></h1><p>Think, create, research, and build with Aivink.</p><div className="suggestions"><button onClick={()=>setInput("Help me plan and structure a new project.")}>Plan a project <span>↗</span></button><button onClick={()=>setInput("Explain a complex topic clearly, step by step.")}>Learn something <span>↗</span></button><button onClick={()=>setInput("Help me debug and improve this code.")}>Write or debug code <span>↗</span></button></div></div> : <div className="messages">{messages.map((m,i)=><article className={m.role} key={i}><div className="message-role">{m.role==="user" ? "YOU" : "AIVINK"}</div><div className="message-content">{m.content || (busy ? "Thinking…" : "")}</div></article>)}<div ref={endRef}/></div>}
      <div className="composer-wrap">{!me && <p className="signin-hint">Sign in with Discord to start chatting.</p>}<div className="composer"><textarea value={input} onChange={e=>setInput(e.target.value)} onKeyDown={e=>{if(e.key==="Enter"&&!e.shiftKey){e.preventDefault();send();}}} placeholder={me ? "Ask Aivink anything…" : "Sign in to begin"} disabled={!me || busy} rows={1}/><button className="send" onClick={send} disabled={!me || busy || !input.trim()}><ArrowUp size={18}/></button></div><small className="disclaimer">Aivink can make mistakes. Verify important information.</small></div></div>}
    </section>
  </main>;
}
