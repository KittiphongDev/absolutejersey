
async function test() {
  const id = '1atLil9SgvlQzJIr7cUvPkwi6Jn_1FcW_fC5XZdguj1I';
  const r = await fetch('https://docs.google.com/spreadsheets/d/'+id+'/gviz/tq?tqx=out:csv');
  const t = await r.text();
  const lines = t.split('\n').filter(l => l.trim());
  const parseLine = (line) => {
    const res = [];
    let cur = '', inQ = false;
    for(let i=0; i<line.length; i++){
      const c = line[i];
      if(c === '"'){
        if(inQ && line[i+1] === '"'){ cur += '"'; i++; } else { inQ = !inQ; }
      } else if(c === ',' && !inQ){ res.push(cur); cur = ''; }
      else { cur += c; }
    }
    res.push(cur);
    return res;
  };
  const headers = parseLine(lines[0]);
  console.log('Headers count:', headers.length);
  console.log('shirt_1 idx:', headers.indexOf('shirt_1'));
  console.log('shirt_2 idx:', headers.indexOf('shirt_2'));
  console.log('shirt_10 idx:', headers.indexOf('shirt_10'));
  console.log('shirt_10 (with \\r) idx:', headers.indexOf('shirt_10\r'));
  console.log('Order_ID idx:', headers.findIndex(h => h === 'Order_ID'));
  console.log('Last header char codes:', [...headers[headers.length-1]].map(c=>c.charCodeAt(0)));
}
test();
