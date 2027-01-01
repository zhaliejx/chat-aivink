"use client";

import { createElement, useCallback, useEffect, useRef, useState } from "react";
import {
  ArrowUp, Bot, Check, ChevronDown, CircleHelp, CircleUserRound, Command,
  FolderKanban, FolderPlus, LogOut, MessageSquarePlus, Plus, Settings2,
  ShieldCheck, Sparkles, Trash2, WandSparkles, X, SlidersHorizontal,
  Layers3, Palette, Search, ToggleLeft, ToggleRight, Pencil, ArrowLeft, Menu, Copy, Paperclip
} from "lucide-react";

type Message = { role: "user" | "assistant"; content: string; reasoning?: string };
type Me = { id: string; username: string; avatar: string | null; plan: string; credits: number; dailyCredits: number; requestsRemaining: number; isAdmin: boolean } | null;
type Category = { id: string; name: string; color: string };
type Project = { id: string; title: string; description: string; categoryId: string | null; category: Category | null; updatedAt: string; _count?: { messages: number } };
type Skill = { id: string; name: string; description: string; instructions: string; enabled: boolean };
type Conversation = { id: string; title: string; projectId: string | null; updatedAt: string; messageCount: number };
type Preferences = { theme: string; accent: string; enterToSend: boolean; compactMode: boolean; showSuggestions: boolean };

const defaults: Preferences = { theme: "dark", accent: "green", enterToSend: true, compactMode: false, showSuggestions: true };
const starters = [
  { icon: Sparkles, title: "Explore an idea", prompt: "Help me explore and develop an idea." },
  { icon: WandSparkles, title: "Create something", prompt: "Help me create something thoughtful and original." },
  { icon: Command, title: "Build with code", prompt: "Help me plan, write, or debug some code." }
];


function InlineMarkdown({ text }: { text: string }) {
  const parts = text.split(/(`[^`]*`|\*\*[^*]+\*\*|__[^_]+__|\*[^*]+\*|_[^_]+_|\[[^\]]+\]\([^)]+\))/g);
  return <>{parts.map((part, i) => {
    if (part.startsWith("`") && part.endsWith("`")) return <code className="md-inline-code" key={i}>{part.slice(1,-1)}</code>;
    if ((part.startsWith("**") && part.endsWith("**")) || (part.startsWith("__") && part.endsWith("__"))) return <strong key={i}>{part.slice(2,-2)}</strong>;
    if ((part.startsWith("*") && part.endsWith("*")) || (part.startsWith("_") && part.endsWith("_"))) return <em key={i}>{part.slice(1,-1)}</em>;
    const link = part.match(/^\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)$/);
    const localLink = part.match(/^\[([^\]]+)\]\((\/(?!\/)[^\s)]*)\)$/);
    if (link) return <a key={i} href={link[2]} target="_blank" rel="noreferrer">{link[1]}</a>;
    if (localLink) return <a key={i} href={localLink[2]}>{localLink[1]}</a>;
    return <span key={i}>{part}</span>;
  })}</>;
}

function MarkdownContent({ content }: { content: string }) {
  const [copied, setCopied] = useState(-1);
  const lines = content.replace(/\r\n?/g,"\n").split("\n");
  const blocks: ReturnType<typeof createElement>[] = [];
  let i = 0;
  const copy = async (value: string, index: number) => {
    try { await navigator.clipboard.writeText(value); setCopied(index); window.setTimeout(() => setCopied(-1), 1400); } catch {}
  };
  while (i < lines.length) {
    const line = lines[i];
    if (/^\s*```/.test(line) || /^\s*~~~/.test(line)) {
      const marker = line.trim().slice(0,3); const language = line.trim().slice(3).trim();
      const start = i++; const code: string[] = [];
      while (i < lines.length && !lines[i].trimStart().startsWith(marker)) code.push(lines[i++]);
      if (i < lines.length) i++;
      blocks.push(<div className="md-code-wrap" key={"code"+start}><div className="md-code-head"><span>{language || "Code"}</span><button type="button" onClick={() => copy(code.join("\n"), start)}><Copy size={13}/>{copied===start?"Copied":"Copy code"}</button></div><pre><code>{code.join("\n")}</code></pre></div>);
      continue;
    }
    if (!line.trim()) { i++; continue; }
    if (i+1 < lines.length && line.includes("|") && /^\s*\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)+\|?\s*$/.test(lines[i+1])) {
      const parseRow = (s:string) => s.trim().replace(/^\|/,"").replace(/\|$/,"").split("|").map(v=>v.trim());
      const headers=parseRow(line); i+=2; const rows:string[][]=[];
      while(i<lines.length && lines[i].includes("|") && lines[i].trim()) rows.push(parseRow(lines[i++]));
      blocks.push(<div className="md-table-scroll" key={"table"+i}><table className="md-table"><thead><tr>{headers.map((h,j)=><th key={j}><InlineMarkdown text={h}/></th>)}</tr></thead><tbody>{rows.map((r,j)=><tr key={j}>{headers.map((_,k)=><td key={k}><InlineMarkdown text={r[k]||""}/></td>)}</tr>)}</tbody></table></div>);
      continue;
    }
    const heading=line.match(/^(#{1,6})\s+(.+)$/);
    if (heading) { const level=heading[1].length; blocks.push(createElement(("h"+level) as "h1"|"h2"|"h3"|"h4"|"h5"|"h6", { className:"md-heading", key:"h"+i }, <InlineMarkdown text={heading[2]}/>)); i++; continue; }
    if (/^\s*([-*_])\1\1+\s*$/.test(line)) { blocks.push(<hr className="md-rule" key={"hr"+i}/>); i++; continue; }
    if (/^>\s?/.test(line)) { const quote:string[]=[]; while(i<lines.length && /^>\s?/.test(lines[i])) quote.push(lines[i++].replace(/^>\s?/,"")); blocks.push(<blockquote className="md-quote" key={"q"+i}><InlineMarkdown text={quote.join("\n")}/></blockquote>); continue; }
    if (/^\s*[-*+]\s+/.test(line) || /^\s*\d+[.)]\s+/.test(line)) {
      const ordered=/^\s*\d+[.)]\s+/.test(line); const items: string[]=[];
      while(i<lines.length && (ordered?/^\s*\d+[.)]\s+/:/^\s*[-*+]\s+/).test(lines[i])) items.push(lines[i++].replace(ordered?/^\s*\d+[.)]\s+/:/^\s*[-*+]\s+/,""));
      const List=ordered?"ol":"ul"; blocks.push(<List className="md-list" key={"list"+i}>{items.map((v,j)=><li key={j}><InlineMarkdown text={v}/></li>)}</List>); continue;
    }
    const paragraph=[line]; i++;
    while(i<lines.length && lines[i].trim() && !/^\s*(```|~~~|#{1,6}\s|>|[-*+]\s|\d+[.)]\s)/.test(lines[i]) && !(i+1<lines.length && lines[i].includes("|") && /^\s*\|?\s*:?-{3,}/.test(lines[i+1]))) paragraph.push(lines[i++]);
    blocks.push(<p className="md-paragraph" key={"p"+i}><InlineMarkdown text={paragraph.join("\n")}/></p>);
  }
  return <div className="markdown-content">{blocks}</div>;
}

export default function Home() {
  const [me, setMe] = useState<Me>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [adminOpen, setAdminOpen] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [view, setView] = useState<"chat" | "projects" | "skills" | "settings">("chat");
  const [categories, setCategories] = useState<Category[]>([]);
  const [projects, setProjects] = useState<Project[]>([]);
  const [skills, setSkills] = useState<Skill[]>([]);
  const [preferences, setPreferences] = useState<Preferences>(defaults);
  const [selectedProject, setSelectedProject] = useState<Project | null>(null);
  const [categoryFilter, setCategoryFilter] = useState("all");
  const [projectTitle, setProjectTitle] = useState("");
  const [projectDescription, setProjectDescription] = useState("");
  const [projectCategory, setProjectCategory] = useState("");
  const [categoryName, setCategoryName] = useState("");
  const [categoryColor, setCategoryColor] = useState("#35e6b8");
  const [skillName, setSkillName] = useState("");
  const [skillDescription, setSkillDescription] = useState("");
  const [skillInstructions, setSkillInstructions] = useState("");
  const [skillSearch, setSkillSearch] = useState("");
  const [showProjectForm, setShowProjectForm] = useState(false);
  const [showCategoryForm, setShowCategoryForm] = useState(false);
  const [showSkillForm, setShowSkillForm] = useState(false);
  const [notice, setNotice] = useState("");
  const [plans, setPlans] = useState<any[]>([]);
  const [prompt, setPrompt] = useState("");
  const [planName, setPlanName] = useState("Pro");
  const [planCredits, setPlanCredits] = useState("50");
  const [planSandboxConcurrency, setPlanSandboxConcurrency] = useState("0");
  const [editingPlanId, setEditingPlanId] = useState<string | null>(null);
  const [userCount, setUserCount] = useState(0);
  const [adminUsers, setAdminUsers] = useState<any[]>([]);
  const [userPlanSearch, setUserPlanSearch] = useState("");
  const [userSearchBusy, setUserSearchBusy] = useState(false);
  const [modelAccessSearch, setModelAccessSearch] = useState("");
  const [expandedPlanModels, setExpandedPlanModels] = useState<Record<string, boolean>>({});
  const [requestCount, setRequestCount] = useState(0);
  const [modelCatalog, setModelCatalog] = useState<string[]>([]);
  const [modelCatalogText, setModelCatalogText] = useState("");
  const [providers, setProviders] = useState<Array<{id:string;name:string;baseUrl:string;models:string[];active:boolean}>>([]);
  const [providerName, setProviderName] = useState("");
  const [providerBaseUrl, setProviderBaseUrl] = useState("https://api.openai.com/v1");
  const [providerApiKey, setProviderApiKey] = useState("");
  const [providerBusy, setProviderBusy] = useState(false);
  const [availableModels, setAvailableModels] = useState<string[]>([]);
  const [modelOptions, setModelOptions] = useState<Array<{id:string;name:string;provider:string}>>([]);
  const [selectedModel, setSelectedModel] = useState("");
  const [modelMenuOpen, setModelMenuOpen] = useState(false);
  const [chatId, setChatId] = useState("");
  const [streamStatus, setStreamStatus] = useState("");
  const [fileSidebarOpen,setFileSidebarOpen]=useState(true);
  const [chatFiles,setChatFiles]=useState<Array<{path:string;bytes:number;type:string}>>([]);
  const [chatHistory,setChatHistory]=useState<Conversation[]>([]);
  const [attachments,setAttachments]=useState<File[]>([]);
  const fileInputRef=useRef<HTMLInputElement>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  const refresh = useCallback(async () => {
    const r = await fetch("/api/me", { cache: "no-store" });
    const d = await r.json();
    setMe(d.user);
  }, []);
  const loadWorkspace = useCallback(async () => {
    const r = await fetch("/api/workspace", { cache: "no-store" });
    if (!r.ok) return;
    const d = await r.json();
    setCategories(d.categories || []); setProjects(d.projects || []); setSkills(d.skills || []);
  }, []);
  const loadSettings = useCallback(async () => {
    const r = await fetch("/api/settings", { cache: "no-store" });
    if (r.ok) { const d = await r.json(); setPreferences({ ...defaults, ...d.settings }); }
  }, []);

  useEffect(() => { refresh(); }, [refresh]);
  const loadHistory = useCallback(async () => { const r=await fetch("/api/history",{cache:"no-store"}); if(r.ok){const d=await r.json();setChatHistory(d.conversations||[]);} },[]);
  const openConversation = async (id:string) => { const r=await fetch("/api/history/"+encodeURIComponent(id),{cache:"no-store"}); if(!r.ok){setNotice("Could not load this conversation.");return;} const d=await r.json();setChatId(id);setMessages(d.messages||[]);if(d.model)setSelectedModel(d.model);setAttachments([]);setSelectedProject(null);setChatFiles([]);setFileSidebarOpen(false);go("chat");refreshChatFiles(id); };
  const deleteConversation = async (id:string) => { const r=await fetch("/api/history?id="+encodeURIComponent(id),{method:"DELETE"}); if(r.ok){setChatHistory(v=>v.filter(c=>c.id!==id));if(chatId===id){setChatId("");setMessages([]);}} };
  useEffect(() => { if (me) { loadWorkspace(); loadSettings(); loadHistory(); fetch("/api/models",{cache:"no-store"}).then(r=>r.ok?r.json():null).then(d=>{if(d){setAvailableModels(d.models||[]);setModelOptions(d.modelOptions|| (d.models||[]).map((id:string)=>({id,name:id,provider:""})));setSelectedModel(current => current && (d.models||[]).includes(current) ? current : (d.defaultModel || d.models?.[0] || ""));}}); } else { setAvailableModels([]); setModelOptions([]); setSelectedModel(""); setModelMenuOpen(false); } }, [me, loadWorkspace, loadSettings]);
  useEffect(() => { endRef.current?.scrollIntoView({ behavior: "smooth" }); }, [messages]);
  const loadAdmin = useCallback(async () => {
    const r = await fetch("/api/admin", { cache: "no-store" });
    const d = await r.json();
    if (!r.ok) { setNotice(d.error || "Admin access denied."); return; }
    setPlans(d.plans); setPrompt(d.systemPrompt); setUserCount(d.users); setRequestCount(d.requests); setModelCatalog(d.models || []); setModelCatalogText((d.models || []).join("\n")); setProviders(d.providers || []); setNotice("");
  }, []);
  useEffect(() => {
    const query = userPlanSearch.trim();
    if (!query) { setAdminUsers([]); setUserSearchBusy(false); return; }
    let active = true;
    setUserSearchBusy(true);
    const timer = window.setTimeout(async () => {
      try { const response = await fetch("/api/admin?userSearch=" + encodeURIComponent(query), { cache: "no-store" }); const data = await response.json(); if (active && response.ok) setAdminUsers(data.userRows || []); }
      catch { if (active) setNotice("Could not search users."); }
      finally { if (active) setUserSearchBusy(false); }
    }, 250);
    return () => { active = false; window.clearTimeout(timer); };
  }, [userPlanSearch]);
  useEffect(() => {
    const sync = () => { const open = location.hash === "#admin"; setAdminOpen(open); if (open) loadAdmin(); };
    sync(); window.addEventListener("hashchange", sync);
    return () => window.removeEventListener("hashchange", sync);
  }, [loadAdmin]);

  const openAdmin = () => { setAdminOpen(true); if (location.hash !== "#admin") location.hash = "admin"; else loadAdmin(); };
  const go = (next: "chat" | "projects" | "skills" | "settings") => { setView(next); setAdminOpen(false); setMobileNavOpen(false); if (location.hash) history.replaceState(null, "", location.pathname); };
  const savePreference = async (key: keyof Preferences, value: string | boolean) => {
    const next = { ...preferences, [key]: value }; setPreferences(next);
    const r = await fetch("/api/settings", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ [key]: value }) });
    if (!r.ok) setNotice("Could not save that preference.");
  };
  const createCategory = async () => {
    const r = await fetch("/api/workspace", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "category", name: categoryName, color: categoryColor }) });
    const d = await r.json(); if (!r.ok) { setNotice(d.error); return; }
    setCategoryName(""); setCategoryColor("#35e6b8"); setShowCategoryForm(false); setNotice("Category created."); loadWorkspace();
  };
  const createProject = async () => {
    const r = await fetch("/api/workspace", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "project", title: projectTitle, description: projectDescription, categoryId: projectCategory || null }) });
    const d = await r.json(); if (!r.ok) { setNotice(d.error); return; }
    setProjectTitle(""); setProjectDescription(""); setProjectCategory(""); setShowProjectForm(false); setNotice("Project created."); loadWorkspace();
  };
  const createSkill = async () => {
    const r = await fetch("/api/workspace", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "skill", name: skillName, description: skillDescription, instructions: skillInstructions }) });
    const d = await r.json(); if (!r.ok) { setNotice(d.error); return; }
    setSkillName(""); setSkillDescription(""); setSkillInstructions(""); setShowSkillForm(false); setNotice("Skill added to your library."); loadWorkspace();
  };
  const removeItem = async (type: string, id: string) => {
    if (!confirm("Delete this " + type + "? This cannot be undone.")) return;
    const r = await fetch("/api/workspace?id=" + encodeURIComponent(id) + "&type=" + type, { method: "DELETE" });
    if (r.ok) { if (selectedProject?.id === id) setSelectedProject(null); loadWorkspace(); }
    else setNotice("Could not delete this item.");
  };
  const toggleSkill = async (skill: Skill) => {
    const r = await fetch("/api/workspace", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ type: "skill", id: skill.id, enabled: !skill.enabled }) });
    if (r.ok) loadWorkspace();
  };

  const refreshChatFiles = useCallback(async (id:string) => { if(!id)return; const r=await fetch("/api/files/"+encodeURIComponent(id),{cache:"no-store"}); if(r.ok){const d=await r.json();setChatFiles(d.files||[]);} },[]);

  const uploadAttachments = async (id:string, files:File[]) => {
    const uploaded:string[]=[];
    for(const file of files){
      if(file.size>10*1024*1024) throw new Error(file.name+" exceeds the 10 MB limit.");
      const fileId=crypto.randomUUID(); const total=Math.max(1,Math.ceil(file.size/(1024*1024)));
      for(let index=0;index<total;index++){
        const form=new FormData(); form.set("action","chunk"); form.set("fileId",fileId); form.set("index",String(index)); form.set("total",String(total)); form.set("chunk",file.slice(index*1024*1024,(index+1)*1024*1024));
        const response=await fetch("/api/files/"+encodeURIComponent(id)+"/upload",{method:"POST",body:form});
        if(!response.ok){const data=await response.json().catch(()=>({}));throw new Error(data.error||"Upload failed: "+file.name);}
      }
      const form=new FormData(); form.set("action","finalize"); form.set("fileId",fileId); form.set("name",file.name); form.set("mimeType",file.type||"application/octet-stream"); form.set("size",String(file.size)); form.set("total",String(total));
      const response=await fetch("/api/files/"+encodeURIComponent(id)+"/upload",{method:"POST",body:form});
      if(!response.ok){const data=await response.json().catch(()=>({}));throw new Error(data.error||"Could not finish upload: "+file.name);}
      uploaded.push("/tmp/"+file.name+" ("+file.size+" bytes)");
    }
    refreshChatFiles(id); return uploaded;
  };

  const send = async () => {
    const text = input.trim();
    const selectedAttachments = [...attachments];
    if ((!text && !selectedAttachments.length) || busy || !me) return;
    const activeChatId = chatId || crypto.randomUUID();
    if (!chatId) setChatId(activeChatId);
    setBusy(true);
    refreshChatFiles(activeChatId);
    let attachmentInfo:string[]=[];
    try { attachmentInfo=await uploadAttachments(activeChatId, selectedAttachments); setAttachments(current=>current.filter(file=>!selectedAttachments.includes(file))); if(fileInputRef.current)fileInputRef.current.value=""; } catch(error) { setNotice(error instanceof Error?error.message:"File upload failed."); setBusy(false); return; }
    const userContent=[text,attachmentInfo.length?"Attached files in this conversation workspace:\n"+attachmentInfo.map(x=>"- "+x).join("\n"):""].filter(Boolean).join("\n\n");
    const next = [...messages, { role: "user" as const, content: userContent }];
    setMessages([...next, { role: "assistant", content: "" }]); setInput(""); setBusy(true); setStreamStatus("Thinking");
    await fetch("/api/history",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({id:activeChatId,messages:next,projectId:selectedProject?.id||null,model:selectedModel})});
    loadHistory();
    try {
      const enabledSkills = skills.filter(s => s.enabled).map(s => s.id);
      const response = await fetch("/api/chat", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ messages: next, skillIds: enabledSkills, projectId: selectedProject?.id || null, chatId: activeChatId, model: selectedModel || undefined }) });
      if (!response.ok || !response.body) {
        const error = await response.json().catch(() => ({ error: "Request failed." }));
        setMessages([...next, { role: "assistant", content: error.error || "Something went wrong." }]);
      } else {
        const reader = response.body.getReader(); const decoder = new TextDecoder(); let buffer = ""; let answer = ""; let reasoning = ""; let streamError = "";
        while (true) {
          const { value, done } = await reader.read(); if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split("\n"); buffer = lines.pop() || "";
          for (const line of lines) if (line.startsWith("data: ")) {
            try {
              const event = JSON.parse(line.slice(6));
              if (event.type === "text") { answer += event.content || ""; setMessages([...next, { role: "assistant", content: answer }]); setStreamStatus(""); }
              else if (event.type === "status") setStreamStatus(event.label || "Working");
              else if (event.type === "reasoning") { reasoning += event.content || ""; setMessages([...next, { role: "assistant", content: answer, reasoning }]); }
              else if (event.type === "artifact") { refreshChatFiles(activeChatId); }
              else if (event.type === "error") { streamError = event.error || "Request failed"; setStreamStatus(streamError); }
            } catch {}
          }
        }
        if (buffer.startsWith("data: ")) { try { const event=JSON.parse(buffer.slice(6)); if(event.type==="text"){answer+=event.content||"";} else if(event.type==="error"){streamError=event.error||"Request failed";setStreamStatus(streamError);} } catch {} }
        const completed=[...next, { role: "assistant" as const, content: answer ? (streamError ? answer + "\n\n" + streamError : answer) : (streamError || "The request finished without a text response."), reasoning }];
        setMessages(completed);
        await fetch("/api/history",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({id:activeChatId,messages:completed,projectId:selectedProject?.id||null,model:selectedModel})});
        loadHistory();
      }
    } catch { setMessages([...next, { role: "assistant", content: "Unable to reach Aivink. Please try again." }]); }
    finally { setBusy(false); setStreamStatus(""); refresh(); }
  };
  const addProvider = async () => {
    if (!providerName.trim() || !providerBaseUrl.trim() || !providerApiKey.trim()) { setNotice("Enter a provider name, API URL, and API key."); return; }
    setProviderBusy(true); setNotice("");
    try {
      const saved = await fetch("/api/admin", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "provider-save", name: providerName, baseUrl: providerBaseUrl, apiKey: providerApiKey }) });
      const data = await saved.json();
      if (!saved.ok) { setNotice(data.error || "Could not save provider."); return; }
      const refreshed = await fetch("/api/admin", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "provider-refresh", id: data.provider.id }) });
      const result = await refreshed.json();
      if (!refreshed.ok) { setNotice(result.error || "Provider saved, but model discovery failed."); await loadAdmin(); return; }
      setProviderName(""); setProviderApiKey(""); await loadAdmin(); setNotice("Provider connected. " + result.models.length + " models discovered.");
    } catch { setNotice("Could not reach the provider manager."); }
    finally { setProviderBusy(false); }
  };
  const refreshProvider = async (id: string) => {
    setProviderBusy(true);
    try { const r = await fetch("/api/admin", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "provider-refresh", id }) }); const d = await r.json(); if (!r.ok) setNotice(d.error || "Model refresh failed."); else { await loadAdmin(); setNotice("Model list refreshed: " + d.models.length + " models."); } }
    catch { setNotice("Could not refresh provider models."); } finally { setProviderBusy(false); }
  };
  const deleteProvider = async (id: string) => {
    if (!confirm("Remove this provider and its discovered models?")) return;
    const r = await fetch("/api/admin", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "provider-delete", id }) });
    if (r.ok) { await loadAdmin(); setNotice("Provider removed."); } else setNotice("Could not remove provider.");
  };
  const modelLabel = (model: string) => { const split = model.indexOf("::"); return split < 0 ? model : model.slice(split + 2); };
  const saveModelCatalog = async () => {
    const models = modelCatalogText.split(/[\n,]+/).map(v => v.trim()).filter(Boolean);
    const r = await fetch("/api/admin", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "models", models }) });
    const d = await r.json();
    if (r.ok) { setModelCatalog(d.models || models); await loadAdmin(); setNotice("Model catalog saved."); }
    else setNotice(d.error || "Could not save models.");
  };
  const togglePlanModel = async (plan: any, model: string, enabled: boolean) => {
    const current = Array.isArray(plan.features?.models) ? plan.features.models as string[] : [];
    const models = enabled ? [...new Set([...current, model])] : current.filter((m: string) => m !== model);
    const r = await fetch("/api/admin", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "plan-models", id: plan.id, models }) });
    if (r.ok) await loadAdmin();
    else { const d = await r.json(); setNotice(d.error || "Could not update model access."); }
  };
  const createPlanPreset = async (name: "Booster" | "Supporter" | "Owner" | "Team") => {
    const existing = plans.find(plan => plan.name.toLowerCase() === name.toLowerCase());
    const r = await fetch("/api/admin", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "save-plan", id: existing?.id, name, dailyCredits: existing?.dailyCredits ?? 0, sandboxConcurrency: existing?.features?.sandboxConcurrency ?? 0, models: [] }) });
    const d = await r.json();
    if (!r.ok) { setNotice(d.error || "Could not apply the " + name + " preset."); return; }
    await loadAdmin();
    setNotice(name + " preset saved with no allowed models.");
  };
  const assignUserPlan = async (userId: string, planId: string) => {
    const r = await fetch("/api/admin", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "assign-plan", userId, planId }) });
    const d = await r.json();
    if (!r.ok) { setNotice(d.error || "Could not change the user plan."); return; }
    await loadAdmin();
    setNotice("User plan updated. Their daily allowance has been reset to the new plan limit.");
  };

  const savePrompt = async () => {
    const r = await fetch("/api/admin", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "prompt", value: prompt }) });
    setNotice(r.ok ? "System prompt saved." : "Could not save system prompt.");
  };
  const savePlan = async () => {
    const credits = Number(planCredits);
    const concurrency = Number(planSandboxConcurrency);
    if (!planName.trim()) { setNotice("Enter a plan name."); return; }
    if (!Number.isInteger(credits) || credits < 0 || credits > 100000) { setNotice("Daily credits must be a whole number from 0 to 100000."); return; }
    if (!Number.isInteger(concurrency) || concurrency < 0 || concurrency > 20) { setNotice("Sandbox concurrency must be a whole number from 0 to 20."); return; }
    const r = await fetch("/api/admin", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "save-plan", id: editingPlanId, name: planName.trim(), dailyCredits: credits, sandboxConcurrency: concurrency }) });
    const d = await r.json();
    if (r.ok) { setEditingPlanId(null); setPlanName("Pro"); setPlanCredits("50"); setPlanSandboxConcurrency("0"); await loadAdmin(); setNotice(editingPlanId ? "Plan updated." : "Plan created."); }
    else setNotice(d.error || "Could not save plan.");
  };

  return <main className={"app-shell theme-" + preferences.theme + " accent-" + preferences.accent + (preferences.compactMode ? " compact" : "")}>
    <button className={"sidebar-backdrop " + (mobileNavOpen ? "visible" : "")} aria-label="Close navigation" onClick={() => setMobileNavOpen(false)}/>
    <aside className={"sidebar " + (mobileNavOpen ? "mobile-open" : "")}>
      <div className="sidebar-brand-row"><a className="brand" href="/" aria-label="Aivink home"><img className="brand-logo" src="https://aivink.xyz/assets/logos/aivink-128.webp" alt="Aivink"/><span className="brand-name">Aivink</span></a><button className="sidebar-close" aria-label="Close sidebar" onClick={() => setMobileNavOpen(false)}><X size={18}/></button></div>
      <div className="brand-tagline">THE FREE ENDPOINT WE ALL SHARE</div>
      <button className="new-chat" onClick={() => { setMessages([]); setSelectedProject(null); setChatId(crypto.randomUUID()); setChatFiles([]); setFileSidebarOpen(true);  go("chat"); setInput(""); inputRef.current?.focus(); }}><MessageSquarePlus size={17}/> <span>New chat</span><span className="shortcut">⌘ K</span></button>
      <div className="sidebar-section"><span className="sidebar-label">WORKSPACE</span>
        <button className={"side-link " + (view === "chat" ? "active" : "")} onClick={() => go("chat")}><MessageSquarePlus size={16}/> Chat</button>
        <button className={"side-link " + (view === "projects" ? "active" : "")} onClick={() => go("projects")}><FolderKanban size={16}/> Projects <span className="nav-count">{projects.length || ""}</span></button>
        <button className={"side-link " + (view === "skills" ? "active" : "")} onClick={() => go("skills")}><Layers3 size={16}/> Skills <span className="nav-count">{skills.length || ""}</span></button>
      </div>
      <div className="sidebar-section history-section"><span className="sidebar-label">RECENT CHATS</span><div className="history-list">{chatHistory.map(item=><div className={"history-item "+(chatId===item.id?"active":"")} key={item.id}><button type="button" className="history-open" title={item.title} onClick={()=>openConversation(item.id)}>{item.title}</button><button type="button" className="history-delete" aria-label={"Delete "+item.title} onClick={()=>deleteConversation(item.id)}><Trash2 size={13}/></button></div>)}</div></div>
      <div className="sidebar-spacer"/>
      <div className="sidebar-foot">
        <button className={"side-link " + (view === "settings" ? "active" : "")} onClick={() => go("settings")}><Settings2 size={16}/> Settings</button>
        <a className="side-link" href="https://aivink.xyz" target="_blank" rel="noreferrer"><CircleHelp size={16}/> Help & about</a>
        {me ? <div className="account-card"><div className="avatar">{me.avatar ? <img src={me.avatar} alt=""/> : <CircleUserRound size={18}/>}</div><div className="account-info"><b>{me.username}</b><small>{me.plan} plan</small></div><button className="quiet-icon" title="Sign out" onClick={async()=>{await fetch("/api/auth/logout",{method:"POST"});setMe(null);setMessages([]);}}><LogOut size={16}/></button></div> : <a className="discord-button" href="/api/auth/discord">Continue with Discord</a>}
      </div>
    </aside>

    <section className="main-panel">
      <header className="topbar">
        <div className="topbar-left"><button className="mobile-sidebar-pill" onClick={() => setMobileNavOpen(true)} aria-label="Open sidebar"><Menu size={17}/><span>Menu</span></button><span className="mobile-brand"><img src="https://aivink.xyz/assets/logos/aivink-64.png?v=4" alt=""/>Aivink</span><span className="workspace-title">Workspace</span><span className="topbar-divider">/</span><span className="current-view">{adminOpen ? "Administration" : view[0].toUpperCase() + view.slice(1)}</span>{selectedProject && view === "chat" && <><span className="topbar-divider">/</span><span className="current-project">{selectedProject.title}</span></>}</div>
        <div className="top-actions">{view === "chat" && chatId && !adminOpen && <button type="button" className={"files-toggle "+(fileSidebarOpen?"active":"")} onClick={()=>{setFileSidebarOpen(v=>!v);refreshChatFiles(chatId);}}><FolderKanban size={15}/><span>Files</span></button>}{me && <div className="credit-balance"><span className="credit-dot"/><b>{me.credits.toFixed(2)}</b><span>credits</span></div>}{me?.isAdmin && <button className="quiet-icon" title="Administration" onClick={() => { setMobileNavOpen(false); openAdmin(); }}><ShieldCheck size={18}/></button>}{!me && <a className="top-signin" href="/api/auth/discord">Sign in <ArrowUp size={14}/></a>}</div>
      </header>

      {view === "chat" && chatId && !adminOpen && <aside className={"conversation-files-sidebar "+(fileSidebarOpen?"open":"")} aria-label="Conversation file system">
        <div className="conversation-files-title"><div><span className="eyebrow">CURRENT CONVERSATION</span><h2>Files</h2></div><button type="button" className="quiet-icon" aria-label="Close files sidebar" onClick={()=>setFileSidebarOpen(false)}><X size={16}/></button></div>
        <div className="conversation-files-root"><FolderKanban size={15}/><span>/tmp</span><span className="file-count">{chatFiles.length}</span></div>
        <div className="conversation-files-list">{chatFiles.length ? chatFiles.map(f=><a className="conversation-file" key={f.path} href={"/api/files/"+encodeURIComponent(chatId)+"/"+f.path.slice(5).split("/").map(encodeURIComponent).join("/")}><span className="conversation-file-icon"><Copy size={14}/></span><span className="conversation-file-meta"><b>{f.path.slice(5)}</b><small>{f.type} · {f.bytes.toLocaleString()} bytes</small></span></a>) : <div className="conversation-files-empty"><FolderKanban size={22}/><b>No files yet</b><p>Files created by Aivink in this conversation will appear here.</p></div>}</div>
        <div className="conversation-files-foot">Files expire after 7 days of inactivity.</div>
      </aside>}
      {adminOpen ? <div className="admin-wrap">
        <div className="admin-head"><div><span className="eyebrow">AIVINK / ADMIN</span><h1>Control center</h1><p>Manage access, usage allowances, and agent behavior.</p></div><button className="secondary" onClick={()=>{setAdminOpen(false);location.hash="";}}><X size={15}/> Close</button></div>
        <div className="stats"><div><small>Registered users</small><b>{userCount.toLocaleString()}</b></div><div><small>Successful requests</small><b>{requestCount.toLocaleString()}</b></div><div><small>Daily reset</small><b>00:00 PHT</b></div></div>
        <section className="panel user-plan-panel"><div className="panel-heading"><div><h2>User plan management</h2><p>Assign an individual plan to any registered account. Changing a plan resets that user’s current allowance to the new daily limit.</p></div><CircleUserRound size={18}/></div><div className="search-field"><Search size={15}/><input value={userPlanSearch} onChange={e=>setUserPlanSearch(e.target.value)} placeholder="Enter username, Discord ID, or user ID" aria-label="Search users"/></div><div className="user-plan-list">{userSearchBusy?<p className="provider-empty">Searching accounts…</p>:!userPlanSearch.trim()?<p className="provider-empty">Search by username, Discord ID, or account ID to find a user.</p>:adminUsers.map(u=><div className="user-plan-row" key={u.id}><div className="user-plan-identity"><span className="avatar">{u.avatar?<img src={u.avatar} alt=""/>:<CircleUserRound size={17}/>}</span><span><b>{u.username}</b><small>Discord ID: {u.discordId}</small></span></div><div className="user-plan-current"><b>{u.plan?.name || "Unknown plan"}</b><small>{(u.requestUnitsRemaining/50).toFixed(2)} credits remaining</small></div><label className="user-plan-select"><span>Change plan</span><select value={u.planId} onChange={e=>assignUserPlan(u.id,e.target.value)} aria-label={"Plan for "+u.username}>{plans.map(p=><option key={p.id} value={p.id} disabled={!p.active}>{p.name}{p.active?"":" (inactive)"}</option>)}</select></label></div>)}{!userSearchBusy && userPlanSearch.trim() && adminUsers.length===0?<p className="provider-empty">No users match that search.</p>:null}</div></section>
        <div className="admin-grid">
          <section className="panel"><div className="panel-heading"><div><h2>Plans & allowances</h2><p>Daily credits reset at midnight Philippine Time. 1 credit = 50 requests.</p></div><Settings2 size={18}/></div>
            <div className="search-field model-access-search"><Search size={15}/><input value={modelAccessSearch} onChange={e=>setModelAccessSearch(e.target.value)} placeholder="Search model IDs across plans" aria-label="Search models"/></div>
            {plans.map(p=><div className="plan-entry" key={p.id}><div className="plan-row"><div><b>{p.name}</b><small>{p.description || "No description"} · {p.active ? "Active" : "Inactive"}</small></div><strong>{p.dailyCredits} credits/day · {p.features?.sandboxConcurrency ?? 0} concurrent sandboxes</strong><button className="secondary" onClick={()=>{setEditingPlanId(p.id);setPlanName(p.name);setPlanCredits(String(p.dailyCredits));setPlanSandboxConcurrency(String(p.features?.sandboxConcurrency ?? 0));}}>Edit</button></div><div className="plan-model-access"><button type="button" className="secondary" aria-expanded={!!expandedPlanModels[p.id]} onClick={()=>setExpandedPlanModels(current=>({...current,[p.id]:!current[p.id]}))}>{expandedPlanModels[p.id] ? "Hide model access" : "Manage allowed models"} <span>({Array.isArray(p.features?.models) ? p.features.models.length : 0} allowed)</span></button>{expandedPlanModels[p.id] && <><div className="search-field model-access-search"><Search size={15}/><input value={modelAccessSearch} onChange={e=>setModelAccessSearch(e.target.value)} placeholder="Filter model IDs" aria-label={"Filter models for "+p.name}/></div><div>{modelCatalog.filter(model=>model.toLowerCase().includes(modelAccessSearch.trim().toLowerCase())).map(model=><label key={model}><input type="checkbox" checked={Array.isArray(p.features?.models) && p.features.models.includes(model)} onChange={e=>togglePlanModel(p,model,e.target.checked)}/>{modelLabel(model)}</label>)}</div></>}</div></div>)}
            <div className="plan-presets"><span>Quick presets · no models</span><div>{(["Booster","Supporter","Owner","Team"] as const).map(name=><button type="button" className="secondary" key={name} onClick={()=>createPlanPreset(name)}>{name}</button>)}</div></div>
            <div className="plan-create"><input value={planName} onChange={e=>setPlanName(e.target.value)} aria-label="Plan name" placeholder="Plan name"/><input value={planCredits} onChange={e=>setPlanCredits(e.target.value)} aria-label="Daily credits" type="number" min="0"/><label className="plan-number-field"><span>Sandbox concurrency</span><input value={planSandboxConcurrency} onChange={e=>setPlanSandboxConcurrency(e.target.value)} aria-label="Concurrent sandboxes" title="Maximum simultaneous sandboxes per user; 0 disables sandbox access" type="number" inputMode="numeric" step="1" min="0" max="20" placeholder="0"/></label><button className="primary" onClick={savePlan}>{editingPlanId ? "Save changes" : "Add plan"}</button></div>
          </section>
          <section className="panel"><div className="panel-heading"><div><h2>AI providers</h2><p>Connect an OpenAI-compatible API. Aivink discovers model IDs automatically; API keys are encrypted at rest.</p></div><Bot size={18}/></div>
            <div className="provider-create"><input value={providerName} onChange={e=>setProviderName(e.target.value)} placeholder="Provider name (e.g. OpenRouter)" aria-label="Provider name"/><input value={providerBaseUrl} onChange={e=>setProviderBaseUrl(e.target.value)} placeholder="https://api.example.com/v1" aria-label="Provider API base URL"/><input value={providerApiKey} onChange={e=>setProviderApiKey(e.target.value)} placeholder="API key" aria-label="Provider API key" type="password" autoComplete="new-password"/><button className="primary" onClick={addProvider} disabled={providerBusy}>{providerBusy?"Connecting…":"Connect & fetch models"}</button></div>
            {providers.length===0 ? <p className="provider-empty">No providers connected yet.</p> : providers.map(provider=><div className="provider-entry" key={provider.id}><div><b>{provider.name}</b><small>{provider.baseUrl}</small><span>{provider.models.length} discovered models · Credential stored securely</span></div><div className="provider-actions"><button className="secondary" disabled={providerBusy} onClick={()=>refreshProvider(provider.id)}>Refresh models</button><button className="secondary" onClick={()=>deleteProvider(provider.id)}>Remove</button></div></div>)}
          </section>
          <section className="panel"><div className="panel-heading"><div><h2>Model catalog</h2><p>One model ID per line. Plan access is configured above.</p></div><Bot size={18}/></div><textarea value={modelCatalogText} onChange={e=>setModelCatalogText(e.target.value)} rows={6} placeholder={"provider/model-id\nprovider/another-model"}/><button className="primary" onClick={saveModelCatalog}><Check size={15}/> Save model catalog</button></section><section className="panel"><div className="panel-heading"><div><h2>Global system prompt</h2><p>Prepended to every agent conversation.</p></div><Bot size={18}/></div><textarea value={prompt} onChange={e=>setPrompt(e.target.value)} rows={12}/><button className="primary" onClick={savePrompt}><Check size={15}/> Save changes</button></section>
        </div>{notice && <p className="notice">{notice}</p>}
      </div> : view === "projects" ? <div className="page-wrap">
        <div className="page-heading"><div><span className="eyebrow">YOUR WORKSPACE</span><h1>Projects</h1><p>Group related conversations and files.</p></div><button className="primary" onClick={()=>setShowProjectForm(!showProjectForm)}><Plus size={16}/> New project</button></div>
        {showProjectForm && <section className="form-panel"><div className="form-title"><h2>Create a project</h2><button className="quiet-icon" onClick={()=>setShowProjectForm(false)}><X size={17}/></button></div><input value={projectTitle} onChange={e=>setProjectTitle(e.target.value)} placeholder="Project name" maxLength={80}/><textarea value={projectDescription} onChange={e=>setProjectDescription(e.target.value)} placeholder="What are you working on? (optional)" rows={3}/><select value={projectCategory} onChange={e=>setProjectCategory(e.target.value)}><option value="">No category</option>{categories.map(c=><option value={c.id} key={c.id}>{c.name}</option>)}</select><div className="form-actions"><button className="secondary" onClick={()=>setShowProjectForm(false)}>Cancel</button><button className="primary" onClick={createProject} disabled={!projectTitle.trim()}>Create project</button></div></section>}
        <div className="category-toolbar"><div className="filter-pills"><button className={categoryFilter==="all"?"selected":""} onClick={()=>setCategoryFilter("all")}>All projects <span>{projects.length}</span></button>{categories.map(c=><span className="category-filter" key={c.id}><button className={categoryFilter===c.id?"selected":""} onClick={()=>setCategoryFilter(c.id)}><i style={{background:c.color}}/>{c.name}</button><button className="category-remove" title="Delete category" onClick={()=>removeItem("category",c.id)}><Trash2 size={12}/></button></span>)}</div><button className="secondary" onClick={()=>setShowCategoryForm(!showCategoryForm)}><FolderPlus size={15}/> Category</button></div>
        {showCategoryForm && <div className="inline-create"><input value={categoryName} onChange={e=>setCategoryName(e.target.value)} placeholder="New category name" maxLength={32}/><label className="color-picker-label">Color <input type="color" value={categoryColor} onChange={e=>setCategoryColor(e.target.value)}/></label><button className="primary" onClick={createCategory} disabled={!categoryName.trim()}>Add category</button></div>}
        <div className="project-grid">{projects.filter(p=>categoryFilter==="all"||p.categoryId===categoryFilter).map(p=><article className="project-card" key={p.id}><div className="project-card-top"><span className="project-folder"><FolderKanban size={18}/></span><button className="quiet-icon" title="Delete project" onClick={()=>removeItem("project",p.id)}><Trash2 size={15}/></button></div><h3>{p.title}</h3><p>{p.description || "No project description yet."}</p><div className="project-card-foot">{p.category ? <span className="category-tag"><i style={{background:p.category.color}}/>{p.category.name}</span> : <span className="muted-tag">Uncategorized</span>}<span>{new Date(p.updatedAt).toLocaleDateString()}</span></div><button className="project-open" onClick={()=>{setSelectedProject(p);setMessages([]);setChatId(crypto.randomUUID());setChatFiles([]);setFileSidebarOpen(true);go("chat");}}>Open workspace <ArrowUp size={14}/></button></article>)}</div>
        {projects.length===0 && <div className="empty-state"><FolderKanban size={28}/><h2>Your projects start here</h2><p>Create a project to group related work and keep your workspace organized.</p><button className="primary" onClick={()=>setShowProjectForm(true)}><Plus size={15}/> Create your first project</button></div>}
        {notice && <p className="notice">{notice}</p>}
      </div> : view === "skills" ? <div className="page-wrap">
        <div className="page-heading"><div><span className="eyebrow">PERSONALIZE YOUR AGENT</span><h1>Skills</h1><p>Reusable instructions for recurring tasks.</p></div><button className="primary" onClick={()=>setShowSkillForm(!showSkillForm)}><Plus size={16}/> Add skill</button></div>
        {showSkillForm && <section className="form-panel"><div className="form-title"><h2>Create a skill</h2><button className="quiet-icon" onClick={()=>setShowSkillForm(false)}><X size={17}/></button></div><input value={skillName} onChange={e=>setSkillName(e.target.value)} placeholder="Skill name" maxLength={48}/><input value={skillDescription} onChange={e=>setSkillDescription(e.target.value)} placeholder="Short description (optional)" maxLength={240}/><textarea value={skillInstructions} onChange={e=>setSkillInstructions(e.target.value)} placeholder="Instructions for the assistant. Explain the task, rules, preferred format, and constraints…" rows={7}/><div className="form-actions"><button className="secondary" onClick={()=>setShowSkillForm(false)}>Cancel</button><button className="primary" onClick={createSkill} disabled={!skillName.trim()||!skillInstructions.trim()}>Save skill</button></div></section>}
        <div className="skill-toolbar"><div className="search-field"><Search size={15}/><input value={skillSearch} onChange={e=>setSkillSearch(e.target.value)} placeholder="Search your skills"/></div><span className="subtle">{skills.filter(s=>s.enabled).length} enabled</span></div>
        <div className="skill-list">{skills.filter(s=>(s.name+" "+s.description).toLowerCase().includes(skillSearch.toLowerCase())).map(s=><article className="skill-card" key={s.id}><div className="skill-symbol"><WandSparkles size={18}/></div><div className="skill-details"><h3>{s.name}</h3><p>{s.description || s.instructions.slice(0,130)}</p><span>{s.enabled?"Available to the agent":"Disabled"}</span></div><button className="toggle-button" onClick={()=>toggleSkill(s)} aria-label={s.enabled?"Disable skill":"Enable skill"}>{s.enabled?<ToggleRight size={27}/>:<ToggleLeft size={27}/>}</button><button className="quiet-icon" title="Delete skill" onClick={()=>removeItem("skill",s.id)}><Trash2 size={15}/></button></article>)}</div>
        {skills.length===0 && <div className="empty-state"><Layers3 size={28}/><h2>Build your own skills</h2><p>Skills are reusable instructions that shape how Aivink handles specific tasks.</p><button className="primary" onClick={()=>setShowSkillForm(true)}><Plus size={15}/> Create a skill</button></div>}
        {notice && <p className="notice">{notice}</p>}
      </div> : view === "settings" ? <div className="page-wrap settings-wrap">
        <div className="page-heading"><div><span className="eyebrow">PREFERENCES</span><h1>Settings</h1><p>Workspace preferences.</p></div></div>
        <section className="settings-section"><div className="settings-section-title"><Palette size={18}/><div><h2>Appearance</h2><p>Choose the look and feel of your workspace.</p></div></div><div className="setting-row"><div><b>Theme</b><small>Choose your preferred color mode.</small></div><select value={preferences.theme} onChange={e=>savePreference("theme",e.target.value)}><option value="dark">Dark</option><option value="light">Light</option><option value="system">System default</option></select></div><div className="setting-row"><div><b>Accent color</b><small>Set the interface highlight color.</small></div><select value={preferences.accent} onChange={e=>savePreference("accent",e.target.value)}><option value="green">Aivink green</option></select></div></section>
        <section className="settings-section"><div className="settings-section-title"><SlidersHorizontal size={18}/><div><h2>Chat preferences</h2><p>Adjust the message composer and workspace density.</p></div></div>{([{key:"enterToSend",title:"Enter to send",desc:"Press Enter to send. Shift + Enter creates a new line."},{key:"compactMode",title:"Compact layout",desc:"Reduce spacing across chat and workspace panels."},{key:"showSuggestions",title:"Show prompt suggestions",desc:"Display starter prompts when opening a new chat."}] as const).map(item=><div className="setting-row" key={item.key}><div><b>{item.title}</b><small>{item.desc}</small></div><button className={"switch " +(preferences[item.key]?"on":"")} onClick={()=>savePreference(item.key,!preferences[item.key])} aria-label={"Toggle "+item.title}><span/></button></div>)}</section>
        <section className="settings-section account-settings"><div className="settings-section-title"><CircleUserRound size={18}/><div><h2>Account</h2><p>Your Aivink identity and current allowance.</p></div></div><div className="account-summary"><div className="avatar">{me?.avatar?<img src={me.avatar} alt=""/>:<CircleUserRound size={18}/>}</div><div><b>{me?.username || "Not signed in"}</b><small>{me?.plan || "Guest"} plan · {me?.credits.toFixed(2) || "0"} credits available</small></div><a href="/api/auth/logout" className="secondary" onClick={async e=>{e.preventDefault();await fetch("/api/auth/logout",{method:"POST"});setMe(null);}}>Sign out</a></div></section>
        {notice && <p className="notice">{notice}</p>}
      </div> : <div className={"chat-layout "+(chatId && fileSidebarOpen ? "with-file-sidebar" : "")}>
        {messages.length===0 ? <div className="welcome"><div className="welcome-kicker"><span className="live-indicator"/> ONE GATEWAY. ENDLESS INTELLIGENCE.</div><h1>What are we<br/><span>working on?</span></h1><p className="welcome-copy">{selectedProject ? "Working in " + selectedProject.title + ". Keep your ideas moving." : "Start with a question, an idea, or a task."}</p>
          {preferences.showSuggestions && <div className="starter-grid">{starters.map(({icon:Icon,title,prompt})=><button className="starter-card" key={title} onClick={()=>{setInput(prompt);inputRef.current?.focus();}}><span className="starter-icon"><Icon size={18}/></span><span>{title}</span><ArrowUp size={14} className="starter-arrow"/></button>)}</div>}
          {selectedProject && <button className="back-to-projects" onClick={()=>go("projects")}><ArrowLeft size={14}/> Back to projects</button>}
        </div> : <div className="messages">{messages.map((m,i)=><article className={"message "+m.role} key={i}><div className="message-avatar">{m.role==="user"?(me?.avatar?<img src={me.avatar} alt=""/>:<CircleUserRound size={17}/>):<img className="assistant-mark" src="https://aivink.xyz/assets/logos/aivink-64.png?v=4" alt="Aivink"/>}</div><div className="message-body"><div className="message-name">{m.role==="user"?me?.username||"You":"Aivink"}</div><div className="message-content">{m.content ? (m.role==="assistant" ? <MarkdownContent content={m.content}/> : <div className="user-message-text">{m.content}</div>) : (busy?<span className="thinking-indicator"><span>{streamStatus || "Thinking"}</span><i/><i/><i/></span>:"")}</div>{m.role==="assistant" && !!m.reasoning && <details className="reasoning-panel" open={busy}><summary><span className="reasoning-pulse"/>Reasoning summary</summary><div className="reasoning-content"><MarkdownContent content={m.reasoning}/></div></details>}{m.role==="assistant" && m.content && <div className="message-actions"><button type="button" onClick={async()=>{try{await navigator.clipboard.writeText(m.content);setNotice("Message copied.");}catch{setNotice("Clipboard access is unavailable.");}}}><Copy size={13}/> Copy text</button></div>}</div></article>)}<div ref={endRef}/></div>}
        <div className="composer-area">{!me && <div className="signin-note">Sign in with Discord to start using your AI workspace.</div>}{selectedProject && <div className="attached-project"><FolderKanban size={13}/> Project: {selectedProject.title}<button onClick={()=>setSelectedProject(null)}><X size={13}/></button></div>}<div className="composer-tools"><div className="model-picker-wrap">{availableModels.length>0 && <div className="model-picker"><span className="model-picker-caption">MODEL</span><button type="button" className={"model-picker-trigger "+(modelMenuOpen?"open":"")} aria-haspopup="listbox" aria-expanded={modelMenuOpen} onClick={()=>setModelMenuOpen(v=>!v)} onKeyDown={e=>{if(e.key==="Escape")setModelMenuOpen(false);}}><span className="model-picker-current">{modelOptions.find(m=>m.id===selectedModel)?.name || modelLabel(selectedModel) || "Select model"}<small>{modelOptions.find(m=>m.id===selectedModel)?.provider || "Available model"}</small></span><ChevronDown size={15}/></button>{modelMenuOpen && <><button type="button" className="model-picker-dismiss" aria-label="Close model menu" onClick={()=>setModelMenuOpen(false)}/><div className="model-picker-menu" role="listbox" aria-label="Choose AI model">{modelOptions.map((model,i)=><button type="button" role="option" aria-selected={selectedModel===model.id} className={"model-option "+(selectedModel===model.id?"selected":"")} key={model.id+"-"+i} onClick={()=>{setSelectedModel(model.id);setModelMenuOpen(false);}}><span className="model-option-icon"><Bot size={15}/></span><span className="model-option-copy"><b>{model.name}</b><small>{model.provider || "Custom provider"}</small></span>{selectedModel===model.id && <Check size={15}/>}</button>)}</div></>}</div>}</div>{streamStatus && <span className="stream-status">{streamStatus}</span>}</div><div className="composer"><input ref={fileInputRef} className="attachment-input" type="file" multiple onChange={e=>{const picked=Array.from(e.target.files||[]);const oversized=picked.filter(file=>file.size>10*1024*1024);if(oversized.length)setNotice(oversized.map(file=>file.name).join(", ")+ " exceeds the 10 MB per-file limit.");setAttachments(current=>[...current,...picked.filter(file=>file.size<=10*1024*1024)]);e.currentTarget.value="";}}/><div className="attachment-row">{attachments.map((file,index)=><span className="attachment-chip" key={file.name+"-"+index}>{file.name}<button type="button" onClick={()=>setAttachments(current=>current.filter((_,i)=>i!==index))} aria-label={"Remove "+file.name}><X size={12}/></button></span>)}</div><textarea ref={inputRef} value={input} onChange={e=>setInput(e.target.value)} onKeyDown={e=>{if(e.key==="Enter"&&!e.shiftKey&&preferences.enterToSend){e.preventDefault();send();}}} placeholder={me?"Message Aivink…":"Sign in to start a conversation"} disabled={!me||busy} rows={1}/><div className="composer-bottom"><button type="button" className="attach-button" onClick={()=>fileInputRef.current?.click()} aria-label="Attach files"><Paperclip size={16}/></button><span className="composer-hint">AI can make mistakes. Check important details.</span><button className="send-button" onClick={send} disabled={!me||busy||(!input.trim()&&!attachments.length)} aria-label="Send message"><ArrowUp size={18}/></button></div></div><div className="composer-foot"><span>Aivink</span><span>{preferences.enterToSend?"Enter to send":"Ctrl + Enter to send"} <kbd>↵</kbd></span></div></div>
      </div>}
    </section>
  </main>;
}
