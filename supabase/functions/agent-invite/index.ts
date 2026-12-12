import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  try {
    if (req.method !== "POST") throw Object.assign(new Error("طريقة الطلب غير مدعومة"), { status: 405 });
    const url = Deno.env.get("SUPABASE_URL")!;
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const admin = createClient(url, serviceKey);
    const auth = req.headers.get("Authorization");
    if (!auth) throw Object.assign(new Error("غير مصرح"), { status: 401 });
    const token = auth.replace(/^Bearer\s+/i, "");
    const { data: { user: caller }, error: authError } = await admin.auth.getUser(token);
    if (authError || !caller) throw Object.assign(new Error("جلسة الدخول غير صالحة"), { status: 401 });

    const { data: staff } = await admin.from("staff_profiles")
      .select("role,active").eq("user_id", caller.id).maybeSingle();
    if (!staff?.active || !["super_admin", "manager", "agents"].includes(staff.role)) {
      throw Object.assign(new Error("ليس لديك صلاحية تفعيل المتعهدين"), { status: 403 });
    }

    const body = await req.json();
    const agentId = String(body.agent_id || "").trim();
    if (!agentId) throw new Error("معرّف المتعهد مطلوب.");

    const { data: agent, error: agentError } = await admin.from("agents")
      .select("id,full_name,email,status,user_id,application_id")
      .eq("id", agentId).maybeSingle();
    if (agentError) throw agentError;
    if (!agent) throw Object.assign(new Error("ملف المتعهد غير موجود"), { status: 404 });
    if (agent.user_id) throw Object.assign(new Error("لدى هذا المتعهد حساب دخول مرتبط مسبقاً"), { status: 409 });
    if (agent.status !== "pending") throw Object.assign(new Error("لا يمكن تفعيل هذا المتعهد قبل اكتمال المراجعة"), { status: 409 });
    if (!agent.email) throw new Error("البريد الإلكتروني غير مسجل لهذا المتعهد.");

    if (agent.application_id) {
      const { data: application, error: appError } = await admin.from("agent_applications")
        .select("status").eq("id", agent.application_id).maybeSingle();
      if (appError) throw appError;
      if (!application || application.status !== "approved") {
        throw Object.assign(new Error("يجب اعتماد طلب الانضمام أولاً"), { status: 409 });
      }
    }

    const redirectTo = "https://qawafialharamainiq.com/agent.html";
    const { data: invitation, error: inviteError } = await admin.auth.admin.inviteUserByEmail(
      agent.email,
      { data: { full_name: agent.full_name, account_type: "agent", agent_id: agent.id }, redirectTo }
    );
    if (inviteError) throw Object.assign(new Error("تعذر إرسال الدعوة: " + inviteError.message), { status: 400 });
    const invitedUserId = invitation.user?.id;
    if (!invitedUserId) throw new Error("أُرسلت الدعوة لكن تعذر استلام معرّف الحساب.");

    const { data: updated, error: updateError } = await admin.from("agents")
      .update({ user_id: invitedUserId, status: "active", tier: "approved", updated_at: new Date().toISOString() })
      .eq("id", agent.id).is("user_id", null).select("id").maybeSingle();
    if (updateError || !updated) {
      await admin.auth.admin.deleteUser(invitedUserId);
      throw updateError || new Error("تعذر ربط حساب الدخول بملف المتعهد.");
    }

    return new Response(JSON.stringify({ ok: true, message: "تم إرسال دعوة تفعيل الحساب.", agent_id: agent.id }), {
      status: 200, headers: { ...cors, "Content-Type": "application/json" },
    });
  } catch (error) {
    const status = error?.status || 400;
    return new Response(JSON.stringify({ error: error?.message || "تعذر تفعيل المتعهد." }), {
      status, headers: { ...cors, "Content-Type": "application/json" },
    });
  }
});
