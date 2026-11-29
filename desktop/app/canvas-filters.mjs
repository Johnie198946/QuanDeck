// Filter the observations that actually flow over an edge. Each row retains its source.
const normalize = text => String(text ?? '').normalize('NFKC').trim().toLowerCase();
const compact = text => normalize(text).replace(/[\s()（）_/-]/gu, '');
const labels = {lte:'≤', gte:'≥', eq:'=', contains:'包含', isTrue:'有', isFalse:'无'};
const nameKeys = ['酒店名称','酒店名','酒店','名称','名字','名称/酒店','name','hotel','hotelName','title'];

function delimitedRecords(input, separator) {
  const rows = [];
  let row = [], cell = '', quoted = false;
  for (let pos = 0; pos < input.length; pos++) {
    const char = input[pos];
    if (char === '"') {
      if (quoted && input[pos+1] === '"') { cell += '"'; pos++; }
      else quoted = !quoted;
    } else if (!quoted && char === separator) { row.push(cell); cell = ''; }
    else if (!quoted && /[\r\n]/u.test(char)) {
      if (char === '\r' && input[pos+1] === '\n') pos++;
      row.push(cell); rows.push(row); row = []; cell = '';
    } else cell += char;
  }
  if (row.length || cell) rows.push([...row,cell]);
  return tablesToRecords(rows);
}

function tablesToRecords([headers, ...rows]) {
  if (!headers?.length) return [];
  return rows.filter(cells => cells.some(value => String(value ?? '').trim()))
    .map(cells => Object.fromEntries(headers.flatMap((header,i) => header ? [[header,cells[i]]] : [])));
}

function fileRecords(source) {
  return (source.sheets ?? []).flatMap(sheet => {
    const rows = sheet.rows.map(row => {
      const cells = [];
      for (const {ref,text} of row.cells) {
        const col = ref.match(/^([A-Z]+)/iu)?.[1];
        if (!col) continue;
        let n = 0;
        for (const letter of col.toUpperCase()) n = 26*n + letter.charCodeAt(0)-64;
        if (n <= 16384) cells[n-1] = text;
      }
      return cells;
    });
    return tablesToRecords(rows);
  });
}

function textRecords(text = '', format) {
  const body = text.trim().replace(/^\uFEFF/u, '');
  if (format === 'json' || /^[{[]/u.test(body)) {
    try {
      const input = JSON.parse(body);
      if (Array.isArray(input)) return input.filter(row => row && typeof row === 'object' && !Array.isArray(row));
      if (input && typeof input === 'object') return [input];
    } catch { return []; }
  }
  if (format === 'tsv' || body.split('\n')[0].includes('\t')) return delimitedRecords(body,'\t');
  if (format === 'csv' || (body.includes('\n') && body.split('\n')[0].includes(','))) return delimitedRecords(body,',');
  return [];
}

function fieldMap(record) {
  return new Map(Object.entries(record).filter(([,v]) => ['string','number','boolean'].includes(typeof v))
    .map(([k,v]) => [compact(k),v]));
}

const cny = /人民币|cny|rmb|人[民幣币]|元(?:\/晚)?$/iu;
const foreign = /jpy|日[元圓圆幣币]|円|美元|usd|eur|欧元|港[币元]|hkd|[$€£]/iu;
const priceFields = ['每晚价格（人民币）','每晚价格（元）','每晚房价','每晚价格','每晚人民币','人民币价格','价格（人民币）','价格（元）','房价（元/晚）','nightlyPriceCny','priceCny','price','价格','房价'];
const springFields = ['温泉','有温泉','带温泉','onsen','hotSpring','hotSprings','hasOnsen'];
const breakfastFields = ['含早餐','带早餐','早餐','含早','breakfast','breakfastIncluded','includesBreakfast'];
function firstEntry(fields, names) {
  const key = names.map(compact).find(k => fields.has(k));
  return key === undefined ? [] : [key,fields.get(key)];
}
function bool(value, special) {
  if (value === true || value === false) return value;
  const text = normalize(value);
  if (special === 'breakfast' && /^(?:提供|有供应|可选|available)$/iu.test(text)) return undefined;
  if (/^(?:true|yes|1|是|有|包含|含|提供|免费|included)$/iu.test(text)) return true;
  if (/^(?:false|no|0|否|无|無|不含|不提供|没有|另付|另收费|需付费|可购买|excluded)$/iu.test(text)) return false;
  if (special === 'breakfast') {
    if (/不含早|无早|另(?:付费|收费)|不包含早餐|breakfast not included|breakfast.*extra/iu.test(text)) return false;
    if (/^(?:含早[餐]?|含双早|含單早|含单早|免费早餐|早餐已含|breakfast included|free breakfast)$/iu.test(text)) return true;
  }
  if (special === 'spring') {
    if (/^(?:有温泉|带温泉|天然温泉|温泉)$/u.test(text)) return true;
    if (/^(?:没有温泉|无温泉)$/u.test(text)) return false;
  }
  return undefined;
}
function amount(value) {
  if (typeof value === 'number') return Number.isFinite(value) ? value : undefined;
  const text = normalize(value).replace(/人民币|cny|rmb|每晚|\/晚|元|¥|￥/gu,'').trim();
  if (!/^-?(?:\d+(?:\.\d+)?|\d{1,3}(?:,\d{3})+(?:\.\d+)?)$/u.test(text)) return undefined;
  return Number(text.replaceAll(',',''));
}
function observation(row, condition) {
  const field = compact(condition.field), fields = row.fields;
  if (field === compact('每晚价格（人民币）')) {
    const [key,value] = firstEntry(fields,priceFields);
    const currency = firstEntry(fields,['currency','币种','货币'])[1];
    const unit = firstEntry(fields,['unit','priceUnit','rateUnit','单位','计价单位','计价方式'])[1];
    if (currency != null && String(currency).trim() && !/^(?:cny|rmb|人民币|人民幣|元)$/iu.test(String(currency).trim())) return undefined;
    if (unit != null && String(unit).trim() && !/每(?:房|间)?晚|一晚|元晚|\/晚|night/iu.test(String(unit))) return undefined;
    const basis = [key,value,unit].join(' ');
    if (/每人|每位|人均|总价|合计|全程|person|total|stay|每间每人|周价|每周|weekly/iu.test(basis) ||
        !/每晚|每房晚|一晚|元晚|\/晚|nightly|per.?night|^night$|\bnight\b/iu.test(basis)) return undefined;
    if (foreign.test(String(value)) || foreign.test(String(currency)) ||
        !(cny.test(key) || cny.test(String(value)) || cny.test(String(currency)))) return undefined;
    return amount(value);
  }
  if (springFields.map(compact).includes(field)) return bool(firstEntry(fields,springFields)[1], 'spring');
  if (breakfastFields.map(compact).includes(field)) {
    const [key,value]=firstEntry(fields,breakfastFields);
    if (['早餐','breakfast'].includes(key) && ['提供','有','available'].includes(normalize(value))) return undefined;
    return bool(value, 'breakfast');
  }
  return fields.get(field);
}
function testCondition(row, condition) {
  const actual = observation(row, condition);
  if (actual === undefined || actual === null || actual === '') return undefined;
  const expected = condition.value;
  switch (condition.operator) {
    case 'isTrue': case 'isFalse': {
      const v = bool(actual);
      return v === undefined ? undefined : v === (condition.operator === 'isTrue');
    }
    case 'lte': case 'gte': {
      const n = amount(actual);
      if (n === undefined) return undefined;
      return condition.operator === 'lte' ? n <= Number(expected) : n >= Number(expected);
    }
    case 'eq': return normalize(actual) === normalize(expected);
    case 'contains': return normalize(actual).includes(normalize(expected));
    default: return undefined;
  }
}

function mapRecord(place) {
  const text = place.text.split('\n').filter(line=>line.trim()!==place.title.trim()).join('\n');
  // A bare ¥ can mean JPY as well as CNY. Never convert an unidentified currency.
  const rate = text.split(/\n/u).find(line => /每晚|\/晚|per night|\/night/iu.test(line) && !/每人|总价|per person|total/iu.test(line));
  const price = rate?.match(/(?:CNY|RMB|人民币)\s*[¥￥]?\s*(\d[\d,]*(?:\.\d+)?)(?![\d.,])/iu);
  const record = {name:place.title};
  if (price && !/(?:from|starting|minimum|起价|起步|[\d,.]\s*起)|[\d,.]\s*[-~至–]/iu.test(rate)) record.nightlyPriceCny = price[1];
  if (/无温泉|没有温泉|no hot springs?/iu.test(text)) record.onsen = false;
  else if (/(?:^|[\n·,，、：:。 ])(?:天然温泉|有温泉|温泉|hot springs?|onsen)(?:$|[\n·,，、。 ])/imu.test(text)) record.onsen = true;
  if (/不含早|早餐另收费|早餐另付|breakfast not included|breakfast.*extra/iu.test(text)) record.breakfast = false;
  else if (/含早餐|免费早餐|breakfast included|free breakfast/iu.test(text)) record.breakfast = true;
  return record;
}
function rowsFromBoard(board, web, files) {
  const rows = [];
  function add(node,record,ref,index) {
    const fields = fieldMap(record);
    const name = firstEntry(fields,nameKeys)[1] ?? [...fields.values()][0] ?? '第 '+(index+1)+' 项';
    rows.push({node,name:String(name),source:ref,fields});
  }
  for (const card of board.cards) {
    const node = card.noteId;
    const delivery=card.resultCard?.result;
    if (delivery && !board.targets.some(t=>t.id===node) && delivery.status!=='blocked') {
      if (delivery.filtered) for (const item of [...delivery.filtered.items,...(delivery.filtered.pendingItems ?? [])]) {
        // Legacy saved results may predate structured fields. Only preserve their observed names.
        add(node,{...item.fields,name:item.name},item.source || 'node:'+node,rows.length);
      } else textRecords(delivery.text).forEach((record,i)=>add(node,record,'node:'+node,i));
    }
    for (const src of card.dataset?.sources ?? []) {
      let records;
      if (src.kind === 'file') records = src.sheets ? fileRecords(src) : textRecords(files.find(f=>f.id===src.file.id)?.text);
      else if (src.kind === 'note') records = textRecords(board.notes.find(n=>n.id===src.noteId)?.body);
      else records = textRecords(src.text,src.format);
      records.forEach((record,i)=>add(node,record,'node:'+node,i));
    }
    if (!card.dataset) {
      const note = board.notes.find(n=>n.id===node);
      textRecords(note?.body || card.idea?.detail).forEach((record,i)=>add(node,record,'node:'+node,i));
    }
  }
  for (const entry of web.placeRows) add(entry.node,mapRecord(entry.place),entry.place.ref,rows.length);
  return rows;
}
function describe(c) {
  if (c.operator === 'isTrue') return c.field;
  if (c.operator === 'isFalse') return '无'+c.field;
  return c.field+' '+labels[c.operator]+' '+c.value;
}

// The target's ancestors define the scope. A row that passes one of two converging paths still arrives.
export function filteredResults(board, targets, web, files, at, inputsForAgent) {
  if (!board.links.some(e=>e.conditions?.length)) return new Map();
  const rows = rowsFromBoard(board,web,files);
  const output = new Map();
  const outgoing = new Map();
  for (const edge of board.links) {
    if (!outgoing.has(edge.from)) outgoing.set(edge.from,[]);
    outgoing.get(edge.from).push(edge);
  }
  for (const [index,target] of targets.entries()) {
    const ends = target.id ? [target.id] : board.cards.map(c=>c.noteId).filter(id=>!outgoing.has(id));
    const ancestors = new Set(ends), stack = [...ends];
    while (stack.length) {
      const id=stack.pop();
      for(const e of board.links) if(e.to===id && !ancestors.has(e.from)) { ancestors.add(e.from);stack.push(e.from); }
    }
    const criteria = board.links.filter(e=>ancestors.has(e.to)).flatMap(e=>e.conditions ?? []);
    if (!criteria.length) continue;
    let unknown = 0, total = 0;
    const observations=new Map(), inputs=[], items = [], pendingItems=[], sources = new Set(), descriptions = [...new Set(criteria.map(describe))];
    const hotelFilter=criteria.some(c=>[...springFields,...breakfastFields,'每晚价格（人民币）'].map(compact).includes(compact(c.field)));
    for (const row of rows.filter(r=>ancestors.has(r.node))) {
      const states = new Map([[row.node,2]]), queue=[row.node];
      while (queue.length) {
        const id = queue.pop();
        for(const edge of outgoing.get(id) ?? []) {
          if(!ancestors.has(edge.to)) continue;
          let score = states.get(id);
          for(const condition of edge.conditions ?? []) {
            const pass = testCondition(row,condition);
            if(pass === false) {score=0;break;}
            if(pass === undefined) score=Math.min(score,1);
          }
          if(score <= (states.get(edge.to) ?? -1)) continue;
          states.set(edge.to,score);queue.push(edge.to);
        }
      }
      const best = Math.max(-1,...ends.map(id=>states.get(id) ?? -1));
      // Offers may differ even for the same property. Keep one entire observation
      // from one source; combining price and amenities from distinct offers would give false matches.
      const key=hotelFilter ? JSON.stringify([row.node,normalize(row.name)]) : row;
      if (best > (observations.get(key)?.best ?? -1)) observations.set(key,{row,best});
    }
    total=observations.size;
    for (const {row,best} of observations.values()) {
      if(best === 1) {
        unknown++;
        const missing = [...new Set(criteria.filter(c=>testCondition(row,c)===undefined).map(c=>c.field))];
        pendingItems.push({name:row.name,facts:missing,source:row.source,fields:Object.fromEntries(row.fields)});
      }
      if(best !== 2) continue;
      const facts = criteria.flatMap(c=>{
        const value = observation(row,c);
        if (value===undefined) return [];
        return [typeof value==='boolean' ? (value ? c.field : '无'+c.field) : c.field+' '+value];
      });
      inputs.push({name:row.name,source:row.source,fields:Object.fromEntries(row.fields)});
      items.push({name:row.name,facts:[...new Set(facts)],source:row.source,fields:Object.fromEntries(row.fields)}); sources.add(row.source);
    }
    const filtered={total,matched:items.length,unknown,items,pendingItems,conditions:descriptions};
    const source = board.cards.find(c=>ancestors.has(c.noteId) && c.dataset);
    const none = total === 0;
    const methods=board.cards.filter(c=>ancestors.has(c.noteId) && (c.methodCall || c.configuration));
    const goal=[target.expectation,...methods.map(c=>c.methodCall?.output || c.configuration?.output)].join(' ');
    const requested=Number(goal.match(/(?:至少|最少|不少于)\s*(\d+)/u)?.[1] ?? 0);
    // Only the built-in lookup/filter itself is already executed here. Other instructions
    // go to the Agent with the allowed rows, including the fields needed for downstream work.
    const extraMethod=methods.some(c=>{
      if (!c.methodCall) return !['filter','hotel'].includes(c.configuration.capability);
      const steps = [c.methodCall.query,...(c.methodCall.steps ?? []),c.methodCall.output].join(' ');
      const builtIn = /酒店|住宿|旅馆|lodging|hotel/iu.test(steps) &&
        /google\s*map|搜索|search|筛选/iu.test(steps) &&
        !/计算|统计|最便宜|排名|排序|推荐|比较|估算|预订|换算|均价|平均|总结|合计|路线|行程|费用|compare|rank|average|sort|calculate/iu.test(steps+' '+target.expectation);
      return !builtIn;
    });
    if(inputs.length && extraMethod) {
      inputsForAgent.set(index,{rows:inputs,methods:methods.map(c=>({id:c.noteId,title:c.displayTitle || c.idea?.title,method:c.methodCall,configuration:c.configuration})),links:board.links.filter(e=>ancestors.has(e.from) && ancestors.has(e.to))});
    }
    const mapIssue = web.mapIssues.find(i=>ancestors.has(i.node));
    const status = none ? 'blocked' : unknown || mapIssue || (items.length && items.length<requested) ? 'partial' : items.length ? 'complete' : 'empty';
    const text = none ? mapIssue?.reason || '缺少可逐项筛选的资料，请在上游数据集添加含名称和条件字段的表格。' :
      (unknown ? unknown+' 项缺少核实条件所需的资料。' : items.length ? '已按连线条件筛选。' : '现有资料里没有符合条件的项目。') +
      (requested && items.length<requested ? ' 已核实符合条件 '+items.length+' 项，目标为 '+requested+' 项。' : '') +
      (mapIssue ? ' '+mapIssue.reason : '');
    output.set(index,{by:'workflow',at,text,status,filtered,sources:[...sources].slice(0,20),
      ...(none && source && {inputId:mapIssue?.node ?? source.noteId})});
  }
  return output;
}
