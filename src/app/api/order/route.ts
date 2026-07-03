import { NextRequest, NextResponse } from "next/server";
import { GoogleSpreadsheet } from "google-spreadsheet";
import { JWT } from "google-auth-library";

// ===== SECURITY: Spreadsheet ID from environment variable =====
const SPREADSHEET_ID =
  process.env.SPREADSHEET_ID ||
  "1atLil9SgvlQzJIr7cUvPkwi6Jn_1FcW_fC5XZdguj1I";

// ===== RATE LIMITING (stricter for password attempts) =====
const rateLimitMap = new Map<string, { count: number; resetTime: number }>();
const RATE_LIMIT_WINDOW_MS = 60 * 1000; // 1 minute
const RATE_LIMIT_MAX_REQUESTS = 10; // max 10 attempts per minute per IP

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

function isRateLimited(ip: string): boolean {
  const now = Date.now();
  const entry = rateLimitMap.get(ip);

  if (!entry || now > entry.resetTime) {
    rateLimitMap.set(ip, { count: 1, resetTime: now + RATE_LIMIT_WINDOW_MS });
    return false;
  }

  entry.count++;
  return entry.count > RATE_LIMIT_MAX_REQUESTS;
}

// Periodic cleanup
setInterval(() => {
  const now = Date.now();
  for (const [key, value] of rateLimitMap.entries()) {
    if (now > value.resetTime) {
      rateLimitMap.delete(key);
    }
  }
}, 5 * 60 * 1000);

// ===== INPUT SANITIZATION =====
function sanitizeInput(input: string): string {
  return input
    .replace(/[<>{}|\\^`]/g, "")
    .replace(/[\x00-\x1F\x7F]/g, "")
    .trim()
    .substring(0, 200);
}

// ===== TYPES =====
interface JerseyItem {
  color: string;
  size: string;
  generation: string;
  customName: string;
  number: string;
  faculty: string;
  isSeparate: boolean;
  separateBy: string;
  separateStatus: string;
  trackingId: string;
}

interface OrderRow {
  name: string;
  orderId: string;
  email: string;
  faculty: string;
  year: string;
  phone: string;
  quantity: string;
  contact: string;
  deliveryStatus: string;
  trackingId: string;
  separateFlags: string[];
  jerseys: JerseyItem[];
}

interface VerifiedOrderResult {
  name: string;
  orderId: string;
  faculty: string;
  year: string;
  quantity: string;
  contact: string;
  deliveryStatus: string;
  trackingId: string;
  jerseys: JerseyItem[];
}

const DELIVERY_SEP_SHEET_ID =
  process.env.DELIVERY_SEP_SHEET_ID ||
  "1IS8OgrJAeU0H4x1gHePYPayHtk_SJV1BKK_-sK8Jo7Q";

/**
 * POST /api/order
 * Body: { orderId: string, email: string }
 * Verifies the email matches the order, then returns full jersey details.
 */
export async function POST(request: NextRequest) {
  // Rate limiting
  const forwarded = request.headers.get("x-forwarded-for");
  const ip = forwarded?.split(",")[0]?.trim() || "unknown";

  if (isRateLimited(ip)) {
    return NextResponse.json(
      { error: "Too many attempts. Please wait a moment and try again." },
      { status: 429, headers: { "Retry-After": "60" } }
    );
  }

  // Parse body
  let body: { orderId?: string; email?: string };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { error: "Invalid request body" },
      { status: 400 }
    );
  }

  const { orderId, email } = body;

  if (!orderId || !email) {
    return NextResponse.json(
      { error: "Order ID and email are required" },
      { status: 400 }
    );
  }

  const cleanOrderId = sanitizeInput(orderId);
  const cleanEmail = sanitizeInput(email).toLowerCase();

  if (cleanOrderId.length === 0 || cleanEmail.length === 0) {
    return NextResponse.json(
      { error: "Invalid input" },
      { status: 400 }
    );
  }

  try {
    let orders: OrderRow[] = [];

    try {
      const auth = getServiceAuth();
      if (!auth) throw new Error("No service auth available");

      const doc = new GoogleSpreadsheet(SPREADSHEET_ID, auth);
      await doc.loadInfo();
      const sheet = doc.sheetsByIndex[0];
      
      // Fetch raw values using Google Sheets API to avoid duplicate headers error and gviz caching
      const token = await auth.getAccessToken();
      const encodedTitle = encodeURIComponent(sheet.title);
      const url = `https://sheets.googleapis.com/v4/spreadsheets/${SPREADSHEET_ID}/values/${encodedTitle}`;
      const res = await fetch(url, {
        headers: { Authorization: `Bearer ${token.token}` },
        cache: "no-store"
      });
      
      if (!res.ok) {
        const errorText = await res.text();
        throw new Error(`Google Sheets API failed: ${res.status} ${errorText}`);
      }
      
      const data = await res.json();
      
      if (data.values && data.values.length >= 2) {
        const headers = data.values[0].map((h: any) => String(h || "").trim());
        for (let i = 1; i < data.values.length; i++) {
          const rowValues = data.values[i].map((v: any) => String(v || "").trim());
          orders.push(parseOrderFromValues(headers, rowValues));
        }
      }
    } catch (apiError) {
      console.error("Sheets API error (fallback to CSV):", apiError);
      const csvUrl = `https://docs.google.com/spreadsheets/d/${SPREADSHEET_ID}/gviz/tq?tqx=out:csv`;
      const csvResponse = await fetch(csvUrl, { next: { revalidate: 10 } });
      const csvText = await csvResponse.text();
      orders = parseCSVToOrders(csvText);
    }

    // Find the order by ID
    const order = orders.find((o) => o.orderId === cleanOrderId);

    if (!order) {
      // Generic error — don't reveal if order exists or not
      return NextResponse.json(
        { error: "อีเมลไม่ถูกต้อง กรุณาลองใหม่" },
        { status: 401 }
      );
    }

    // Verify email matches (case-insensitive)
    if (order.email.toLowerCase() !== cleanEmail) {
      return NextResponse.json(
        { error: "อีเมลไม่ถูกต้อง กรุณาลองใหม่" },
        { status: 401 }
      );
    }

    // Email verified — enrich jerseys with separate delivery status
    const enrichedJerseys = [...order.jerseys];

    // Check if any jerseys are separated — if so, fetch status from delivery sheet
    const hasSeparated = enrichedJerseys.some((j) => j.isSeparate);
    if (hasSeparated) {
      try {
        const sepData = await fetchSeparateStatuses(order.orderId);
        for (const jersey of enrichedJerseys) {
          if (jersey.isSeparate) {
            const idx = enrichedJerseys.indexOf(jersey);
            const entry = sepData[idx + 1];
            jersey.separateStatus =
              entry?.status || "กำลังจัดเตรียมสินค้า";
            jersey.trackingId = entry?.trackingId || "";
          }
        }
      } catch (err) {
        console.error("Error fetching separate statuses:", err);
      }
    }

    const result: VerifiedOrderResult = {
      name: order.name,
      orderId: order.orderId,
      faculty: order.faculty,
      year: order.year,
      quantity: order.quantity,
      contact: order.contact,
      deliveryStatus: order.deliveryStatus,
      trackingId: order.trackingId,
      jerseys: enrichedJerseys,
    };

    return NextResponse.json({ order: result });
  } catch (error) {
    console.error("Error verifying order:", error);
    return NextResponse.json(
      { error: "An error occurred. Please try again later." },
      { status: 500 }
    );
  }
}

// ===== SHARED PARSERS (same as search route) =====

function parseCSVToOrders(csv: string): OrderRow[] {
  const lines = csv.split("\n").filter((line) => line.trim());
  if (lines.length < 2) return [];

  const headers = parseCSVLine(lines[0]);
  const orders: OrderRow[] = [];

  for (let i = 1; i < lines.length; i++) {
    const values = parseCSVLine(lines[i]);
    if (values.length < 5) continue;
    orders.push(parseOrderFromValues(headers, values));
  }

  return orders;
}

function parseOrderFromValues(headers: string[], values: string[]): OrderRow {
  const nameIdx = headers.findIndex(
    (h) => h.includes("ชื่อ") && h.includes("สกุล")
  );
  const orderIdIdx = headers.findIndex((h) => h === "Order_ID");
  const emailIdx = headers.findIndex((h) => h.includes("อีเมล"));
  const facultyIdx = headers.findIndex((h) => h === "คณะ");
  const yearIdx = headers.findIndex((h) => h.includes("ชั้นปี"));
  const phoneIdx = headers.findIndex((h) => h.includes("เบอร์โทร"));
  const quantityIdx = headers.findIndex((h) => h.includes("จำนวนเสื้อ"));
  const contactIdx = headers.findIndex((h) => h.includes("ช่องทางการติดต่อ"));
  const deliveryStatusIdx = headers.findIndex((h) => h.includes("สถานะการจัดส่ง"));
  const trackingIdIdx = headers.findIndex((h) => h === "Tracking_ID");

  const name = nameIdx >= 0 ? (values[nameIdx] || "").trim() : "";
  const orderId = orderIdIdx >= 0 ? (values[orderIdIdx] || "").trim() : "";
  const email = emailIdx >= 0 ? (values[emailIdx] || "").trim() : "";
  const faculty = facultyIdx >= 0 ? (values[facultyIdx] || "").trim() : "";
  const year = yearIdx >= 0 ? (values[yearIdx] || "").trim() : "";
  const phone = phoneIdx >= 0 ? (values[phoneIdx] || "").trim() : "";
  const quantity = quantityIdx >= 0 ? (values[quantityIdx] || "").trim() : "";
  const contact = contactIdx >= 0 ? (values[contactIdx] || "").trim() : "";
  const deliveryStatus = deliveryStatusIdx >= 0 ? (values[deliveryStatusIdx] || "").trim() : "";
  const trackingId = trackingIdIdx >= 0 ? (values[trackingIdIdx] || "").trim() : "";

  // Parse shirt_1 through shirt_10 flags
  const separateFlags: string[] = [];
  for (let i = 1; i <= 10; i++) {
    const flagIdx = headers.findIndex((h) => h === `shirt_${i}`);
    separateFlags.push(
      flagIdx >= 0 ? (values[flagIdx] || "").trim() : ""
    );
  }

  const jerseys: JerseyItem[] = [];
  let jerseyCount = 0;

  for (let col = 0; col < headers.length; col++) {
    const h = headers[col];
    if (h.startsWith("สีเสื้อ") || h.includes("Pick Your Color")) {
      const color = (values[col] || "").trim();
      const size = (values[col + 1] || "").trim();
      const generation = (values[col + 2] || "").trim();
      const customName = (values[col + 3] || "").trim();
      const number = (values[col + 4] || "").trim();
      const jerseyFaculty = (values[col + 5] || "").trim();

      if (color || size || customName || number) {
        const flagRaw = separateFlags[jerseyCount] || "";
        const isSep = flagRaw.toUpperCase().startsWith("T");
        const separateBy = isSep && flagRaw.includes(":") ? flagRaw.split(":").slice(1).join(":") : "";
        jerseys.push({
          color,
          size,
          generation,
          customName,
          number,
          faculty: jerseyFaculty,
          isSeparate: isSep,
          separateBy,
          separateStatus: "",
          trackingId: "",
        });
        jerseyCount++;
      }
    }
  }

  return {
    name,
    orderId,
    email,
    faculty,
    year,
    phone,
    quantity,
    contact,
    deliveryStatus,
    trackingId,
    separateFlags,
    jerseys,
  };
}

function parseCSVLine(line: string): string[] {
  const result: string[] = [];
  let current = "";
  let inQuotes = false;

  for (let i = 0; i < line.length; i++) {
    const char = line[i];
    if (char === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (char === "," && !inQuotes) {
      result.push(current);
      current = "";
    } else {
      current += char;
    }
  }
  result.push(current);

  return result;
}

// ===== FETCH SEPARATE DELIVERY STATUSES + TRACKING =====
interface SepDeliveryEntry {
  status: string;
  trackingId: string;
}

async function fetchSeparateStatuses(
  orderId: string
): Promise<Record<number, SepDeliveryEntry>> {
  const entries: Record<number, SepDeliveryEntry> = {};

  try {
    const csvUrl = `https://docs.google.com/spreadsheets/d/${DELIVERY_SEP_SHEET_ID}/gviz/tq?tqx=out:csv`;
    const res = await fetch(csvUrl, { next: { revalidate: 10 } });
    const csv = await res.text();
    const lines = csv.split("\n").filter((l) => l.trim());
    if (lines.length < 2) return statuses;

<<<<<<< Updated upstream
    const headers = parseCSVLine(lines[0]);
    const orderIdCol = headers.findIndex((h) => h.includes("Order_ID"));
    const shirtCol = headers.findIndex((h) => h.includes("เสื้อตัวที่"));
    const statusCol = headers.findIndex((h) => h.includes("สถานะการจัดส่ง"));
=======
    const token = await auth.getAccessToken();

    // First, get sheet metadata to find the sheet title
    const metaUrl = `https://sheets.googleapis.com/v4/spreadsheets/${DELIVERY_SEP_SHEET_ID}?fields=sheets.properties.title`;
    const metaRes = await fetch(metaUrl, {
      headers: { Authorization: `Bearer ${token.token}` },
      cache: "no-store",
    });
    if (!metaRes.ok) throw new Error(`Sheets metadata failed: ${metaRes.status}`);
    const metaData = await metaRes.json();
    const sheetTitle = metaData.sheets?.[0]?.properties?.title || "Sheet1";

    // Fetch all values from the sheet
    const encodedTitle = encodeURIComponent(sheetTitle);
    const url = `https://sheets.googleapis.com/v4/spreadsheets/${DELIVERY_SEP_SHEET_ID}/values/${encodedTitle}`;
    const res = await fetch(url, {
      headers: { Authorization: `Bearer ${token.token}` },
      cache: "no-store",
    });

    if (!res.ok) {
      const errorText = await res.text();
      throw new Error(`Google Sheets API failed: ${res.status} ${errorText}`);
    }

    const data = await res.json();
    if (!data.values || data.values.length < 2) return entries;

    const headers = data.values[0].map((h: unknown) => String(h || "").trim());
    const orderIdCol = headers.findIndex((h: string) => h.includes("Order_ID"));
    const shirtCol = headers.findIndex((h: string) => h.includes("เสื้อตัวที่"));
    const statusCol = headers.findIndex((h: string) => h.includes("สถานะการจัดส่ง"));
    const trackingCol = headers.findIndex((h: string) => h === "Tracking_ID");
>>>>>>> Stashed changes

    if (orderIdCol < 0 || shirtCol < 0 || statusCol < 0) return entries;

    for (let i = 1; i < lines.length; i++) {
      const vals = parseCSVLine(lines[i]);
      if ((vals[orderIdCol] || "").trim() === orderId) {
        const shirtNums = (vals[shirtCol] || "")
          .split(",")
<<<<<<< Updated upstream
          .map((s) => parseInt(s.trim()))
          .filter((n) => !isNaN(n));
        const status = (vals[statusCol] || "").trim();
=======
          .map((s: string) => parseInt(s.trim()))
          .filter((n: number) => !isNaN(n));
        const status = (vals[statusCol] || "");
        const tracking = trackingCol >= 0 ? (vals[trackingCol] || "") : "";
>>>>>>> Stashed changes
        for (const num of shirtNums) {
          entries[num] = { status, trackingId: tracking };
        }
      }
    }
  } catch (err) {
    console.error("Error fetching separate statuses:", err);
  }

  return entries;
}
