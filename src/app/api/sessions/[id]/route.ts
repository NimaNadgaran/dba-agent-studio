import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { authorize, errorResponse, readBody } from "@/lib/http";
import { readSession, saveSession, withSessionLock } from "@/lib/store";
import { readSavedKey, saveKey } from "@/lib/key-store";
import { credentialScope } from "@/lib/provider-catalog";
import { AppError, agentConfigsSchema, apiKeysSchema, diagramKinds, providerSchema } from "@/lib/types";
import { draftInterviewAnswers, saveInterviewDraft, transition } from "@/lib/workflow";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 600;
type Params = { params: Promise<{ id: string }> };
export async function GET(request: NextRequest, { params }: Params) {
  try { authorize(request); return NextResponse.json({ session: await readSession((await params).id) }); } catch (error) { return errorResponse(error); }
}
export async function POST(request: NextRequest, { params }: Params) {
  try {
    authorize(request);
    const body = await readBody(request, z.object({ action: z.enum(["save-interview-draft", "autofill", "intake", "interview", "selection", "design", "revision", "diagram", "approve", "sql", "config"]), version: z.number().int().min(1), answers: z.record(z.string(), z.string().max(12000)).optional(), request: z.string().max(12000).optional(), diagram: z.enum(diagramKinds).optional(), config: providerSchema.optional(), agentConfigs: agentConfigsSchema.optional(), apiKeys: apiKeysSchema.optional(), apiKey: z.string().max(1000).optional() }));
    const id = (await params).id;
    return await withSessionLock(id, async () => {
      const session = await readSession(id);
      if (session.version !== body.version) throw new AppError("This workspace changed in another tab. Reload it before continuing.", 409);
      const providedKeys = body.apiKeys ?? (body.apiKey ? { [credentialScope(session.config)]: body.apiKey } : {});
      const providedKey = providedKeys[credentialScope(session.config)] || Object.values(providedKeys)[0];
      if (providedKey) await saveKey(credentialScope(session.config), providedKey);
      const savedKey = await readSavedKey();
      const apiKeys = { ...(savedKey ? { [savedKey.scope]: savedKey.key } : {}), ...providedKeys };
      if (body.action === "save-interview-draft") {
        saveInterviewDraft(session, body.answers ?? {});
        await saveSession(session);
        return NextResponse.json({ session });
      }
      if ((body.action === "interview" || body.action === "autofill") && body.answers) saveInterviewDraft(session, body.answers);
      const original = structuredClone(session);
      try {
        if (body.action === "autofill") {
          const answers = await draftInterviewAnswers(session, session.interview.draftAnswers, apiKeys);
          saveInterviewDraft(session, answers);
          await saveSession(session);
          return NextResponse.json({ session, answers });
        }
        await transition(session, { ...body, action: body.action, apiKeys });
      }
      catch (error) {
        original.logs = session.logs;
        if (session.designDraft) original.designDraft = session.designDraft;
        await saveSession(original);
        return NextResponse.json({ error: error instanceof Error ? error.message : "Stage failed.", session: original }, { status: error instanceof AppError ? error.status : 500 });
      }
      await saveSession(session);
      return NextResponse.json({ session });
    });
  } catch (error) { return errorResponse(error); }
}
