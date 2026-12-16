import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { authorize, errorResponse, readBody } from "@/lib/http";
import { readSession, saveSession, withSessionLock } from "@/lib/store";
import { readSavedKey, saveKey } from "@/lib/key-store";
import { credentialScope } from "@/lib/provider-catalog";
import { AppError, agentConfigsSchema, apiKeysSchema, diagramKinds, providerSchema } from "@/lib/types";
import { draftInterviewAnswers, reasonableInterviewAnswers, saveInterviewDraft, transition, type WorkflowAction } from "@/lib/workflow";
import { closePlayground, inspectDatabase, openPlayground, runQuery, uploadSql } from "@/lib/database-playground";
import { generateSQL } from "@/lib/design";
import { designDraftTextOutputs } from "@/lib/design-documents";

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
    const body = await readBody(request, z.object({ action: z.enum(["save-interview-draft", "autofill", "reasonable-autofill", "intake", "interview", "selection", "design", "design-document", "revision", "diagram", "approve", "sql", "config", "database-open", "database-upload", "database-refresh", "database-query", "database-close"]), version: z.number().int().min(1).optional(), part: z.number().int().min(0).max(3).optional(), dbms: z.enum(["PostgreSQL", "MySQL", "SQLite", "SQL Server"]).optional(), sql: z.string().max(20000).optional(), answers: z.record(z.string(), z.string().max(12000)).optional(), request: z.string().max(12000).optional(), diagram: z.enum(diagramKinds).optional(), config: providerSchema.optional(), agentConfigs: agentConfigsSchema.optional(), apiKeys: apiKeysSchema.optional(), apiKey: z.string().max(1000).optional() }));
    const id = (await params).id;
    if (body.action.startsWith("database-")) {
      if (body.action === "database-close") { await closePlayground(id); return NextResponse.json({ closed: true }); }
      const current = await readSession(id);
      if (!current.completedStages.includes(6) || !current.design || !current.choice) throw new AppError("Complete SQL generation before opening the temporary database.", 409);
      if (body.action === "database-open") {
        if (!body.dbms) throw new AppError("Choose a database engine.");
        return NextResponse.json(await openPlayground(id, body.dbms));
      }
      if (body.action === "database-refresh") return NextResponse.json(await inspectDatabase(id));
      if (body.action === "database-query") {
        if (!body.dbms || !body.sql?.trim()) throw new AppError("Enter a query and select the open database.");
        return NextResponse.json({ results: await runQuery(id, body.dbms, body.sql) });
      }
      if (!body.dbms) throw new AppError("Choose a database engine.");
      const { schema, seed } = generateSQL(current.design, body.dbms);
      return NextResponse.json(await uploadSql(id, body.dbms, schema, seed));
    }
    return await withSessionLock(id, async () => {
      const session = await readSession(id);
      if (body.version === undefined || session.version !== body.version) throw new AppError("This workspace changed in another tab. Reload it before continuing.", 409);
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
        if (body.action === "reasonable-autofill") {
          const answers = await reasonableInterviewAnswers(session, apiKeys);
          saveInterviewDraft(session, answers);
          await saveSession(session);
          return NextResponse.json({ session, answers });
        }
        await transition(session, { ...body, action: body.action as WorkflowAction["action"], apiKeys });
      }
      catch (error) {
        original.logs = session.logs;
        if (session.designDraft) {
          original.designDraft = session.designDraft;
          original.designTextParts = designDraftTextOutputs(session.designDraft);
        }
        if (session.designTextParts) original.designTextParts = session.designTextParts;
        await saveSession(original);
        return NextResponse.json({ error: error instanceof Error ? error.message : "Stage failed.", session: original }, { status: error instanceof AppError ? error.status : 500 });
      }
      await saveSession(session);
      return NextResponse.json({ session });
    });
  } catch (error) { return errorResponse(error); }
}
