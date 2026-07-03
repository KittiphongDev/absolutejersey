import { NextRequest, NextResponse } from "next/server";
import { GoogleSpreadsheet } from "google-spreadsheet";
import { JWT } from "google-auth-library";

// ===== SECURITY: Spreadsheet ID from environment variable =====
const SPREADSHEET_ID =
  process.env.SPREADSHEET_ID ||
  "1atLil9SgvlQzJIr7cUvPkwi6Jn_1FcW_fC5XZdguj1I";

// ===== RATE LIMITING =====
// Simple in-memory rate limiter (per IP, resets on server restart)
const rateLimitMap = new Map<string, { count: number; resetTime: number }>();
const RATE_LIMIT_WINDOW_MS = 60 * 1000; // 1 minute window
const RATE_LIMIT_MAX_REQUESTS = 15; // max 15 requests per minute per IP

function isRateLimited(ip: string): boolean {
  const now = Date.now();
  const entry = rateLimitMap.get(ip);

  if (!entry || now > entry.resetTime) {
    rateLimitMap.set(ip, { count: 1, resetTime: now + RATE_LIMIT_WINDOW_MS });
    return false;
  }

  entry.count++;
  if (entry.count > RATE_LIMIT_MAX_REQUESTS) {
    return true;
  }

  return false;
}

// Periodic cleanup of expired entries (prevent memory leak)
setInterval(() => {
  const now = Date.now();
  for (const [key, value] of rateLimitMap.entries()) {
    if (now > value.resetTime) {
      rateLimitMap.delete(key);
    }
  }
}, 5 * 60 * 1000); // cleanup every 5 minutes

// ===== INPUT SANITIZATION =====
const MAX_QUERY_LENGTH = 100;
// Strip dangerous characters (prevent injection in any downstream use)
function sanitizeInput(input: string): string {
  return input
    .replace(/[<>{}|\\^`]/g, "") // strip HTML/shell-dangerous chars
    .replace(/[\x00-\x1F\x7F]/g, "") // strip control characters
    .trim()
    .substring(0, MAX_QUERY_LENGTH);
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

// Search results only expose name + orderId (no details until verified)
interface SearchResult {
  name: string;
  orderId: string;
}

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

export async function GET(request: NextRequest) {
  // ===== Rate limiting check =====
  const forwarded = request.headers.get("x-forwarded-for");
  const ip = forwarded?.split(",")[0]?.trim() || "unknown";

  if (isRateLimited(ip)) {
    return NextResponse.json(
      { error: "Too many requests. Please wait a moment and try again." },
      {
        status: 429,
        headers: { "Retry-After": "60" },
      }
    );
  }

  const searchParams = request.nextUrl.searchParams;
  const rawQuery = searchParams.get("q");

  if (!rawQuery || rawQuery.trim().length === 0) {
    return NextResponse.json(
      { error: "Search query is required" },
      { status: 400 }
    );
  }

  // ===== Sanitize input =====
  const query = sanitizeInput(rawQuery);

  if (query.length < 3) {
    return NextResponse.json(
      { error: "Search query must be at least 3 characters" },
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
        const headers = data.values[0].map((h: unknown) => String(h || "").trim());
        for (let i = 1; i < data.values.length; i++) {
          const rowValues = data.values[i].map((v: unknown) => String(v || "").trim());
          orders.push(parseOrderFromValues(headers, rowValues));
        }
      }
    } catch (apiError) {
      console.error("Sheets API error (fallback to CSV):", apiError);
      // Fallback: fetch public CSV directly (works for public sheets)
      const csvUrl = `https://docs.google.com/spreadsheets/d/${SPREADSHEET_ID}/gviz/tq?tqx=out:csv`;
      const csvResponse = await fetch(csvUrl, { next: { revalidate: 10 } });
      const csvText = await csvResponse.text();
      orders = parseCSVToOrders(csvText);
    }

    // Search by exact order ID (case-insensitive)
    const searchNormalized = query.toLowerCase().replace(/\s+/g, "");
    const results = orders.filter((order) => {
      const orderIdNormalized = order.orderId
        .trim()
        .toLowerCase()
        .replace(/\s+/g, "");
      return orderIdNormalized === searchNormalized;
    });

    // ===== SECURITY: Only return name + orderId in search results =====
    // Jersey details require email verification via /api/order
    const searchResults: SearchResult[] = results.map((order) => ({
      name: order.name,
      orderId: order.orderId,
    }));

    return NextResponse.json({
      results: searchResults,
      total: searchResults.length,
      query,
    });
  } catch (error) {
    console.error("Error fetching spreadsheet:", error);
    // Don't leak internal error details to client
    return NextResponse.json(
      { error: "An error occurred. Please try again later." },
      { status: 500 }
    );
  }
}

/**
 * Parse CSV into orders, properly handling duplicate column headers
 * by using positional indexing for the jersey columns.
 */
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

/**
 * Parse a single order row from headers and values arrays.
 * This handles duplicate headers by using column index positions.
 */
function parseOrderFromValues(headers: string[], values: string[]): OrderRow {
  // Find the index of fixed columns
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

  // Find all jersey column groups by scanning for the color header pattern
  // Each jersey group has 6 consecutive columns:
  //   สีเสื้อ, ไซซ์, (1) เลขรุ่น, (2) ชื่อหลังเสื้อ, (3) หมายเลข, (4) คณะ
  const jerseys: JerseyItem[] = [];

  for (let col = 0; col < headers.length; col++) {
    const h = headers[col];
    if (h.startsWith("สีเสื้อ") || h.includes("Pick Your Color")) {
      // This is the start of a jersey group
      const color = (values[col] || "").trim();
      const size = (values[col + 1] || "").trim();
      const generation = (values[col + 2] || "").trim();
      const customName = (values[col + 3] || "").trim();
      const number = (values[col + 4] || "").trim();
      const jerseyFaculty = (values[col + 5] || "").trim();

      // Only add if at least one relevant field has data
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
