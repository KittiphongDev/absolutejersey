const { GoogleSpreadsheet } = require("google-spreadsheet");
const { JWT } = require("google-auth-library");
require('dotenv').config({ path: '.env.local' });

async function test() {
  const email = process.env.GOOGLE_CLIENT_EMAIL?.replace(/^["']|["']$/g, "");
  let key = process.env.GOOGLE_PRIVATE_KEY || "";
  key = key.replace(/\\n/g, "\n").replace(/^["']|["']$/g, "").trim();
  
  const auth = new JWT({
    email,
    key,
    scopes: ["https://www.googleapis.com/auth/spreadsheets"],
  });

  const SPREADSHEET_ID = "1atLil9SgvlQzJIr7cUvPkwi6Jn_1FcW_fC5XZdguj1I";
  const doc = new GoogleSpreadsheet(SPREADSHEET_ID, auth);
  await doc.loadInfo();
  const sheet = doc.sheetsByIndex[0];
  
  console.log("Sheet title:", sheet.title);
  console.log("Grid properties:", sheet.gridProperties);
  
  // Load just the first 3 columns to find headers and Order_ID
  await sheet.loadCells({ startColumnIndex: 0, endColumnIndex: 3, startRowIndex: 0, endRowIndex: 200 });
  
  let orderIdCol = -1;
  for(let c=0; c<3; c++) {
    if(sheet.getCell(0, c).value === "Order_ID") {
      orderIdCol = c;
      break;
    }
  }
  
  console.log("Order_ID col index:", orderIdCol);
  
  if (orderIdCol !== -1) {
    let count = 0;
    for(let r=1; r<200; r++) {
      const val = sheet.getCell(r, orderIdCol).value;
      if (val) count++;
    }
    console.log("Found", count, "Order IDs in the first 200 rows.");
  }
}
test().catch(console.error);
