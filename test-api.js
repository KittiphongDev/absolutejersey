const { JWT } = require("google-auth-library");
require('dotenv').config({ path: '.env.local' });

async function test() {
  const email = process.env.GOOGLE_CLIENT_EMAIL?.replace(/^["']|["']$/g, "");
  let key = process.env.GOOGLE_PRIVATE_KEY || "";
  key = key.replace(/\\n/g, "\n").replace(/^["']|["']$/g, "").trim();

  if (!email || !key) {
    console.log("No credentials found");
    return;
  }

  const auth = new JWT({
    email,
    key,
    scopes: ["https://www.googleapis.com/auth/spreadsheets.readonly"],
  });

  const SPREADSHEET_ID = "1atLil9SgvlQzJIr7cUvPkwi6Jn_1FcW_fC5XZdguj1I";
  const token = await auth.getAccessToken();
  
  // Fetch from REST API (no caching)
  const url = `https://sheets.googleapis.com/v4/spreadsheets/${SPREADSHEET_ID}/values/Sheet1`;
  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${token.token}` },
  });
  
  if (!res.ok) {
    console.log("Error fetching API:", await res.text());
    return;
  }
  
  const data = await res.json();
  const rows = data.values;
  console.log("Total rows:", rows.length);
  
  const headers = rows[0].map(h => String(h || "").trim());
  const s1 = headers.indexOf('shirt_1');
  const s2 = headers.indexOf('shirt_2');
  console.log("shirt_1 idx:", s1);
  
  let found = 0;
  for(let i=1; i<rows.length; i++){
    const vals = rows[i];
    if(vals[s1] === 'T' || vals[s2] === 'T' || vals.includes('T')) {
      console.log('Found T at row', i, 'OrderID:', vals[1], 'Length:', vals.length);
      found++;
    }
  }
  console.log('Total T found via REST API:', found);
}

test().catch(console.error);
