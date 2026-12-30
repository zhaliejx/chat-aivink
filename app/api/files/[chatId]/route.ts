import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getSessionUserId } from "@/lib/session";
export const runtime="nodejs";
export async function GET(_request:Request,context:{params:Promise<{chatId:string}>}) {
 const userId=await getSessionUserId(); if(!userId)return NextResponse.json({error:"Unauthorized"},{status:401});
 const {chatId}=await context.params; if(!/^[a-zA-Z0-9_-]{8,80}$/.test(chatId))return NextResponse.json({error:"Invalid conversation."},{status:400});
 const files=await db.chatFile.findMany({where:{userId,chatId,updatedAt:{gte:new Date(Date.now()-7*24*60*60*1000)}},orderBy:{path:"asc"},select:{path:true,content:true,isBinary:true}});
 return NextResponse.json({files:files.map(f=>({path:f.path,bytes:f.isBinary?Math.floor(f.content.length*0.75):Buffer.byteLength(f.content),type:f.isBinary?"binary":"text"}))});
}
