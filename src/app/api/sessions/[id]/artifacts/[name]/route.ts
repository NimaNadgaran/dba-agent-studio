import { NextRequest } from "next/server";
import { authorize, errorResponse } from "@/lib/http";
import { readSession } from "@/lib/store";
import { AppError } from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
type Params = { params: Promise<{ id: string; name: string }> };

export async function GET(request: NextRequest, { params }: Params) {
  try {
    authorize(request);
    const { id, name } = await params;
    if (!/^[a-z][a-z0-9_.-]+$/.test(name)) throw new AppError("Invalid artifact filename.");
    const session = await readSession(id);
    const artifact = session.artifacts[name];
    if (!artifact) throw new AppError("Artifact not found.", 404);
    if (artifact.encoding === "base64") {
      return new Response(Buffer.from(artifact.content, "base64") as BodyInit, {
        headers: { "Content-Type": artifact.mime || "application/octet-stream", "Content-Disposition": `inline; filename="${name}"`, "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" },
      });
    }
    return new Response(artifact.content, {
      headers: { "Content-Type": artifact.mime || "text/plain; charset=utf-8", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" },
    });
  } catch (error) { return errorResponse(error); }
}
