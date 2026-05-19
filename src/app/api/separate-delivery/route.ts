import { NextRequest, NextResponse } from "next/server";
import { JWT } from "google-auth-library";
import { GoogleSpreadsheet } from "google-spreadsheet";

// ===== CONFIG =====
const DELIVERY_SEP_SHEET_ID =
  process.env.DELIVERY_SEP_SHEET_ID ||
  "1IS8OgrJAeU0H4x1gHePYPayHtk_SJV1BKK_-sK8Jo7Q";

// ===== RATE LIMITING =====
const rateLimitMap = new Map<string, { count: number; resetTime: number }>();
const RATE_LIMIT_WINDOW_MS = 60 * 1000;
const RATE_LIMIT_MAX = 5; // max 5 submissions per minute

function isRateLimited(ip: string): boolean {
  const now = Date.now();
  const entry = rateLimitMap.get(ip);
  if (!entry || now > entry.resetTime) {
    rateLimitMap.set(ip, { count: 1, resetTime: now + RATE_LIMIT_WINDOW_MS });
    return false;
  }
  entry.count++;
  return entry.count > RATE_LIMIT_MAX;
}

setInterval(() => {
  const now = Date.now();
  for (const [key, value] of rateLimitMap.entries()) {
    if (now > value.resetTime) rateLimitMap.delete(key);
  }
}, 5 * 60 * 1000);

// ===== SANITIZE =====
function sanitize(input: string): string {
  return input
    .replace(/[<>{}|\\^`]/g, "")
    // Strip control characters but allow newline (\x0A) and carriage return (\x0D)
    .replace(/[\x00-\x09\x0B\x0C\x0E-\x1F\x7F]/g, "")
    .trim()
    .substring(0, 2000);
}

// ===== AUTH HELPER =====
function getServiceAuth() {
  const email = process.env.GOOGLE_CLIENT_EMAIL?.replace(/^["']|["']$/g, "");
  // Handle newlines in the private key from the .env file and remove any surrounding quotes
  let key = process.env.GOOGLE_PRIVATE_KEY || "";
  key = key.replace(/\\n/g, "\n").replace(/^["']|["']$/g, "").trim();

  if (!email || !key) {
    throw new Error("Missing Google Service Account credentials in environment variables.");
  }

  return new JWT({
    email,
    key,
    scopes: [
      "https://www.googleapis.com/auth/spreadsheets",
      "https://www.googleapis.com/auth/drive.file",
    ],
  });
}

// ===== UPLOAD SLIP VIA GOOGLE APPS SCRIPT =====
const APPS_SCRIPT_URL = process.env.APPS_SCRIPT_UPLOAD_URL || "";

async function uploadSlipToDrive(
  fileBuffer: Buffer,
  fileName: string,
  mimeType: string
): Promise<string> {
  if (!APPS_SCRIPT_URL) {
    throw new Error("Apps Script upload URL not configured");
  }

  const base64Data = fileBuffer.toString("base64");

  // Google Apps Script Web Apps return a 302 redirect; fetch follows it by default
  const response = await fetch(APPS_SCRIPT_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    redirect: "follow",
    body: JSON.stringify({
      image: base64Data,
      fileName,
      mimeType,
    }),
  });

  // Read as text first (in case response is not valid JSON)
  const responseText = await response.text();
  console.log("Apps Script response status:", response.status);
  console.log("Apps Script response:", responseText.substring(0, 500));

  // If we got a 200, the image was likely saved even if the response has issues
  if (response.status === 200) {
    let data;
    try {
      data = JSON.parse(responseText);
      // Apps Script sometimes double-encodes JSON
      if (typeof data === "string") {
        data = JSON.parse(data);
      }
      if (data.success && data.url) {
        return data.url;
      }
    } catch {
      // Parse failed but 200 means the script executed
    }
    // 200 status = script ran = image likely saved, but we don't have the URL
    // Return the filename so the shop owner can easily search for it in Drive
    return fileName;
  }

  throw new Error(`Upload failed with status ${response.status}`);
}

/**
 * POST /api/separate-delivery
 * Accepts multipart/form-data with delivery info + slip image
 * Supports multiple jerseys in one submission
 */
export async function POST(request: NextRequest) {
  const forwarded = request.headers.get("x-forwarded-for");
  const ip = forwarded?.split(",")[0]?.trim() || "unknown";

  if (isRateLimited(ip)) {
    return NextResponse.json(
      { error: "Too many requests. Please wait a moment." },
      { status: 429, headers: { "Retry-After": "60" } }
    );
  }

  try {
    const formData = await request.formData();

    const orderId = sanitize((formData.get("orderId") as string) || "");
    const jerseyIndicesRaw = (formData.get("jerseyIndices") as string) || "";
    const jerseyInfo = sanitize((formData.get("jerseyInfo") as string) || "");
    const orderName = sanitize((formData.get("orderName") as string) || "");
    const recipientName = sanitize((formData.get("recipientName") as string) || "");
    const phone = sanitize((formData.get("phone") as string) || "");
    const address = sanitize((formData.get("address") as string) || "");
    const contactInfo = sanitize((formData.get("contactInfo") as string) || "");
    const transferDate = sanitize((formData.get("transferDate") as string) || "");
    const transferTime = sanitize((formData.get("transferTime") as string) || "");

    // Parse jersey indices (0-based from frontend)
    let jerseyIndices: number[];
    try {
      jerseyIndices = JSON.parse(jerseyIndicesRaw);
    } catch {
      jerseyIndices = [parseInt(jerseyIndicesRaw) || 0];
    }

    if (!orderId || !recipientName || !phone || !address || !contactInfo) {
      return NextResponse.json({ error: "กรุณากรอกข้อมูลให้ครบทุกช่อง" }, { status: 400 });
    }
    if (!transferDate || !transferTime) {
      return NextResponse.json({ error: "กรุณากรอกข้อมูลการโอนเงินให้ครบ" }, { status: 400 });
    }

    const slipFile = formData.get("slip") as File | null;
    if (!slipFile) {
      return NextResponse.json({ error: "กรุณาอัปโหลดภาพสลิป" }, { status: 400 });
    }
    if (slipFile.size > 10 * 1024 * 1024) {
      return NextResponse.json({ error: "ภาพสลิปต้องมีขนาดไม่เกิน 10 MB" }, { status: 400 });
    }
    const allowedTypes = ["image/jpeg", "image/png", "image/webp", "image/heic"];
    if (!allowedTypes.includes(slipFile.type)) {
      return NextResponse.json({ error: "รองรับไฟล์ภาพ JPG, PNG, WebP เท่านั้น" }, { status: 400 });
    }

    // Upload slip
    const fileBuffer = Buffer.from(await slipFile.arrayBuffer());
    const timestamp = new Date().toISOString().replace(/[:.]/g, "-");
    const ext = slipFile.name.split(".").pop() || "jpg";
    const shirtLabel = jerseyIndices.map((i) => i + 1).join("-");
    const driveFileName = `slip_${orderId}_shirt${shirtLabel}_${timestamp}.${ext}`;

    let slipUrl = "";
    try {
      slipUrl = await uploadSlipToDrive(fileBuffer, driveFileName, slipFile.type);
    } catch (driveError) {
      console.error("Drive upload error:", driveError);
      return NextResponse.json(
        { error: "ไม่สามารถอัปโหลดภาพสลิปได้ กรุณาลองใหม่อีกครั้ง" },
        { status: 500 }
      );
    }

    const auth = getServiceAuth();

    // Write row to delivery sheet (shirt numbers are 1-based for display)
    const shirtNumbers = jerseyIndices.map((i) => String(i + 1)).join(", ");
    try {
      const doc = new GoogleSpreadsheet(DELIVERY_SEP_SHEET_ID, auth);
      await doc.loadInfo();
      const sheet = doc.sheetsByIndex[0];

      await sheet.addRow({
        Order_ID: orderId,
        ชื่อผู้สั่ง: orderName,
        เสื้อตัวที่: shirtNumbers,
        รายละเอียดเสื้อ: jerseyInfo,
        สถานะการจัดส่ง: "กำลังจัดเตรียมสินค้า",
        ชื่อผู้รับ: recipientName,
        เบอร์โทรศัพท์: phone,
        ที่อยู่สำหรับการจัดส่ง: address,
        ช่องทางการติดต่อ: contactInfo,
        จำนวนเงินที่โอน: "-",
        วันที่โอน: transferDate,
        เวลาที่โอน: transferTime,
        ลิงก์สลิป: slipUrl,
        วันที่ส่งข้อมูล: new Date().toLocaleString("th-TH", { timeZone: "Asia/Bangkok" }),
      });
    } catch (sheetError) {
      console.error("Sheet write error:", sheetError);
      return NextResponse.json(
        { error: "ไม่สามารถบันทึกข้อมูลได้ กรุณาลองใหม่อีกครั้ง" },
        { status: 500 }
      );
    }

    // Update main sheet: set shirt_X = "T" for each selected jersey 
    const SPREADSHEET_ID = process.env.SPREADSHEET_ID || "1atLil9SgvlQzJIr7cUvPkwi6Jn_1FcW_fC5XZdguj1I";
    try {
      const mainDoc = new GoogleSpreadsheet(SPREADSHEET_ID, auth);
      await mainDoc.loadInfo();
      const mainSheet = mainDoc.sheetsByIndex[0];

      // Because main sheet has duplicate headers, getRows() fails.
      // So we find the row index using the CSV endpoint, then update via cells.
      const csvUrl = `https://docs.google.com/spreadsheets/d/${SPREADSHEET_ID}/gviz/tq?tqx=out:csv`;
      const csvResponse = await fetch(csvUrl, { next: { revalidate: 0 }, cache: "no-store" });
      const csvText = await csvResponse.text();
      const lines = csvText.split("\n").filter((l) => l.trim());

      if (lines.length > 0) {
        // Simple CSV parser for the headers and finding the row
        const parseLine = (line: string) => {
          const res = [];
          let cur = "", inQ = false;
          for (let i = 0; i < line.length; i++) {
            const c = line[i];
            if (c === '"') {
              if (inQ && line[i + 1] === '"') { cur += '"'; i++; } else { inQ = !inQ; }
            } else if (c === ',' && !inQ) { res.push(cur); cur = ""; }
            else { cur += c; }
          }
          res.push(cur);
          return res;
        };

        const headers = parseLine(lines[0]);
        const orderIdColIdx = headers.findIndex(h => h === "Order_ID");

        let targetRowIdx = -1;
        for (let i = 1; i < lines.length; i++) {
          const vals = parseLine(lines[i]);
          if ((vals[orderIdColIdx] || "").trim() === orderId) {
            targetRowIdx = i; // 0-based index matches lines array
            break;
          }
        }

        if (targetRowIdx > 0) {
          // Find the column indices for shirt_1, shirt_2, etc.
          const colsToUpdate: number[] = [];
          for (const idx of jerseyIndices) {
            const colName = `shirt_${idx + 1}`;
            const cIdx = headers.indexOf(colName);
            if (cIdx >= 0) colsToUpdate.push(cIdx);
          }

          if (colsToUpdate.length > 0) {
            const minCol = Math.min(...colsToUpdate);
            const maxCol = Math.max(...colsToUpdate);
            await mainSheet.loadCells({
              startRowIndex: targetRowIdx,
              endRowIndex: targetRowIdx + 1,
              startColumnIndex: minCol,
              endColumnIndex: maxCol + 1
            });

            for (const cIdx of colsToUpdate) {
              const cell = mainSheet.getCell(targetRowIdx, cIdx);
              cell.value = "T";
            }
            await mainSheet.saveUpdatedCells();
          }
        }
      }
    } catch (mainSheetErr) {
      console.error("Main sheet update error:", mainSheetErr);
      // Non-critical — delivery data is already saved
    }

    return NextResponse.json({
      success: true,
      message: "บันทึกข้อมูลจัดส่งแยกเรียบร้อยแล้ว",
      slipUrl,
    });
  } catch (error) {
    console.error("Separate delivery error:", error);
    return NextResponse.json(
      { error: "เกิดข้อผิดพลาด กรุณาลองใหม่ในภายหลัง" },
      { status: 500 }
    );
  }
}
