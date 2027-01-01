import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getSessionUserId } from "@/lib/session";
import { getProviders, decryptProviderKey } from "@/lib/providers";
import { deflateRawSync } from "node:zlib";

export const runtime = "nodejs";
export const maxDuration = 120;
const phtDate = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Manila", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
function crc32(buf: Buffer) { let crc = 0xffffffff; for (const byte of buf) { crc ^= byte; for (let k=0;k<8;k++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0); } return (crc ^ 0xffffffff) >>> 0; }
function makeZip(files: Array<{name:string; data:Buffer}>) {
  const locals:Buffer[]=[]; const centrals:Buffer[]=[]; let offset=0;
  for (const file of files) {
    const name=Buffer.from(file.name); const raw=file.data; const packed=deflateRawSync(raw); const crc=crc32(raw);
    const local=Buffer.alloc(30); local.writeUInt32LE(0x04034b50,0); local.writeUInt16LE(20,4); local.writeUInt16LE(0,6); local.writeUInt16LE(8,8); local.writeUInt32LE(crc,14); local.writeUInt32LE(packed.length,18); local.writeUInt32LE(raw.length,22); local.writeUInt16LE(name.length,26);
    locals.push(local,name,packed);
    const central=Buffer.alloc(46); central.writeUInt32LE(0x02014b50,0); central.writeUInt16LE(20,4); central.writeUInt16LE(20,6); central.writeUInt16LE(0,8); central.writeUInt16LE(8,10); central.writeUInt32LE(crc,16); central.writeUInt32LE(packed.length,20); central.writeUInt32LE(raw.length,24); central.writeUInt16LE(name.length,28); central.writeUInt32LE(offset,42);
    centrals.push(central,name); offset+=local.length+name.length+packed.length;
  }
  const centralSize=centrals.reduce((n,b)=>n+b.length,0); const end=Buffer.alloc(22); end.writeUInt32LE(0x06054b50,0); end.writeUInt16LE(files.length,8); end.writeUInt16LE(files.length,10); end.writeUInt32LE(centralSize,12); end.writeUInt32LE(offset,16);
  return Buffer.concat([...locals,...centrals,end]);
}

const sendEvent = (controller: ReadableStreamDefaultController, value: unknown) => controller.enqueue(new TextEncoder().encode("data: " + JSON.stringify(value) + "\n\n"));
function safePath(value: unknown) {
  if (typeof value !== "string" || value.length > 180) throw new Error("Use a file path such as /tmp/filetemp.txt.");
  const path=value.replace(/\\/g,"/").replace(/^\/+/, "");
  const parts=path.split("/");
  if (parts[0] !== "tmp" || parts.some(p => !p || p === "." || p === ".." || !/^[a-zA-Z0-9._ -]+$/.test(p))) throw new Error("Files must stay inside /tmp and cannot use traversal segments.");
  return "/" + parts.join("/");
}
async function runTool(name:string,args:any,userId:string,chatId:string) {
  if (name === "write_temp_file") {
    const path=safePath(args.path); if (typeof args.content !== "string" || args.content.length > 1_000_000) throw new Error("File content must be text under 1 MB.");
    await db.chatFile.upsert({ where:{userId_chatId_path:{userId,chatId,path}}, update:{content:args.content,isBinary:false,mimeType:"text/plain"}, create:{userId,chatId,path,content:args.content} });
    return {ok:true,path,bytes:Buffer.byteLength(args.content),message:"File saved in this chat's temporary workspace.",downloadUrl:"/api/files/"+encodeURIComponent(chatId)+"/"+path.replace(/^\/tmp\//,"").split("/").map(encodeURIComponent).join("/")};
  }
  if (name === "read_temp_file") {
    const path=safePath(args.path); const file=await db.chatFile.findUnique({where:{userId_chatId_path:{userId,chatId,path}}});
    if (!file) throw new Error("File not found: "+path); if(file.isBinary) throw new Error("This is a binary file; use the download link instead.");
    return {path,content:file.content};
  }
  if (name === "list_temp_files") {
    const files=await db.chatFile.findMany({where:{userId,chatId},orderBy:{path:"asc"},select:{path:true,content:true,isBinary:true}});
    return {files:files.map(f=>({path:f.path,bytes:f.isBinary?Math.floor(f.content.length*0.75):Buffer.byteLength(f.content),type:f.isBinary?"binary":"text"}))};
  }
  if (name === "zip_temp_files") {
    const requested=Array.isArray(args.paths)?args.paths.slice(0,100):[];
    const where=requested.length?{userId,chatId,path:{in:requested.map(safePath)}}:{userId,chatId};
    const rows=await db.chatFile.findMany({where:requested.length?where:{userId,chatId,path:{not:"/tmp/aivink-files.zip"}},orderBy:{path:"asc"}});
    if(!rows.length) throw new Error("There are no matching files to zip.");
    const files=rows.map(f=>({name:f.path.replace(/^\/tmp\//,""),data:f.isBinary?Buffer.from(f.content,"base64"):Buffer.from(f.content,"utf8")}));
    const totalBytes=files.reduce((sum,file)=>sum+file.data.length,0);
    if(totalBytes>10_000_000) throw new Error("ZIP input is limited to 10 MB per archive.");
    const zip=makeZip(files); const path="/tmp/aivink-files.zip"; const content=zip.toString("base64");
    await db.chatFile.upsert({where:{userId_chatId_path:{userId,chatId,path}},update:{content,isBinary:true,mimeType:"application/zip"},create:{userId,chatId,path,content,isBinary:true,mimeType:"application/zip"}});
    return {ok:true,path,files:files.length,bytes:zip.length,downloadUrl:"/api/files/"+encodeURIComponent(chatId)+"/aivink-files.zip"};
  }
  if (name === "run_command") {
    const command = typeof args.command === "string" ? args.command.trim() : "";
    if (!command || command.length > 12000) throw new Error("Provide a non-empty shell command under 12,000 characters.");
    const runnerUrl = (process.env.SANDBOX_RUNNER_URL || "").replace(/\/+$/, "");
    const runnerSecret = process.env.SANDBOX_RUNNER_SECRET || "";
    if (!runnerUrl || runnerSecret.length < 48) throw new Error("The Aivink sandbox runner is not configured yet.");
    const account = await db.user.findUnique({ where: { id: userId }, include: { plan: true } });
    const features = account?.plan.features && typeof account.plan.features === "object" && !Array.isArray(account.plan.features) ? account.plan.features as Record<string, unknown> : {};
    const limit = Number(features.sandboxConcurrency || 0);
    if (!Number.isInteger(limit) || limit < 1) throw new Error("Command execution is not enabled on your current plan.");
    const settingKey = "sandbox:" + chatId;
    const now = Date.now();
    await db.$transaction(async tx => {
      await tx.$queryRawUnsafe("SELECT pg_advisory_xact_lock(hashtext($1))::text", userId);
      const rows = await tx.userSetting.findMany({ where: { userId, key: { startsWith: "sandbox:" } }, select: { key: true, value: true } });
      const active = rows.filter(row => {
        try { const state = JSON.parse(row.value); return state?.active === true && Number(state.lastUsed) > now - 15 * 60 * 1000; }
        catch { return false; }
      });
      const alreadyActive = active.some(row => row.key === settingKey);
      if (!alreadyActive && active.length >= limit) throw new Error("Your plan allows " + limit + " concurrent sandbox" + (limit === 1 ? "" : "es") + ". Stop or wait for an existing sandbox to become idle.");
      await tx.userSetting.upsert({
        where: { userId_key: { userId, key: settingKey } },
        update: { value: JSON.stringify({ active: true, lastUsed: now }) },
        create: { userId, key: settingKey, value: JSON.stringify({ active: true, lastUsed: now }) }
      });
    });
    try {
      const response = await fetch(runnerUrl + "/v1/exec", {
        method: "POST",
        headers: { "content-type": "application/json", authorization: "Bearer " + runnerSecret },
        body: JSON.stringify({ userId, chatId, command }),
        signal: AbortSignal.timeout(135000),
        cache: "no-store"
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(typeof result.error === "string" ? result.error : "Sandbox runner returned " + response.status + ".");
      await db.userSetting.update({ where: { userId_key: { userId, key: settingKey } }, data: { value: JSON.stringify({ active: true, lastUsed: Date.now() }) } });
      return result;
    } catch (error) {
      await db.userSetting.update({ where: { userId_key: { userId, key: settingKey } }, data: { value: JSON.stringify({ active: false, lastUsed: Date.now() }) } }).catch(() => {});
      throw error;
    }
  }
  if (name === "web_search") {
    const query=String(args.query||"").trim().slice(0,240); if(!query) throw new Error("A search query is required.");
    const response=await fetch("https://html.duckduckgo.com/html/?q="+encodeURIComponent(query),{headers:{"User-Agent":"Mozilla/5.0 AivinkSearch/1.0"},signal:AbortSignal.timeout(12000)});
    if(!response.ok) throw new Error("Search provider returned "+response.status);
    const html=await response.text();
    const clean=(s:string)=>s.replace(/<[^>]*>/g," ").replace(/&amp;/g,"&").replace(/&quot;/g,'"').replace(/&#x27;|&#39;/g,"'").replace(/&lt;/g,"<").replace(/&gt;/g,">").replace(/\s+/g," ").trim();
    const results:string[]=[]; const regex=/<a[^>]*class="result__a"[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>[\s\S]*?(?:<a[^>]*class="result__snippet"[^>]*>([\s\S]*?)<\/a>|<td[^>]*class="result__snippet"[^>]*>([\s\S]*?)<\/td>)/g;
    let match; while((match=regex.exec(html))!==null && results.length<8) { const url=match[1].replace(/&amp;/g,"&"); results.push(clean(match[2])+"\n"+clean(match[3]||match[4]||"")+"\n"+url); }
    return {query,results};
  }
  throw new Error("Unknown tool.");
}
const tools = [
 {type:"function",function:{name:"write_temp_file",description:"Create or replace a text file in this chat's isolated /tmp workspace.",parameters:{type:"object",properties:{path:{type:"string",description:"Absolute virtual path, e.g. /tmp/filetemp.txt"},content:{type:"string"}},required:["path","content"]}}},
 {type:"function",function:{name:"read_temp_file",description:"Read a text file from this chat's isolated /tmp workspace.",parameters:{type:"object",properties:{path:{type:"string"}},required:["path"]}}},
 {type:"function",function:{name:"list_temp_files",description:"List files currently available in this chat's /tmp workspace.",parameters:{type:"object",properties:{},required:[]}}},
 {type:"function",function:{name:"zip_temp_files",description:"Create a ZIP archive from files in this chat's /tmp workspace. Omit paths to include every file.",parameters:{type:"object",properties:{paths:{type:"array",items:{type:"string"},description:"Optional file paths to include"}},required:[]}}},
 {type:"function",function:{name:"web_search",description:"Search the public web and return concise results with titles, snippets, and URLs.",parameters:{type:"object",properties:{query:{type:"string"}},required:["query"]}}},
 {type:"function",function:{name:"run_command",description:"Run a shell command in this conversation's isolated Linux sandbox. The sandbox has a persistent /workspace directory, Python, Node.js, npm, Git, zip and common command-line tools. It has no network access. Commands time out after 120 seconds; files persist for seven days after inactivity. Use this for code execution, builds, file processing and testing.",parameters:{type:"object",properties:{command:{type:"string",description:"Shell command to execute inside the isolated sandbox."}},required:["command"]}}}
];
async function readOpenAIStream(response:Response,onText:(s:string)=>void,onReasoning:(s:string)=>void) {
 const reader=response.body!.getReader(); const decoder=new TextDecoder(); let buffer=""; let text=""; const calls:Record<number,any>={};
 while(true) {
  const {value,done}=await reader.read(); if(done) break; buffer+=decoder.decode(value,{stream:true});
  const lines=buffer.split("\n"); buffer=lines.pop()||"";
  for(const line of lines) if(line.startsWith("data: ")&&line!=="data: [DONE]") {
   let data:any; try{data=JSON.parse(line.slice(6));}catch{continue;}
   const delta=data.choices?.[0]?.delta; if(delta?.content){text+=delta.content;onText(delta.content);} const userReasoning=delta?.reasoning_summary??delta?.user_reasoning; if(typeof userReasoning==="string"&&userReasoning)onReasoning(userReasoning);
   for(const call of delta?.tool_calls||[]) { const i=call.index; calls[i]??={id:"",type:"function",function:{name:"",arguments:""}}; if(call.id)calls[i].id+=call.id; if(call.function?.name)calls[i].function.name+=call.function.name; if(call.function?.arguments)calls[i].function.arguments+=call.function.arguments; }
  }
 }
 return {text,calls:Object.values(calls)};
}
export async function POST(request: NextRequest) {
 const userId=await getSessionUserId(); if(!userId)return NextResponse.json({error:"Sign in with Discord to continue."},{status:401});
 const body=await request.json().catch(()=>null) as {messages?:Array<{role:string;content:string}>;model?:string;skillIds?:string[];projectId?:string|null;chatId?:string}|null;
 if(!body?.messages?.length||body.messages.length>80||!body.chatId||!/^[a-zA-Z0-9_-]{8,80}$/.test(body.chatId))return NextResponse.json({error:"Invalid conversation."},{status:400});
 if(body.messages.some(m=>!["user","assistant"].includes(m.role)||typeof m.content!=="string"||m.content.length>30000))return NextResponse.json({error:"Invalid message format."},{status:400});
 const chatId=body.chatId; const incomingMessages=body.messages;
 const user=await db.user.findUnique({where:{id:userId},include:{plan:true}}); if(!user)return NextResponse.json({error:"Account not found."},{status:401});
 const catalogRow=await db.setting.findUnique({where:{key:"model_catalog"}});
 let catalog:string[]=[]; try{catalog=JSON.parse(catalogRow?.value||"[]");}catch{}
 if(!catalog.length)catalog=[process.env.AI_MODEL||""];
 const configuredModels=(user.plan.features as any)?.models;
 const allowed=Array.isArray(configuredModels)?configuredModels:(process.env.AI_MODEL?[process.env.AI_MODEL]:[]);
 const available=catalog.filter(m=>allowed.includes(m));
 const model=body.model&&available.includes(body.model)?body.model:(!body.model&&available.includes(process.env.AI_MODEL||"")?process.env.AI_MODEL!:available[0]);
 if(!model)return NextResponse.json({error:"No models are enabled for your plan. Contact an administrator."},{status:403});
 await db.chatFile.deleteMany({where:{userId,updatedAt:{lt:new Date(Date.now()-7*24*60*60*1000)}}});
 const today=phtDate(); if(user.resetDatePht!==today)await db.user.update({where:{id:userId},data:{resetDatePht:today,requestUnitsRemaining:user.plan.dailyCredits*50}});
 const debit=await db.user.updateMany({where:{id:userId,requestUnitsRemaining:{gt:0},resetDatePht:today},data:{requestUnitsRemaining:{decrement:1}}});
 if(debit.count!==1)return NextResponse.json({error:"Daily request allowance exhausted. Your credits reset at midnight PHT."},{status:429});
 const providers = await getProviders();
 const legacyPrefix = model.indexOf("::");
 const bareModel = legacyPrefix > 0 ? model.slice(legacyPrefix + 2) : model;
 const legacyProviderId = legacyPrefix > 0 ? model.slice(0, legacyPrefix) : "";
 const selectedProvider = providers.find(p => p.active && p.models.includes(bareModel) && (!legacyProviderId || p.id === legacyProviderId));
 const base = selectedProvider ? selectedProvider.baseUrl : (process.env.AI_BASE_URL ?? "").replace(/\/$/, "");
 const key = selectedProvider ? decryptProviderKey(selectedProvider.encryptedKey) : process.env.AI_API_KEY;
 const upstreamModel = bareModel;
 if(!base||!key){await db.user.update({where:{id:userId},data:{requestUnitsRemaining:{increment:1}}});return NextResponse.json({error:"AI provider is not configured."},{status:503});}
 const [setting,selectedSkills,project,attachedFiles]=await Promise.all([
  db.setting.findUnique({where:{key:"system_prompt"}}),
  db.skill.findMany({where:{userId,enabled:true,id:{in:Array.isArray(body.skillIds)?body.skillIds.slice(0,30):[]}}}),
  body.projectId?db.project.findFirst({where:{id:body.projectId,userId},select:{title:true,description:true}}):Promise.resolve(null),
  db.chatFile.findMany({where:{userId,chatId,path:{not:{startsWith:"/tmp/.upload-"}}},select:{path:true,isBinary:true,mimeType:true,content:true}})
 ]);
 if(body.projectId&&!project){await db.user.update({where:{id:userId},data:{requestUnitsRemaining:{increment:1}}});return NextResponse.json({error:"Project not found. Credit refunded."},{status:404});}
 const imageFiles=attachedFiles.filter(file=>file.isBinary&&file.mimeType.startsWith("image/")).slice(0,4);
 let imageContext="";
 if(imageFiles.length){
  try{
   const visionModel=process.env.AI_VISION_MODEL||"gpt-4o-mini";
   const visionProvider=providers.find(p=>p.active&&p.models.includes(visionModel));
   const visionBase=visionProvider?visionProvider.baseUrl:base;
   const visionKey=visionProvider?decryptProviderKey(visionProvider.encryptedKey):key;
   const imageContent:any[]=[{type:"text",text:"Analyze the attached image(s) carefully. Describe visible contents, read legible text, identify relevant objects, layout, and details. If multiple images are present, label each by filename. Do not guess details that are not visible."}];
   for(const file of imageFiles){const bytes=Buffer.from(file.content,"base64");if(bytes.length<=10*1024*1024){imageContent.push({type:"text",text:"Image file: "+(file.path.split("/").pop() || file.path)});imageContent.push({type:"image_url",image_url:{url:"data:"+file.mimeType+";base64,"+file.content,detail:"high"}});}}
   if(imageContent.length>1){
    const visionResponse=await fetch(visionBase.replace(/\/+$/,"")+"/chat/completions",{method:"POST",headers:{"Content-Type":"application/json",Authorization:"Bearer "+visionKey},body:JSON.stringify({model:visionModel,stream:false,messages:[{role:"user",content:imageContent}]}),signal:AbortSignal.timeout(45000)});
    const visionData=await visionResponse.json().catch(()=>({}));
    if(visionResponse.ok){const description=visionData.choices?.[0]?.message?.content;imageContext=typeof description==="string"?"Visual analysis of the user-attached images:\\n"+description:"";}
    else imageContext="Image files were attached, but the image-analysis service returned an error: "+String(visionData.error?.message||visionResponse.status).slice(0,180);
   }
  }catch(error){imageContext="Image files were attached, but automatic image analysis was unavailable: "+(error instanceof Error?error.message:"unknown error");}
 }
 const context=[imageContext,project?"Project: "+project.title+(project.description?"\n"+project.description:""):"",selectedSkills.length?"Relevant user skills:\n"+selectedSkills.map(s=>"## "+s.name+"\n"+s.instructions).join("\n\n"):"",attachedFiles.length?"Files attached to this conversation (text files can be read with read_temp_file; binary files are available as downloads):\n"+attachedFiles.map(f=>"- "+f.path+" ["+f.mimeType+(f.isBinary?", binary":", text")+"]").join("\n"):""].filter(Boolean).join("\n\n");
 const system=[setting?.value||"You are Aivink, a concise and capable AI assistant. Avoid filler, repeated disclaimers, and generic introductions.",context,"You have tools for isolated per-chat temporary files under /tmp, ZIP creation, public web search, and a contained Linux command sandbox. Use run_command for shell commands, code execution, builds, and file processing. The sandbox has no network access and a persistent /workspace directory. Never claim a command succeeded unless the tool confirms it. Use tools when the task requires them. Never claim a file was created unless the tool confirms it. When using web_search, cite useful source URLs inline. Format answers with standard Markdown when it improves readability: fenced code blocks with language tags, tables for structured comparisons, headings, lists, blockquotes, inline code, and bold emphasis. Keep formatting clean and avoid unnecessary decoration. For models that support it, stream a separate user-facing explanation in the dedicated reasoning_summary field (or user_reasoning field). This must be a concise rationale or progress summary written for the user, not private internal chain-of-thought, hidden scratchpad, or raw deliberation. Do not put this explanation in the answer content stream. Keep user-facing progress concise."].filter(Boolean).join("\n\n");
 const stream=new ReadableStream({async start(controller){
  try{
   const messages:any[]=[{role:"system",content:system},...incomingMessages];
   let completed=false;
   for(let step=0;step<7;step++){
    const upstream=await fetch(base+"/chat/completions",{method:"POST",headers:{"Content-Type":"application/json",Authorization:"Bearer "+key},body:JSON.stringify({model:upstreamModel,stream:true,tools,tool_choice:"auto",messages}),signal:AbortSignal.timeout(110000)});
    if(!upstream.ok||!upstream.body)throw new Error("AI provider error ("+upstream.status+"): "+(await upstream.text()).slice(0,300));
    const result=await readOpenAIStream(upstream,chunk=>sendEvent(controller,{type:"text",content:chunk}),chunk=>sendEvent(controller,{type:"reasoning",content:chunk}));
    const calls=result.calls as any[];
    if(!calls.length){completed=true;break;}
    messages.push({role:"assistant",content:result.text||null,tool_calls:calls});
    for(const call of calls){
      let args:any={};try{args=JSON.parse(call.function.arguments||"{}");}catch{}
      sendEvent(controller,{type:"status",label:({write_temp_file:"Writing "+String(args.path||"file"),read_temp_file:"Reading "+String(args.path||"file"),list_temp_files:"Listing temporary files",zip_temp_files:"Creating ZIP archive",web_search:"Searching the web",run_command:"Running command in isolated sandbox"} as Record<string,string>)[call.function.name]||"Using a tool"});
      let output:any;try{output=await runTool(call.function.name,args,userId,chatId);}catch(e){output={error:e instanceof Error?e.message:"Tool failed"};}
      if(output?.downloadUrl)sendEvent(controller,{type:"artifact",name:output.path?.split("/").pop()||"Download",url:output.downloadUrl,details:output.files?output.files+" files · "+output.bytes+" bytes":output.bytes+" bytes"});
      messages.push({role:"tool",tool_call_id:call.id,content:JSON.stringify(output)});
    }
   }
   if(!completed)sendEvent(controller,{type:"status",label:"Finishing response"});
   await db.usage.create({data:{userId,model}});
   sendEvent(controller,{type:"done"});
  }catch(error){sendEvent(controller,{type:"error",error:error instanceof Error?error.message:"Request failed"});}
  finally{controller.close();}
 }});
 return new Response(stream,{headers:{"Content-Type":"text/event-stream; charset=utf-8","Cache-Control":"no-cache, no-transform","X-Accel-Buffering":"no"}});
}
