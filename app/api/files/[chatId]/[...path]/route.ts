import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getSessionUserId } from "@/lib/session";
export const runtime="nodejs";
export async function GET(_request:NextRequest,context:{params:Promise<{chatId:string;path:string[]}>}) {
 const userId=await getSessionUserId();if(!userId)return NextResponse.json({error:"Unauthorized"},{status:401});
 const {chatId,path:segments}=await context.params;
 if(!/^[a-zA-Z0-9_-]{8,80}$/.test(chatId))return NextResponse.json({error:"Invalid chat."},{status:400});
 const path="/tmp/"+segments.join("/");
 const file=await db.chatFile.findUnique({where:{userId_chatId_path:{userId,chatId,path}}});
 if(!file)return NextResponse.json({error:"File not found."},{status:404});
 const bytes=file.isBinary?Buffer.from(file.content,"base64"):Buffer.from(file.content,"utf8");
 const filename=segments[segments.length-1]||"download";
 return new Response(new Uint8Array(bytes),{headers:{"Content-Type":file.mimeType,"Content-Length":String(bytes.length),"Content-Disposition":'attachment; filename="'+filename.replace(/[^a-zA-Z0-9._-]/g,"_")+'"',"Cache-Control":"private, no-store"}});
}
