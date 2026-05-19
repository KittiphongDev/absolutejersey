import { NextRequest, NextResponse } from "next/server";
import { GoogleSpreadsheet } from "google-spreadsheet";

// ===== SECURITY: Spreadsheet ID from environment variable =====
const SPREADSHEET_ID =
  process.env.SPREADSHEET_ID ||
  "1atLil9SgvlQzJIr7cUvPkwi6Jn_1FcW_fC5XZdguj1I";

// ===== RATE LIMITING (stricter for password attempts) =====
const rateLimitMap = new Map<string, { count: number; resetTime: number }>();
const RATE_LIMIT_WINDOW_MS = 60 * 1000; // 1 minute
const RATE_LIMIT_MAX_REQUESTS = 10; // max 10 attempts per minute per IP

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
  jerseys: JerseyItem[];
}

// Order details returned after email verification
interface VerifiedOrderResult {
  name: string;
  orderId: string;
  faculty: string;
  year: string;
  quantity: string;
  contact: string;
  jerseys: JerseyItem[];
}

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
      if (process.env.GOOGLE_API_KEY) {
        const doc = new GoogleSpreadsheet(SPREADSHEET_ID, {
          apiKey: process.env.GOOGLE_API_KEY,
        });
        await doc.loadInfo();
        const sheet = doc.sheetsByIndex[0];
        const sheetRows = await sheet.getRows();

        orders = sheetRows.map((row) => {
          const headers = sheet.headerValues;
          const values: string[] = headers.map((h) => row.get(h) || "");
          return parseOrderFromValues(headers, values);
        });
      } else {
        throw new Error("No API key, using CSV fallback");
      }
    } catch {
      const csvUrl = `https://docs.google.com/spreadsheets/d/${SPREADSHEET_ID}/gviz/tq?tqx=out:csv`;
      const csvResponse = await fetch(csvUrl, { next: { revalidate: 60 } });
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

    // Email verified — return full order details (excluding email/phone/address)
    const result: VerifiedOrderResult = {
      name: order.name,
      orderId: order.orderId,
      faculty: order.faculty,
      year: order.year,
      quantity: order.quantity,
      contact: order.contact,
      jerseys: order.jerseys,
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

  const name = nameIdx >= 0 ? (values[nameIdx] || "").trim() : "";
  const orderId = orderIdIdx >= 0 ? (values[orderIdIdx] || "").trim() : "";
  const email = emailIdx >= 0 ? (values[emailIdx] || "").trim() : "";
  const faculty = facultyIdx >= 0 ? (values[facultyIdx] || "").trim() : "";
  const year = yearIdx >= 0 ? (values[yearIdx] || "").trim() : "";
  const phone = phoneIdx >= 0 ? (values[phoneIdx] || "").trim() : "";
  const quantity = quantityIdx >= 0 ? (values[quantityIdx] || "").trim() : "";
  const contact = contactIdx >= 0 ? (values[contactIdx] || "").trim() : "";

  const jerseys: JerseyItem[] = [];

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
        jerseys.push({
          color,
          size,
          generation,
          customName,
          number,
          faculty: jerseyFaculty,
        });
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
