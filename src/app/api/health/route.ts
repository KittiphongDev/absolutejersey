import { NextResponse } from "next/server";
import { GoogleSpreadsheet } from "google-spreadsheet";
import { JWT } from "google-auth-library";

// Used by CI to verify the deployment (env + Google Sheets connectivity)
// before the production domain is promoted to it.
export const dynamic = "force-dynamic";

const REQUIRED_ENV_VARS = [
  "SPREADSHEET_ID",
  "GOOGLE_CLIENT_EMAIL",
  "GOOGLE_PRIVATE_KEY",
  "DELIVERY_SEP_SHEET_ID",
] as const;

// ===== AUTH HELPER =====
function getServiceAuth() {
  const email = process.env.GOOGLE_CLIENT_EMAIL?.replace(/^["']|["']$/g, "");
  let key = process.env.GOOGLE_PRIVATE_KEY || "";
  key = key.replace(/\\n/g, "\n").replace(/^["']|["']$/g, "").trim();

  if (!email || !key) return null;
  return new JWT({
    email,
    key,
    scopes: ["https://www.googleapis.com/auth/spreadsheets.readonly"],
  });
}

async function canReadSheet(sheetId: string, auth: JWT): Promise<boolean> {
  try {
    const doc = new GoogleSpreadsheet(sheetId, auth);
    await doc.loadInfo();
    return true;
  } catch (error) {
    console.error("Health check: failed to read sheet:", error);
    return false;
  }
}

export async function GET() {
  const missingEnv = REQUIRED_ENV_VARS.filter((name) => !process.env[name]);

  const checks = {
    env: missingEnv.length === 0,
    mainSheet: false,
    deliverySheet: false,
  };

  const auth = getServiceAuth();
  if (auth) {
    const [mainSheet, deliverySheet] = await Promise.all([
      process.env.SPREADSHEET_ID
        ? canReadSheet(process.env.SPREADSHEET_ID, auth)
        : Promise.resolve(false),
      process.env.DELIVERY_SEP_SHEET_ID
        ? canReadSheet(process.env.DELIVERY_SEP_SHEET_ID, auth)
        : Promise.resolve(false),
    ]);
    checks.mainSheet = mainSheet;
    checks.deliverySheet = deliverySheet;
  }

  const ok = Object.values(checks).every(Boolean);

  // ===== SECURITY: Only expose pass/fail booleans (no IDs, emails, or error details) =====
  return NextResponse.json({ ok, checks }, { status: ok ? 200 : 503 });
}
