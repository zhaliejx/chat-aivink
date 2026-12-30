import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getSessionUserId } from "@/lib/session";
export async function GET() {
 const id=await getSessionUserId(); if(!id)return NextResponse.json({error:"Unauthorized"},{status:401});
 const user=await db.user.findUnique({where:{id},include:{plan:true}}); if(!user)return NextResponse.json({error:"Unauthorized"},{status:401});
 const row=await db.setting.findUnique({where:{key:"model_catalog"}});
 let catalog:string[]=[];try{catalog=JSON.parse(row?.value||"[]");}catch{}
 if(!catalog.length&&process.env.AI_MODEL)catalog=[process.env.AI_MODEL];
 const allowed=Array.isArray((user.plan.features as any)?.models)?(user.plan.features as any).models as string[]:[];
 return NextResponse.json({models:catalog.filter(model=>allowed.includes(model)),defaultModel:allowed.includes(process.env.AI_MODEL||"")?process.env.AI_MODEL:null});
}
