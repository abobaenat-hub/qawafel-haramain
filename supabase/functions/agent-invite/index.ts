import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};


async function sendZohoMail(to: string, subject: string, html: string) {
  const clientId = Deno.env.get("ZOHO_CLIENT_ID") || "";
  const clientSecret = Deno.env.get("ZOHO_CLIENT_SECRET") || "";
  const refreshToken = Deno.env.get("ZOHO_REFRESH_TOKEN") || "";
  if (!clientId || !clientSecret || !refreshToken) throw new Error("Zoho OAuth secrets are missing");

  const configuredRaw = Deno.env.get("ZOHO_ACCOUNTS_SERVER") || "";\n  const configuredDc = configuredRaw.endsWith("/") ? configuredRaw.slice(0, -1) : configuredRaw;
  const dc = [
    configuredDc,
    "https://accounts.zoho.com",
    "https://accounts.zoho.eu",
    "https://accounts.zoho.in",
    "https://accounts.zoho.sa",
    "https://accounts.zoho.ae",
    "https://accounts.zoho.com.au",
    "https://accounts.zoho.jp",
    "https://accounts.zohocloud.ca",
    "https://accounts.zoho.com.cn",
    "https://accounts.zoho.uk"
  ].filter((v, i, arr) => v && arr.indexOf(v) === i);

  let tokenData: any = null;
  let apiBase = "https://mail.zoho.com";
  const errors: string[] = [];
  for (const base of dc) {
    const u = new URL(base + "/oauth/v2/token");
    u.searchParams.set("grant_type", "refresh_token");
    u.searchParams.set("refresh_token", refreshToken);
    u.searchParams.set("client_id", clientId);
    u.searchParams.set("client_secret", clientSecret);
    const r = await fetch(u.toString(), {
      method: "POST",
      headers: { Accept: "application/json", "User-Agent": "Qawafel-Haramain-Zoho-Mail/1.3" }
    });
    const raw = await r.text();
    let j: any = null;
    try { j = JSON.parse(raw); } catch {}
    if (r.ok && j?.access_token) {
      tokenData = j;
      apiBase = String(j.api_domain || apiBase);\n      if (apiBase.endsWith("/")) apiBase = apiBase.slice(0, -1);
      break;
    }
    errors.push(new URL(base).hostname + ":" + r.status + ":" + String(j?.error || raw.slice(0, 100)));
  }
  if (!tokenData?.access_token) {
    throw new Error("Zoho OAuth failed across data centers: " + errors.join(" | ").slice(0, 700));
  }

  const authHeaders = { Authorization: "Zoho-oauthtoken " + String(tokenData.access_token), Accept: "application/json" };
  const accountsResponse = await fetch(apiBase + "/api/accounts", { headers: authHeaders });
  const accountsData = await accountsResponse.json().catch(() => ({}));
  if (!accountsResponse.ok) throw new Error("Zoho account lookup failed: " + accountsResponse.status);
  const mailbox = (accountsData.data || []).find((x: any) =>
    [x.primaryEmailAddress, x.mailboxAddress, x.emailAddress].some((v: any) =>
      String(v || "").toLowerCase() === "business@qawafialharamainiq.com"
    )
  );
  const accountId = mailbox?.accountId ?? mailbox?.account_id ?? mailbox?.id;
  if (!accountId) throw new Error("Zoho sender mailbox was not found");

  const sendResponse = await fetch(apiBase + "/api/accounts/" + encodeURIComponent(String(accountId)) + "/messages", {
    method: "POST",
    headers: { ...authHeaders, "Content-Type": "application/json" },
    body: JSON.stringify({
      fromAddress: "business@qawafialharamainiq.com",
      toAddress: to,
      subject,
      content: html,
      mailFormat: "html",
      askReceipt: "no"
    })
  });
  const sendData = await sendResponse.json().catch(() => ({}));
  if (!sendResponse.ok || (sendData.status?.code && Number(sendData.status.code) !== 200)) {
    throw new Error("Zoho send failed: " + String(sendData.status?.description || sendResponse.status));
  }
  return { messageId: sendData.data?.messageId || null };
}

function welcomeHtml(name: string, isTest = false) {
  const safeName = String(name || "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));
  const title = isTest ? "اختبار اتصال البريد الإلكتروني" : "مرحباً بك في شبكة شركاء قوافل الحرمين";
  const body = isTest
    ? "هذه رسالة تجريبية للتأكد من أن منصة قوافل الحرمين تستطيع الإرسال من بريدها الرسمي."
    : "تم إرسال رسالة منفصلة إلى بريدك الإلكتروني تتضمن رابط تفعيل حسابك. يرجى فتح رسالة التفعيل وإكمال إعداد كلمة المرور.";
  return `<!doctype html><html lang="ar" dir="rtl"><body style="margin:0;background:#f4f5f6;font-family:Tahoma,Arial,sans-serif;color:#253746;padding:28px"><div style="max-width:620px;margin:auto;background:#fff;border:1px solid #e3e9ee;border-radius:14px;overflow:hidden"><div style="background:#182b3f;color:#fff;padding:24px;text-align:center"><div style="font-size:22px;font-weight:bold">قوافل الحرمين للحج والعمرة</div><div style="color:#e7d2b3;margin-top:8px">شبكة الشركاء</div></div><div style="padding:28px;line-height:2"><h2 style="color:#182b3f;margin-top:0">${title}</h2><p>الأستاذ/ ${safeName || "المستخدم"} المحترم،</p><p>${body}</p><p>مع خالص التحية،<br><b>إدارة قوافل الحرمين</b></p></div><div style="background:#f8f8f8;padding:14px;text-align:center;color:#718390;font-size:12px">business@qawafialharamainiq.com</div></div></body></html>`;
}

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

    if (body.action === "test_zoho") {
      if (!caller.email) throw new Error("تعذر تحديد بريد الموظف الحالي.");
      try {
        const sent = await sendZohoMail(caller.email, "اختبار بريد قوافل الحرمين", welcomeHtml(caller.email, true));
        return new Response(JSON.stringify({ ok: true, test_email_sent: true, to: caller.email, from: "business@qawafialharamainiq.com", message_id: sent.messageId }), {
          status: 200, headers: { ...cors, "Content-Type": "application/json" },
        });
      } catch (mailError) {
        const diagnostic = mailError instanceof Error ? mailError.message : String(mailError);
        console.error("Zoho test email diagnostic:", diagnostic);
        return new Response(JSON.stringify({ ok: false, error: "فشل إرسال البريد التجريبي", diagnostic }), {
          status: 200, headers: { ...cors, "Content-Type": "application/json" },
        });
      }
    }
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


    let zohoEmailSent = false;
    let zohoEmailWarning: string | null = null;
    try {
      await sendZohoMail(
        agent.email,
        "مرحباً بك في شبكة شركاء قوافل الحرمين",
        welcomeHtml(agent.full_name)
      );
      zohoEmailSent = true;
    } catch (mailError) {
      console.error("Zoho welcome email failed after agent activation", mailError);
      zohoEmailWarning = "تم تفعيل الحساب وإرسال دعوة الدخول، لكن تعذر إرسال رسالة الترحيب من بريد قوافل الحرمين.";
    }

    return new Response(JSON.stringify({ ok: true, message: "تم إرسال دعوة تفعيل الحساب.", agent_id: agent.id, zoho_email_sent: zohoEmailSent, zoho_email_warning: zohoEmailWarning }), {
      status: 200, headers: { ...cors, "Content-Type": "application/json" },
    });
  } catch (error) {
    const status = error?.status || 400;
    return new Response(JSON.stringify({ error: error?.message || "تعذر تفعيل المتعهد." }), {
      status, headers: { ...cors, "Content-Type": "application/json" },
    });
  }
});
