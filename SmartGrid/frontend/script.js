const $ = id => document.getElementById(id);

let token = '', role = '', timer, rows = [], editing = null;
const chartData = {};
const tip = el('div','',document.body); tip.className='chart-tip'; tip.hidden=true;

const schemas = {
    assets: ['name', 'type', 'temperature', 'vibration', 'loading'],
    work_orders: ['asset', 'priority', 'assignee', 'status'],
    inventory: ['part', 'quantity', 'reorderLevel'],
    consumers: ['name', 'service'],
    bills: ['consumer', 'period', 'consumption', 'rate', 'status'],
    incidents: ['asset', 'severity', 'status', 'resolution'],
    procurement: ['part', 'quantity', 'vendor', 'status']
};

const modules = ['assets', 'work_orders', 'inventory', 'consumers', 'bills', 'incidents', 'procurement', 'sensor_readings', 'forecasts', 'fault_alerts', 'reports'];

const labels = ['Asset Management', 'Maintenance / Workforce', 'Inventory', 'Consumers', 'Billing', 'Incidents', 'Procurement', 'Sensor Readings', 'Forecasts', 'Fault Alerts', 'Reports'];

const numeric = ['temperature', 'vibration', 'loading', 'quantity', 'reorderLevel', 'consumption', 'rate'];

function el(tag, text, parent) {
    let e = document.createElement(tag);
    e.textContent = text;
    parent.append(e);
    return e;
}

function msg(s) {
    $('message').textContent = s; $('message').classList.toggle('error', /invalid|permission|exists|error|failed|unavailable/i.test(s));
}

async function api(url, method = 'GET', body) {
    let t = performance.now();
    let r = await fetch('/api/' + url, {
        method,
        headers: {
            'Content-Type': 'application/json',
            Authorization: 'Bearer ' + token
        },
        body: body ? JSON.stringify(body) : undefined
    });
    if (!r.ok)

        { let detail = await r.text(); try { detail = JSON.parse(detail).error || detail; } catch {} throw Error(r.status === 401 ? 'Invalid credentials or session expired.' : r.status === 403 ? 'You do not have permission for this action.' : detail.includes('E11000') ? 'Username already exists. Choose another username.' : detail || String(r.status)); }
    msg('Request completed in ' + Math.round(performance.now() - t) + ' ms');
    return r.status === 204 ? null : r.json();
}

function run(fn) {
    return async (e) => {
        try {

            await fn(e);

        }
        catch (err) {

            msg(err.message);

        }
    };
}

modules.forEach((n, i) => {
    let o = el('option', labels[i], $('module'));
    o.value = n;
});

$('signIn').onclick = run(async () => {
    let r = await api('login', 'POST', {
        username: $('username').value,
        password: $('password').value
    });
    token = r.token;
    role = r.role;
    $('login').hidden = true;
    $('app').hidden = false;
    $('userPanel').hidden = role !== 'admin';
    for (let id of ['simulate', 'auto', 'report'])

        $(id).hidden = role === 'viewer';
    $('roleLabel').textContent = role.toUpperCase();
    $('password').value = '';
    startLiveDemand(); 
    await refresh();
    const [readings, forecasts, assets] = await Promise.all(['sensor_readings','forecasts','assets'].map(n => api('data/' + n)));
    if (readings.length && forecasts.length) renderDashboard({ ...forecasts[0], reading: readings[0], assets });
    else msg('No saved simulation yet. Ask an operator to run one.');
});

$('logout').onclick = () => location.reload();

function chart(id, series) {
    chartData[id]=series;
    let c = $(id), w = c.width = c.clientWidth || 400, h = c.height = 230, ctx = c.getContext('2d'), max = Math.max(1,...series.flat()) * 1.1;
    ctx.clearRect(0, 0, w, h); ctx.lineWidth = 2;
    for(let i=1;i<5;i++){let y=i*h/5;ctx.strokeStyle=document.body.classList.contains('light')?'#d5def2':'#39466b';ctx.beginPath();ctx.moveTo(35,y);ctx.lineTo(w-15,y);ctx.stroke();}
    series.forEach((s, j) => {
        ctx.strokeStyle = ['#a78bfa', '#2dd4bf'][j];
        ctx.beginPath();
        s.forEach((v, i) => {
            let x = 35 + i * (w - 50) / 23, y = h - 25 - v / max * (h - 40);
            i ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
        });
        ctx.stroke();
    });
    ctx.fillStyle = document.body.classList.contains('light')?'#475569':'#b0bddb';
    ctx.fillText('0h', 35, h - 5);
    ctx.fillText('23h', w - 35, h - 5);
    ctx.fillText(max.toFixed(0) + ' MW', 0, 12);
}

async function simulate() {
    let d = await api('simulate', 'POST', {});
    renderDashboard(d);
    await refresh();
}

function renderDashboard(d) {
    $('kpis').replaceChildren();
    for (let k of ['power', 'frequency', 'voltage']) {

        let c = el('div', '', $('kpis'));

        c.className = 'card';

        el('h3', {power:'Power · MW',frequency:'Frequency · Hz',voltage:'Voltage · kV'}[k], c);

        el('p', Number(d.reading[k]).toFixed(2), c).className = 'kpi-value';

    }
    chart('forecast', [d.forecast]);
    chart('optimization', [d.optimization.before, d.optimization.after]);
    $('saving').textContent = 'Peak reduction ' + d.optimization.peakReduction.toFixed(2) + '%; energy conserved: ' + d.optimization.energyAfter.toFixed(2) + ' MWh (hourly scenario)';
    $('metrics').replaceChildren(); $('metrics').className='metric-grid'; for(const [k,v] of Object.entries(d.metrics||{})){ if(typeof v==='number'){const tile=el('div','',$('metrics'));tile.className='metric-tile';el('small',k.toUpperCase(),tile);el('strong',v.toFixed(2),tile);}else{el('div',String(v),$('metrics')).className='metric-note';}}
    $('twin').replaceChildren();
    d.assets.forEach(a => {
        let risk = d.alerts.find(x => x.asset === a.name);
        let c = el('div', '', $('twin'));
        c.className = 'asset'+(risk && risk.confidence >=50?' critical':'');
        el('strong','⚡ '+a.name,c);el('small',a.temperature+' °C',c);el('small','Risk: '+(risk?risk.confidence+'%':'not evaluated'),c);
        c.style.borderColor = risk && risk.confidence >= 50 ? '#ff647c' : '#28d995';
    });
}

$('simulate').onclick = run(simulate);

$('auto').onclick = () => {
    if (timer) {

        clearInterval(timer);

        timer = null;

        $('auto').textContent = 'Start auto simulation';

    }
    else {

        timer = setInterval(run(simulate), 10000);

        $('auto').textContent = 'Stop auto simulation';

    }
};

function editor(record) {
    let f = $('editor');
    f.replaceChildren();
    editing = record ? record._id : null;
    let fields = schemas[$('module').value];
    if (!fields || role === 'viewer')

        return;
    fields.forEach(k => {
        let l = el('label', k, f), i = document.createElement('input');
        i.name = k;
        i.required = true;
        i.type = numeric.includes(k) ? 'number' : 'text';
        if (i.type === 'number') {

            i.min = 0;

            i.step = 'any';

        }
        i.value = record?.[k] ?? '';
        l.append(i);
    });
    el('button', editing ? 'Save changes' : 'Create record', f).className = 'action';
}

async function refresh() {
    let n = $('module').value;
    rows = await api('data/' + n);
    editor();
    let host = $('records');
    host.replaceChildren();
    let t = el('table', '', host), keys = [...new Set(rows.flatMap(r => Object.keys(r)))].filter(k => k !== '_id');
    let h = el('tr', '', t);
    keys.forEach(k => el('th', k, h));
    el('th', 'Actions', h);
    rows.forEach(r => {
        let tr = el('tr', '', t);
        keys.forEach(k => el('td', typeof r[k] === 'object' ? JSON.stringify(r[k]) : String(r[k] ?? ''), tr));
        let td = el('td', '', tr);
        if (schemas[n] && role !== 'viewer') {

            el('button', 'Edit', td).onclick = () => editor(r);

            if (role === 'admin')

                Object.assign(el('button', 'Delete', td),{className:'delete'}).onclick = run(async () => {
                    if (confirm('Delete record?')) {

                        await api('data/' + n + '/' + r._id, 'DELETE');

                        await refresh();

                    }
                });

        }
        if (n === 'fault_alerts' && role !== 'viewer')

            el('button', 'Acknowledge', td).onclick = run(async () => {
                await api('ack/' + r._id, 'POST', {});
                await refresh();
            });
    });
}

$('module').onchange = $('refresh').onclick = run(refresh);

$('editor').onsubmit = run(async (e) => {
    e.preventDefault();
    await api('data/' + $('module').value + (editing ? '/' + editing : ''), editing ? 'PUT' : 'POST', Object.fromEntries(new FormData(e.target)));
    await refresh();
});

function download(name, text, type) {
    let u = URL.createObjectURL(new Blob([text], {
        type
    })), a = document.createElement('a');
    a.href = u;
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(u), 1000);
}

$('export').onclick = () => {
    let keys = [...new Set(rows.flatMap(Object.keys))];
    let quote = v => '"' + String(typeof v === 'object' ? JSON.stringify(v) : v ?? '').replaceAll('"', '""') + '"';
    download('records.csv', [keys.map(quote).join(','), ...rows.map(r => keys.map(k => quote(r[k])).join(','))].join('\n'), 'text/csv');
};

$('report').onclick = run(async () => download('report.json', JSON.stringify(await api('report', 'POST', {}), null, 2), 'application/json'));

$('userForm').onsubmit = run(async (e) => {
    e.preventDefault();
    await api('users', 'POST', Object.fromEntries(new FormData(e.target)));
    e.target.reset();
    msg('User created successfully.');
});

modules.forEach((n,i)=>{const b=el('button',['⚡','🛠','▣','♟','₹','⚠','▤','◉','↗','◆','▥'][i]+'  '+labels[i],$('navigation')); b.className='navbtn'; b.onclick=run(async()=>{document.querySelectorAll('.navbtn').forEach(x=>x.classList.remove('active'));b.classList.add('active');$('module').value=n; await refresh(); $('erp').scrollIntoView({behavior:'smooth'});});});
$('username').addEventListener('keydown',e=>{if(e.key==='Enter') $('password').focus();});
$('password').addEventListener('keydown',e=>{if(e.key==='Enter') $('signIn').click();});

$('overview').onclick=()=>{document.querySelectorAll('.navbtn').forEach(x=>x.classList.remove('active'));$('overview').classList.add('active');window.scrollTo({top:0,behavior:'smooth'});};
$('theme').onclick=()=>{const light=document.body.classList.toggle('light');$('theme').textContent=light?'☾ Dark mode':'☀ Light mode';Object.entries(chartData).forEach(([id,s])=>chart(id,s));};
for(const id of ['forecast','optimization']){$(id).addEventListener('pointermove',e=>{const series=chartData[id];if(!series?.[0]?.length)return;const r=$(id).getBoundingClientRect();const i=Math.max(0,Math.min(series[0].length-1,Math.round((e.clientX-r.left-35)/(r.width-50)*23)));tip.textContent='Hour '+i+'\n'+series.map((s,j)=>(id==='forecast'?'Forecast':j?'Shifted':'Baseline')+': '+Number(s[i]).toFixed(2)+' MW').join('\n');tip.hidden=false;tip.style.left=Math.min(e.clientX+12,innerWidth-180)+'px';tip.style.top=Math.max(5,e.clientY-65)+'px';});$(id).addEventListener('pointerleave',()=>tip.hidden=true);}
window.addEventListener('resize',()=>Object.entries(chartData).forEach(([id,s])=>chart(id,s)));


/* Live Electricity Demand Integration */

let liveLoading = false;
let liveTimer = null;

async function loadLiveDemand() {

    if (!token || liveLoading) return;

    liveLoading = true;

    $('refreshLive').disabled = true;
    $('liveStatus').textContent = 'Fetching electricity demand...';

    try {

        const data = await api('live-demand');

        const format = value => Number(value).toLocaleString(
            'en-US',
            { maximumFractionDigits: 2 }
        );

        $('liveActual').textContent = format(data.latest_demand);
        $('livePredicted').textContent = format(data.predicted_demand);
        $('liveR2').textContent = Number(data.metrics.R2).toFixed(4);

        $('liveMAE').textContent = format(data.metrics.MAE) + ' MWh';
        $('liveRMSE').textContent = format(data.metrics.RMSE) + ' MWh';

        $('liveTraining').textContent = format(data.metrics.training_records);
        $('liveTesting').textContent = format(data.metrics.testing_records);

        $('liveObservedTime').textContent =
            'Observation time (UTC): ' +
            new Date(data.latest_time).toISOString();

        $('liveForecastTime').textContent =
            'Forecast time (UTC): ' +
            new Date(data.forecast_time).toISOString();

        $('liveStatus').textContent =
            'EIA data retrieved successfully | Last refreshed: ' +
            new Date().toLocaleTimeString();

        $('liveStatus').style.color = '#28d995';

    } catch (error) {

        $('liveStatus').textContent =
            'Live data unavailable. Displayed values may be outdated. ' +
            error.message;

        $('liveStatus').style.color = '#ff647c';

    } finally {

        liveLoading = false;
        $('refreshLive').disabled = false;

    }
}

$('refreshLive').onclick = loadLiveDemand;

function startLiveDemand() {

    clearInterval(liveTimer);
    loadLiveDemand();
    liveTimer = setInterval(loadLiveDemand, 300000);

}
