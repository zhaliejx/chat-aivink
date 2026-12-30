import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getSessionUserId } from "@/lib/session";
import { getProviders } from "@/lib/providers";
export async function GET() {
 const id=await getSessionUserId(); if(!id)return NextResponse.json({error:"Unauthorized"},{status:401});
 const user=await db.user.findUnique({where:{id},include:{plan:true}}); if(!user)return NextResponse.json({error:"Unauthorized"},{status:401});
 const [row,providers]=await Promise.all([db.setting.findUnique({where:{key:"model_catalog"}}),getProviders()]);
 let catalog:string[]=[];try{catalog=JSON.parse(row?.value||"[]");}catch{}
 if(!catalog.length&&process.env.AI_MODEL)catalog=[process.env.AI_MODEL];
 const providers=await getProviders();
 const normalize=(model:string)=>{const split=model.indexOf("::");return split>0&&providers.some(p=>p.id===model.slice(0,split))?model.slice(split+2):model;};
 catalog=[...new Set(catalog.map(normalize))];
 const configured=(user.plan.features as any)?.models;
 const allowed=Array.isArray(configured)?[...new Set(configured.map(normalize))]:(process.env.AI_MODEL?[process.env.AI_MODEL]:[]);
 const models=catalog.filter(model=>allowed.includes(model));
 const modelOptions=models.map(id=>{const provider=providers.find(p=>p.active&&p.models.includes(id));return {id,name:id,provider:provider?.name||"Aivink default"};});
 return NextResponse.json({models,modelOptions,defaultModel:allowed.includes(process.env.AI_MODEL||"")?process.env.AI_MODEL:null});
}
