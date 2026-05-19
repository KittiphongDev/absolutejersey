const id='1atLil9SgvlQzJIr7cUvPkwi6Jn_1FcW_fC5XZdguj1I';
fetch('https://docs.google.com/spreadsheets/d/'+id+'/gviz/tq?tqx=out:csv').then(r=>r.text()).then(csv=>{
  const lines = csv.split('\n').filter(l => l.trim());
  const parse = (line) => {
    const res=[]; let cur='', inQ=false;
    for(let i=0; i<line.length; i++){
      const c=line[i];
      if(c==='"'){
        if(inQ && line[i+1]==='"'){ cur+='"'; i++; } else { inQ=!inQ; }
      } else if(c===',' && !inQ){ res.push(cur); cur=''; }
      else { cur+=c; }
    }
    res.push(cur); return res;
  };
  const headers = parse(lines[0]);
  const s1 = headers.findIndex(h=>h==='shirt_1');
  const s2 = headers.findIndex(h=>h==='shirt_2');
  console.log('shirt1 idx:', s1);
  let found = 0;
  for(let i=1; i<lines.length; i++){
    const vals = parse(lines[i]);
    if(vals[s1]==='T' || vals[s2]==='T' || vals.includes('T')) {
      console.log('Found T at row', i, 'OrderID:', vals[1], 'Length:', vals.length);
      console.log('shirt_1 val:', vals[s1], 'shirt_2 val:', vals[s2]);
      found++;
    }
  }
  console.log('Total T found:', found);
})
