
const D = window.DATA || {calendario:[], competiciones:[]};
const store = { get(k,d){ try{ const v=localStorage.getItem('sv_'+k); return v===null?d:JSON.parse(v) }catch(e){ return d } },
                set(k,v){ try{ localStorage.setItem('sv_'+k, JSON.stringify(v)) }catch(e){} } };
// Ids antiguos con los dos apellidos completos pasan al formato corto ("GARCIA L., ANA|2015")
const PART = new Set(['DE','DEL','LA','LAS','LOS','Y','I','DA','DO','DOS','VAN','VON']);
function idCorto(id){
  const m = /^([^,|]+),([^|]*)\|(.+)$/.exec(id||''); if(!m) return id;
  let t = m[1].trim().split(/\s+/); if(t.length < 2 || /\.$/.test(t[t.length-1])) return id;
  const ult = t.pop(); while(t.length > 1 && PART.has(t[t.length-1])) t.pop();
  return `${[...t, ult[0]+'.'].join(' ')}, ${m[2].trim()}|${m[3]}`;
}
const S = { follows: [...new Set(store.get('follows', []).map(idCorto))], seg: 'programa', q: '', cat: {}, dq: '' };
const HOY = new Date(); HOY.setHours(0,0,0,0);

const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
const norm = s => String(s).normalize('NFD').replace(/[̀-ͯ]/g,'').toUpperCase().replace(/\s*,\s*/g,', ').replace(/\s+/g,' ').trim();
const fmt = s => { if(s==null) return '—'; const m=Math.floor(s/60), r=(s-m*60).toFixed(2); return m ? `${m}:${r.padStart(5,'0').replace('.',',')}` : r.replace('.',','); };
const tH = s => fmt(s).replace(/,(\d\d)$/,'<small class="dec">,$1</small>');
const dif = d => (d<0?'−':'+') + Math.abs(d).toFixed(2).replace('.',',');
const cap = s => String(s??"").toLowerCase().replace(/(^|[\s\-'])(\p{L})/gu,(m,a,b)=>a+b.toUpperCase());
const person = n => { const [ap,no=''] = String(n??'').split(','); return {nombre:cap(no.trim()), apellidos:cap(ap.trim()), full:`${cap(no.trim())} ${cap(ap.trim())}`.trim()}; };
// Club y año de nacimiento (el año sale del propio registro o de su id 'NOMBRE|año')
const clubAnio = r => { const a = r.anio || (String(r.id||'').match(/\|(\d{4})$/)||[])[1]; return a ? `${r.club} · ${a}` : r.club; };
const initials = n => { const p = person(n); return (p.nombre[0]||'') + (p.apellidos[0]||''); };
const MES = ['ene','feb','mar','abr','may','jun','jul','ago','sep','oct','nov','dic'];
const MESL = ['enero','febrero','marzo','abril','mayo','junio','julio','agosto','septiembre','octubre','noviembre','diciembre'];
const d8 = s => { const [y,m,d]=s.split('-').map(Number); return new Date(y,m-1,d); };
const fecha = (e,largo) => { const a=d8(e.inicio), b=d8(e.fin), M=largo?MESL:MES;
  return e.inicio===e.fin ? `${a.getDate()} ${M[a.getMonth()]}${largo?' '+a.getFullYear():''}` : a.getMonth()===b.getMonth() ? `${a.getDate()}–${b.getDate()} ${M[b.getMonth()]}${largo?' '+b.getFullYear():''}` : `${a.getDate()} ${M[a.getMonth()]} – ${b.getDate()} ${M[b.getMonth()]}${largo?' '+b.getFullYear():''}`; };
const sexo = n => /femenin/i.test(n)?'femenina':/masculin/i.test(n)?'masculina':'mixta';
const base = n => n.replace(/ (femenin[ao]|masculin[ao]|mixt[ao])$/i,'').replace(/( (benjamín|alevín|infantil|cadete|juvenil|junior|absolut[ao]|máster|mixt[ao]))+$/i,'').replace(/ (mixt[ao])$/i,'').replace(' m. ',' m ').replace(/ categor[ií]a$/i,'');
const pretty = p => `${base(p.nombre)}`;
const catTxt = c => c==='absoluto' ? 'Absoluta' : cap(c||'');
const subPrueba = p => `${catTxt(p.categoria)} ${sexo(p.nombre)}${p.relevo?', relevo':''}`.trim();
const CAL = D.calendario.slice().sort((a,b)=>b.inicio.localeCompare(a.inicio));
const calOf = id => D.calendario.find(e=>e.id===id);
const compOf = id => D.competiciones.find(c=>c.id===id);
store.set('follows', S.follows);
// Club favorito: uno por móvil. Avisa de las pruebas de su gente el día de competición.
let CLUB_FAV = store.get('clubFav', null);
const isClubFav = club => !!club && club === CLUB_FAV;
function toggleClubFav(club){ CLUB_FAV = isClubFav(club) ? null : club; store.set('clubFav', CLUB_FAV); }
const isFollow = id => S.follows.includes(id);
function toggleFollow(id){ S.follows = isFollow(id) ? S.follows.filter(x=>x!==id) : [...S.follows, id]; store.set('follows', S.follows); }
const hue = s => { let h=0; for(const c of s) h=(h*31+c.charCodeAt(0))%360; return h; };
const avatarStyle = n => `background:hsl(${hue(n)} 62% 52%)`;

// carteles que no cargan: se quitan y queda la fecha
document.addEventListener('error', e => { if(e.target.tagName==='IMG' && e.target.parentElement?.classList.contains('ph')) e.target.remove(); }, true);

// ---------- índice de deportistas ----------
const A = new Map();
// Cada deportista guarda el club con el que compitió en cada temporada (el de su última competición de esa temporada)
// y su club actual (el de su última competición).
function ath(id,nombre,anio,club,c){ if(!A.has(id)) A.set(id,{id,nombre,anio,club,entradas:[],relevos:[],dorsales:{},clubes:{},_f:{},_u:''});
  const a=A.get(id), e=c&&calOf(c.id);
  if(e && club){ const t=e.temporada||'', f=e.inicio||'';
    if(!a._f[t] || f>=a._f[t]){ a._f[t]=f; a.clubes[t]=club; }
    if(f>=a._u){ a._u=f; a.club=club; } }
  return a; }
D.competiciones.forEach(c => {
  c.dorsales.forEach(d => ath(d.id,d.nombre,d.anio,d.club,c).dorsales[c.id]=d.dorsal);
  c.pruebas.forEach(p => { if(p.relevo) return;
    new Set([...p.resultados.map(r=>r.id), ...p.series.map(s=>s.id)]).forEach(id => {
      const r=p.resultados.find(x=>x.id===id), s=p.series.find(x=>x.id===id), src=r||s;
      ath(id,src.nombre,src.anio,src.club,c).entradas.push({c,p,r,s});
    });
  });
});
const byKey = new Map([...A.values()].flatMap(a=>[...new Set(Object.values(a.clubes).concat(a.club))].map(cl=>[norm(a.nombre)+'|'+cl,a])));
const enClub = (a, club, t) => t==='todas' ? Object.values(a.clubes).includes(club) : a.clubes[t]===club;
D.competiciones.forEach(c => c.pruebas.filter(p=>p.relevo).forEach(p => p.resultados.forEach(r =>
  (r.integrantes||[]).forEach(n => { const a=byKey.get(norm(n)+'|'+r.club); if(a) a.relevos.push({c,p,r}); }))));
// ---------- ranking nacional de la RFESS ----------
const RK = window.RFESS && window.RFESS.pruebas ? window.RFESS : null;
const rkKey = (nombre, anio) => norm(nombre).replace(/[^A-Z0-9 ]/g,' ').split(' ').filter(Boolean).sort().join(' ') + '|' + anio;
const AK = new Map([...A.values()].map(a=>[rkKey(a.nombre,a.anio),a]));   // deportistas de la app por nombre y año
const RKI = new Map();                                                       // puestos de cada persona en el ranking
if(RK) Object.entries(RK.pruebas).forEach(([k,rows]) => rows.forEach(f => { const kk=rkKey(f[1],f[2]); (RKI.get(kk)||RKI.set(kk,[]).get(kk)).push({k, puesto:f[0], total:rows.length, seg:f[4]}); }));
const rkDe = a => (RKI.get(rkKey(a.nombre,a.anio)) || []).slice().sort((x,y)=>x.puesto/x.total-y.puesto/y.total);
const rkPruebas = (cat, sx) => RK ? Object.keys(RK.pruebas).filter(k=>{ const [,c,s] = k.split('|'); return c===cat && s===sx; }) : [];
const titulo = s => String(s).toLowerCase().replace(/(^|[\s(-])(\p{L})/gu, (m,a,b)=>a+b.toUpperCase());
const CLUBS = [...new Set([...A.values()].map(a=>a.club))].sort((a,b)=>a.localeCompare(b,'es'));

// ---------- piezas ----------
const I = {
  chev:'<svg class="chev" width="8" height="14" viewBox="0 0 8 14"><path d="M1 1l6 6-6 6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  back:'<svg width="11" height="18" viewBox="0 0 11 18"><path d="M9.5 1.5 2 9l7.5 7.5" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  cal:'<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><rect x="3.5" y="5" width="17" height="15.5" rx="3.5"/><path d="M3.5 10h17M8 3v4M16 3v4"/></svg>',
  star:'<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><path d="m12 3.5 2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.9l-5.2 2.7 1-5.8-4.3-4.1 5.9-.9z"/></svg>',
  search:'<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><circle cx="11" cy="11" r="6.5"/><path d="m20 20-4.2-4.2"/></svg>',
  doc:'<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linejoin="round"><path d="M6 2.5h8l4.5 4.5v14.5H6z"/><path d="M14 2.5V7h4.5"/></svg>',
  club:'<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="9" cy="8" r="3.2"/><path d="M3 19c.8-3.2 3.1-5 6-5s5.2 1.8 6 5"/><circle cx="17" cy="9" r="2.6"/><path d="M16.5 14.2c2.4.2 4 1.8 4.5 4.3"/></svg>',
  trophy:'<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M8 4h8v5a4 4 0 0 1-8 0z"/><path d="M8 6H5a3 3 0 0 0 3 4M16 6h3a3 3 0 0 1-3 4M12 13v4M8.5 20h7M10 17h4v3h-4z"/></svg>',
  gear:'<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="4"/><path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3M5.3 5.3l2.1 2.1M16.6 16.6l2.1 2.1M5.3 18.7l2.1-2.1M16.6 7.4l2.1-2.1" stroke-linecap="round"/></svg>',
  mail:'<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="5.5" width="18" height="13" rx="3"/><path d="m4 7.5 8 6 8-6"/></svg>',
  info:'<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"><circle cx="12" cy="12" r="8.5"/><path d="M12 11v5.5M12 7.6v.1"/></svg>',
  shield:'<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round"><path d="M12 3 5 6v5.5c0 4.3 3 7.7 7 9.5 4-1.8 7-5.2 7-9.5V6z"/><path d="M9.5 12l1.8 1.8 3.4-3.6" stroke-linecap="round"/></svg>',
  folder:'<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round"><path d="M3.5 7a2 2 0 0 1 2-2h4l2 2.5h7a2 2 0 0 1 2 2V17a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2z"/></svg>',
  sun:'<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"><circle cx="12" cy="12" r="4"/><path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6l1.4 1.4M17 17l1.4 1.4M5.6 18.4 7 17M17 7l1.4-1.4"/></svg>',
  arrow:'<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 12h15M13 6l6 6-6 6"/></svg>',
  pulse:'<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12h4l2.5-6 4 12 2.5-6H21"/></svg>',
  ext:'<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/></svg>'
};
const poster = (e, cls='thumb') => `<div class="${cls} ph"><span>${d8(e.inicio).getDate()}</span><small>${MES[d8(e.inicio).getMonth()]}</small>${e.cartel?`<img src="${esc(e.cartel)}" alt="" loading="lazy">`:''}</div>`;
const timeCell = r => { if(!r) return ''; const t = r.tiempo ? `<span class="time">${tH(r.segundos)}</span>` : `<span class="state">${esc(r.estado)}</span>`;
  return `<span class="tc">${t}${r.puntos?`<span class="pts">${r.puntos} ${r.puntos===1?'pt':'pts'}</span>`:''}</span>`; };
const posCell = r => `<span class="pos ${r?.estado==='OK'&&r.puesto<=3?'p'+r.puesto:''}">${r?.estado==='OK'?r.puesto:''}</span>`;

function chart(pts){
  const W=340,H=120,L=4,R=4,T=26,B=22;
  const xs = pts.map((_,i)=> pts.length===1 ? W/2 : L+18+i*(W-L-R-36)/(pts.length-1));
  const v = pts.map(p=>p.secs), mn=Math.min(...v), mx=Math.max(...v), pad=(mx-mn)*.25||1;
  const y = s => T+(s-(mn-pad))/((mx+pad)-(mn-pad))*(H-T-B);
  const best = v.indexOf(mn);
  const P = pts.map((p,i)=>[xs[i],y(p.secs)]);
  let d = `M${P[0][0]},${P[0][1]}`;
  for(let i=1;i<P.length;i++){ const [x0,y0]=P[i-1],[x1,y1]=P[i],cx=(x0+x1)/2; d+=` C${cx},${y0} ${cx},${y1} ${x1},${y1}`; }
  const area = `${d} L${P.at(-1)[0]},${H-B} L${P[0][0]},${H-B} Z`;
  const gid = 'g'+Math.random().toString(36).slice(2,7);
  return `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(pts.map(p=>p.label+' '+fmt(p.secs)).join(', '))}">
    <defs><linearGradient id="${gid}" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="var(--accent)" stop-opacity=".22"/><stop offset="1" stop-color="var(--accent)" stop-opacity="0"/></linearGradient></defs>
    <path d="${area}" fill="url(#${gid})"/>
    <path class="line" d="${d}" fill="none" stroke="var(--accent)" stroke-width="2.6" stroke-linecap="round"/>
    ${P.map(([x,yy],i)=>`<circle cx="${x}" cy="${yy}" r="${i===best?5.5:4}" fill="${i===best?'var(--gold)':'var(--surface)'}" stroke="${i===best?'var(--gold)':'var(--accent)'}" stroke-width="2.2"/>
      <text x="${x}" y="${yy-11}" text-anchor="middle" font-family="ui-rounded,-apple-system,sans-serif" font-weight="600" font-size="13" fill="var(--label)">${fmt(pts[i].secs)}</text>
      <text x="${P.length>1&&i===0?L:P.length>1&&i===P.length-1?W-R:x}" y="${H-5}" text-anchor="${P.length>1&&i===0?'start':P.length>1&&i===P.length-1?'end':'middle'}" font-family="-apple-system,sans-serif" font-size="11" fill="var(--label2)">${esc(pts[i].label)}</text>`).join('')}
  </svg>`;
}


// ---------- evolución por prueba ----------
const mediana = xs => { const v = xs.slice().sort((a,b)=>a-b), n = v.length; return n ? (n%2 ? v[(n-1)/2] : (v[n/2-1]+v[n/2])/2) : null; };
const pctTxt = x => `${Math.round(x*100)} %`;
function gruposEvo(a){
  const G = {};
  a.entradas.forEach(e => {
    if(!e.r?.segundos) return;
    const k = `${base(e.p.nombre)}|${e.c.piscina}`, cal = calOf(e.c.id);
    const g = G[k] ||= {k, nombre:base(e.p.nombre), piscina:e.c.piscina, pts:[], seed:null};
    const oks = e.p.resultados.filter(x=>x.estado==='OK' && x.segundos).map(x=>x.segundos).sort((x,y)=>x-y);
    const tot = oks.length, puesto = e.r.puesto;
    g.pts.push({c:e.c, cal, p:e.p, r:e.r, secs:e.r.segundos, puesto, tot, temp: cal?.temporada||'',
      pct: tot>1 ? (tot-puesto)/(tot-1) : 1, podio: oks[Math.min(2, tot-1)], media: mediana(oks), gan: oks[0], cat: e.p.categoria});
    if(e.s?.marca_seg && e.s.marca_piscina?.startsWith(String(e.c.piscina))) g.seeds = [...(g.seeds||[]), {secs:e.s.marca_seg, cal}];
  });
  return Object.values(G).map(g => {
    g.pts.sort((x,y)=>(x.cal?.inicio||'').localeCompare(y.cal?.inicio||''));
    g.seed = (g.seeds||[]).sort((x,y)=>(x.cal?.inicio||'').localeCompare(y.cal?.inicio||''))[0] || null;
    g.best = g.pts.reduce((m,x)=>!m||x.secs<m.secs?x:m, null);
    return g;
  }).sort((x,y)=>y.pts.length-x.pts.length || x.nombre.localeCompare(y.nombre,'es'));
}
function chartEvo(g, modo){
  const P = g.pts, n = P.length, W=340, H=modo==='p'?150:170, L=6, R=6, T=26, B=34;
  const xs = P.map((_,i)=> n===1 ? W/2 : L+22+i*(W-L-R-44)/(n-1));
  const lbl = (x,i,txt,y,cls) => `<text x="${n>1&&i===0?L:n>1&&i===n-1?W-R:x}" y="${y}" text-anchor="${n>1&&i===0?'start':n>1&&i===n-1?'end':'middle'}" class="${cls}">${txt}</text>`;
  let svg = '';
  // separación de temporadas
  P.forEach((pt,i)=>{ if(i>0 && pt.temp!==P[i-1].temp){ const x=(xs[i]+xs[i-1])/2; svg += `<line x1="${x}" x2="${x}" y1="10" y2="${H-B+4}" class="sep"/><text x="${x+4}" y="18" class="tag">${esc(pt.temp)}</text>`; } });
  if(modo==='p'){
    const y = v => T + (1-v)*(H-T-B);
    [0,0.5,1].forEach(v=> svg += `<line x1="0" x2="${W}" y1="${y(v)}" y2="${y(v)}" class="grid"/><text x="0" y="${y(v)-3}" class="tag">${v===1?'primero':v===0.5?'mitad de la tabla':'último'}</text>`);
    svg += `<polyline points="${P.map((pt,i)=>`${xs[i]},${y(pt.pct)}`).join(' ')}" class="ln"/>`;
    P.forEach((pt,i)=> svg += `<circle cx="${xs[i]}" cy="${y(pt.pct)}" r="4.5" class="pt ${pt.puesto<=3?'gold':''}"/>${lbl(xs[i],i,`${pt.puesto}º/${pt.tot}`,y(pt.pct)-10,'val')}${lbl(xs[i],i,esc(fecha(pt.cal||{inicio:'2000-01-01',fin:'2000-01-01'})),H-14,'ax')}`);
    return `<svg class="chart evo-svg anim rank" viewBox="0 0 ${W} ${H}" role="img" aria-label="Puesto en cada competición">${svg}</svg>`;
  }
  const vals = P.flatMap(pt=>[pt.secs, pt.podio, pt.media]).concat(g.seed?[g.seed.secs]:[]).filter(v=>v!=null);
  const mn = Math.min(...vals), mx = Math.max(...vals), pad = (mx-mn)*.18 || 1;
  const y = v => T + (v-(mn-pad))/((mx+pad)-(mn-pad))*(H-T-B);
  if(n>1){
    svg += `<polyline points="${P.map((pt,i)=>`${xs[i]},${y(pt.media)}`).join(' ')}" class="ref media"/>`;
    svg += `<polyline points="${P.map((pt,i)=>`${xs[i]},${y(pt.podio)}`).join(' ')}" class="ref podio"/>`;
  } else {
    svg += `<line x1="0" x2="${W}" y1="${y(P[0].media)}" y2="${y(P[0].media)}" class="ref media"/><line x1="0" x2="${W}" y1="${y(P[0].podio)}" y2="${y(P[0].podio)}" class="ref podio"/>`;
  }
  if(g.seed && n>0){ const sx = n===1 ? W/2-60 : L+4; svg += `<circle cx="${sx}" cy="${y(g.seed.secs)}" r="4" class="pt seed"/><line x1="${sx}" x2="${xs[0]}" y1="${y(g.seed.secs)}" y2="${y(P[0].secs)}" class="ref seedln"/>`; }
  let d = `M${xs[0]},${y(P[0].secs)}`;
  for(let i=1;i<n;i++){ const cx=(xs[i-1]+xs[i])/2; d += ` C${cx},${y(P[i-1].secs)} ${cx},${y(P[i].secs)} ${xs[i]},${y(P[i].secs)}`; }
  if(n>1) svg += `<path d="${d} L${xs[n-1]},${H-B} L${xs[0]},${H-B} Z" class="area"/><path d="${d}" class="ln line"/>`;
  P.forEach((pt,i)=>{ const best = pt===g.best;
    svg += `<circle cx="${xs[i]}" cy="${y(pt.secs)}" r="${best?6:4.5}" class="pt ${best?'gold':''}"/>${lbl(xs[i],i,fmt(pt.secs),y(pt.secs)-11,'val')}${lbl(xs[i],i,esc(fecha(pt.cal||{inicio:'2000-01-01',fin:'2000-01-01'})),H-14,'ax')}`; });
  return `<svg class="chart evo-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(P.map(pt=>fmt(pt.secs)).join(', '))}">${svg}</svg>
    <div class="legend"><span><i class="k ln"></i>Su tiempo</span><span><i class="k podio"></i>Podio</span><span><i class="k media"></i>Media de su categoría</span>${g.seed?'<span><i class="k seed"></i>Inscripción</span>':''}</div>`;
}
function chartLanes(g){
  const P = g.pts.slice().reverse(), n = P.length, W=340, L=78, R=334, LH=40, H=12+n*LH+26;
  const mx = Math.max(...P.map(pt=>Math.max(pt.secs-pt.gan, pt.media-pt.gan, 1))) * 1.1;
  const x = v => L + Math.max(0,v)/mx*(R-L);
  let svg = '';
  P.forEach((pt,i)=>{ const y = 12 + i*LH, cy = y + (LH-8)/2, xs = x(pt.secs-pt.gan), best = pt===g.best;
    svg += `<rect x="${L}" y="${y}" width="${R-L}" height="${LH-8}" rx="6" class="lane"/>
      <line x1="${L}" x2="${R}" y1="${y+LH-4}" y2="${y+LH-4}" class="rope"/>
      <line x1="${x(pt.podio-pt.gan)}" x2="${x(pt.podio-pt.gan)}" y1="${y+5}" y2="${y+LH-13}" class="mk podio"/>
      <line x1="${x(pt.media-pt.gan)}" x2="${x(pt.media-pt.gan)}" y1="${y+5}" y2="${y+LH-13}" class="mk media"/>
      <circle cx="${xs}" cy="${cy}" r="${best?8:7}" class="sw ${best?'gold':''}" style="--dx:${(L-xs).toFixed(1)}px;--d:${(i*0.18).toFixed(2)}s"/>
      <text x="${L-8}" y="${y+13}" text-anchor="end" class="ax">${esc(fecha(pt.cal||{inicio:'2000-01-01',fin:'2000-01-01'}))}</text>
      <text x="${L-8}" y="${y+27}" text-anchor="end" class="val fade" style="--d:${(i*0.18+0.5).toFixed(2)}s">${pt.secs===pt.gan?'Ganó':'+'+(pt.secs-pt.gan).toFixed(1).replace('.',',')+' s'}</text>`; });
  svg += `<line x1="${L}" x2="${L}" y1="8" y2="${12+n*LH-4}" class="wall"/><text x="${L+4}" y="${H-6}" class="tag">pared: el ganador</text>`;
  return `<svg class="chart evo-svg anim lanes" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(P.map(pt=>`${fecha(pt.cal||{inicio:'2000-01-01',fin:'2000-01-01'})}: a ${(pt.secs-pt.gan).toFixed(1)} segundos del ganador`).join('; '))}">${svg}</svg>
    <div class="legend"><span><i class="k sw"></i>Su tiempo</span><span><i class="k podio"></i>Podio</span><span><i class="k mediav"></i>Media de su categoría</span></div>`;
}
function chartSteps(g){
  const P = g.pts; if(P.length<2) return '';
  const st = P.slice(1).map((pt,i)=>({l:`${fecha(P[i].cal)} → ${fecha(pt.cal)}`, v:pt.secs-P[i].secs}));
  if(st.length>1) st.push({l:'Total', v:P.at(-1).secs-P[0].secs, tot:true});
  const W=340, cx=190, BH=22, GAP=36, H=st.length*GAP+8, mv=Math.max(...st.map(x=>Math.abs(x.v)))||1, sc=v=>v/mv*136;
  let svg = `<line x1="${cx}" x2="${cx}" y1="2" y2="${H-4}" class="grid"/>`;
  st.forEach((x,i)=>{ const y=6+i*GAP+12, w=sc(x.v), bad=x.v>0, txt=(x.v<0?'−':'+')+Math.abs(x.v).toFixed(2).replace('.',',')+' s', dentro=Math.abs(w)>64;
    svg += `<text x="0" y="${y-3}" class="ax ${x.tot?'strong':''}">${esc(x.l)}</text>
      <rect x="${w<0?cx+w:cx}" y="${y+2}" width="${Math.max(2,Math.abs(w))}" height="${BH}" rx="5" class="bar ${bad?'bad':'ok'} ${x.tot?'tot':''}" style="transform-origin:${w<0?'right':'left'};--d:${(i*0.15).toFixed(2)}s"/>
      <text x="${dentro?(w<0?cx-8:cx+8):(w<0?cx+w-6:cx+w+6)}" y="${y+18}" text-anchor="${w<0?'end':'start'}" class="${dentro?'inbar':'val'} fade" style="--d:${(i*0.15+0.4).toFixed(2)}s">${txt}</text>`; });
  return `<p class="minihead">De una competición a la siguiente</p><svg class="chart evo-svg anim steps" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(st.map(x=>x.l+' '+x.v.toFixed(2)).join('; '))}">${svg}</svg>`;
}

function cardEvo(g, abierta){
  const P = g.pts, n = P.length, last = P[n-1], first = P[0];
  const modo = (S.evo ||= {})[g.k] || 't';
  const dPod = last.secs - last.podio, dMed = last.secs - last.media;
  const medal = g.best.puesto<=3 ? `<span class="medal m${g.best.puesto}">${g.best.puesto}º</span>` : '';
  let resumen = '';
  if(n===1){
    resumen = `<div class="facts">
      <div><b>${last.puesto}º</b><span>de ${last.tot}</span></div>
      <div><b>${pctTxt(last.pct)}</b><span>mejor que su categoría</span></div>
      <div><b class="${dPod<=0?'up':''}">${dPod<=0?'Podio':dif(dPod)+' s'}</b><span>${dPod<=0?'en esta prueba':'del podio'}</span></div>
      <div><b class="${dMed<=0?'up':'down'}">${dif(dMed)} s</b><span>sobre la media</span></div></div>
      <p class="hint" style="margin:10px 0 0">Su estreno en esta prueba. Con la próxima competición verás su evolución.</p>`;
  } else {
    const d = last.secs-first.secs, pct = d/first.secs*100;
    resumen = `<div class="trend ${d>0?'bad':''}"><b>${fmt(first.secs)} → ${fmt(last.secs)}</b><span>De la primera a la última: ${d<0?'ha bajado':'ha subido'} ${Math.abs(d).toFixed(2).replace('.',',')} s (${Math.abs(pct).toFixed(1).replace('.',',')} %) en ${n} competiciones</span></div>
      <div class="facts">
      <div><b>${last.puesto}º</b><span>de ${last.tot}, la última</span></div>
      <div><b>${pctTxt(last.pct)}</b><span>mejor que su categoría</span></div>
      <div><b class="${dPod<=0?'up':''}">${dPod<=0?'Podio':dif(dPod)+' s'}</b><span>${dPod<=0?'la última vez':'del podio'}</span></div></div>`;
    if(n>=5){ // tendencia por temporada
      const temps = [...new Set(P.map(x=>x.temp))];
      resumen += `<div class="temps">${temps.map(t=>{ const q=P.filter(x=>x.temp===t), b=q.reduce((m,x)=>x.secs<m?x.secs:m, Infinity); return `<div><span>${esc(t||'—')}</span><b>${fmt(b)}</b><span>${q.length} comp.</span></div>`; }).join('')}</div>`;
    }
  }
  return `<details class="evo2" id="evo-${esc(g.k).replace(/[^a-zA-Z0-9]/g,'_')}" ${abierta?'open':''}>
    <summary><div class="evohead"><div><h3>${esc(g.nombre)}</h3><div class="s">Piscina de ${g.piscina} m. ${n===1?'Una competición':`${n} competiciones`}</div></div>
      <div class="pb"><span>Mejor marca</span><b class="count" data-v="${g.best.secs}">${fmt(g.best.secs)}</b>${medal}</div></div></summary>
    ${resumen}
    ${n>1 ? `<div class="seg" role="group" style="margin:14px 0 4px"><button data-evo="${esc(g.k)}|t" aria-pressed="${modo==='t'}">Carriles</button><button data-evo="${esc(g.k)}|p" aria-pressed="${modo==='p'}">Puesto</button></div>` : ''}
    ${n>1 && modo==='p' ? chartEvo(g,'p') : chartLanes(g)}
    ${chartSteps(g)}
  </details>`;
}

// ---------- portada: competiciones ----------
function vHome(){
  const prox = CAL.filter(e=>d8(e.fin)>=HOY).reverse();
  const pasadas = CAL.filter(e=>d8(e.fin)<HOY);
  const miClub = CLUB_FAV || S.follows.map(id=>A.get(id)).find(Boolean)?.club;
  let h = `<div class="topbar"><span class="pill">${I.pulse}Salvamento CV</span><a class="rbtn" href="#/ajustes" aria-label="Ajustes">${I.gear}</a></div>
    <h1 class="lt" data-title="Competiciones">Competiciones<small>Salvamento y socorrismo en la Comunitat Valenciana</small></h1>`;
  if(!prox.length){
    h += `<div class="card soft"><b>Sin próximas competiciones</b><p class="hint" style="margin:4px 0 0">La federación aún no ha publicado la siguiente. Aparecerá aquí en cuanto la suba.</p></div>`;
  } else {
    const tarjeta = (e, k) => {
      const dias = Math.round((d8(e.inicio)-HOY)/864e5);
      const enCurso = dias<0;
      const cuando = enCurso ? 'En curso' : dias===0 ? 'Hoy' : dias===1 ? 'Mañana' : `Dentro de ${dias} días`;
      const c = compOf(e.id), vivo = c && enDirecto(c);
      const etiqueta = vivo ? '<span class="tag live">En directo</span>' : k===0 && !e.ambito ? '<span class="tag">Próxima</span>' : e.tipo==='tecnificacion' ? '<span class="tag nac">Tecnificación</span>' : e.ambito==='nacional' ? '<span class="tag nac">Cto. de España</span>' : e.ambito==='internacional' ? '<span class="tag nac">Internacional</span>' : e.prevista ? '<span class="tag soft">Prevista</span>' : k===0 ? '<span class="tag">Próxima</span>' : '';
      const insc = e.inscripcion && e.inscripcion >= ymd(HOY) ? `<div style="margin-top:8px"><span class="badge glassb">Inscripción hasta el ${fecha({inicio:e.inscripcion,fin:e.inscripcion},true).replace(/ \d{4}$/,'')}</span></div>` : '';
      return `<a class="hero" href="#/c/${e.id}">${poster(e,'')}${etiqueta}
        <div class="glass"><div class="when">${cuando}, ${fecha(e,true)}${e.horario?`, ${esc(e.horario)}`:''}</div>
        <div class="ttl">${esc(e.titulo)}</div><div class="where">${esc([e.categorias,e.lugar||(e.prevista?'Sede por determinar':'')].filter(Boolean).join('. ')) || 'Detalles en la web de la federación'}</div>
        ${e.docs&&Object.keys(e.docs).length?`<div style="margin-top:10px"><span class="badge glassb">${Object.keys(e.docs).join(', ')} publicados</span></div>`:insc}</div></a>`;
    };
    h += `<div class="heros" aria-label="Próximas competiciones">${prox.map(tarjeta).join('')}</div>
      ${prox.length>1?`<p class="hint" style="text-align:center;margin-top:-4px">Desliza para ver las siguientes, ${prox.length} en total</p>`:''}`;
  }
  const acc = [
    ['#celebradas', I.trophy, 'Resultados'],
    [miClub ? `#/club/${encodeURIComponent(miClub)}` : '#/clubes', I.club, miClub ? 'Mi club' : 'Clubes'],
    ['#/siguiendo', I.star, 'Siguiendo'],
    ['#/ajustes', I.gear, 'Ajustes'],
  ];
  h += `<nav class="acc" aria-label="Accesos">${acc.map(([href,ic,l])=>`<a href="${href}" ${href==='#celebradas'?'data-ancla="celebradas"':''}><span class="ico">${ic}</span>${l}</a>`).join('')}</nav>`;
  const temporadas = [...new Set(pasadas.map(e=>e.temporada||''))];
  if(pasadas.length) h += `<h2 class="sec" id="celebradas">Ya celebradas</h2>`;
  temporadas.forEach(t => {
    const es = pasadas.filter(e=>(e.temporada||'')===t);
    if(es.length) h += `<div class="subsec">${t?`Temporada ${t}`:'Otras'}</div>` + list(es);
  });
  return h;
}

// ---------- ajustes ----------
// Buzón: los mensajes van a un formulario de Google que solo ve quien mantiene la app
const BUZON = { url:'https://docs.google.com/forms/d/e/1FAIpQLScVwE7HnGn9oK6FhCm1RLnRdrWgcz14NELR5x13c1aFnztBCA/formResponse',
  tipo:'entry.1635674596', msg:'entry.536243289', mail:'entry.1831356622', tipos:['Sugerencias','Retirar datos'] };
function abrirBuzon(tipo){
  const retirar = tipo==='Retirar datos';
  hojaTexto(retirar?'Pedir que se retire un dato':'Buzón de sugerencias', `<form id="buzon" class="buzon" novalidate>
    <div class="seg" role="group" aria-label="Tipo de mensaje">${BUZON.tipos.map(t=>`<button type="button" data-btipo="${t}" aria-pressed="${t===tipo}">${t==='Sugerencias'?'Sugerencia':'Retirar un dato'}</button>`).join('')}</div>
    <input type="hidden" name="tipo" value="${tipo}">
    <label class="blab" for="bmsg">Mensaje</label>
    <textarea id="bmsg" name="msg" rows="6" maxlength="3000" required placeholder="${retirar?'Di qué dato quieres que quitemos: nombre, competición y prueba.':'Qué mejorarías o qué has echado en falta.'}"></textarea>
    <label class="blab" for="bmail">Correo para responderte <span>(opcional)</span></label>
    <input id="bmail" name="mail" type="email" inputmode="email" autocomplete="email" placeholder="tu@correo.com">
    <p class="hint">Solo lo lee quien mantiene la app. El correo se usa únicamente para contestarte.</p>
    <p class="berr" id="berr" hidden></p>
    <button type="submit" class="bsend">Enviar</button></form>`);
}
async function enviarBuzon(f){
  const msg = f.msg.value.trim(), mail = f.mail.value.trim(), err = $('#berr');
  const fallo = t => { err.textContent = t; err.hidden = false; };
  if(msg.length < 3) return fallo('Escribe el mensaje antes de enviarlo.');
  if(mail && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(mail)) return fallo('El correo no parece correcto. Revísalo o déjalo vacío.');
  const b = f.querySelector('.bsend'); b.disabled = true; b.textContent = 'Enviando…'; err.hidden = true;
  const body = new URLSearchParams({[BUZON.tipo]:f.tipo.value, [BUZON.msg]:msg, [BUZON.mail]:mail});
  try{
    await fetch(BUZON.url, {method:'POST', mode:'no-cors', body});
    $('#sheetBody').innerHTML = `<h2>Mensaje enviado</h2><p>Recibido, gracias.${mail?' Te contestaremos a '+esc(mail)+'.':''}</p>${f.tipo.value==='Retirar datos'?'<p class="hint">Los datos se retiran en cuanto se revisa el mensaje.</p>':''}`;
  }catch(_){ b.disabled = false; b.textContent = 'Enviar'; fallo('No se ha podido enviar. Comprueba la conexión y vuelve a probar.'); }
}
document.addEventListener('submit', e => { if(e.target.id==='buzon'){ e.preventDefault(); enviarBuzon(e.target); } });
const fila = (ic, t, s, attrs) => `<${attrs.startsWith('href')?'a':'button'} class="cell bt srow" ${attrs}><span class="sico">${ic}</span><div class="main"><div class="t">${t}</div>${s?`<div class="s">${s}</div>`:''}</div><span class="arr">${I.arrow}</span></${attrs.startsWith('href')?'a':'button'}>`;
function vAjustes(){
  const t = store.get('tema','light');
  return `<h1 class="lt" data-title="Ajustes">Ajustes</h1>
    <div class="group" style="padding:14px 16px 4px"><div class="cell" style="padding:0;min-height:0"><span class="sico">${I.sun}</span><div class="main"><div class="t">Apariencia</div></div></div>
      <div class="seg" role="group" aria-label="Apariencia" style="margin:12px 0 12px">${[['light','Claro'],['dark','Oscuro'],['auto','Como el móvil']].map(([k,l])=>`<button data-tema="${k}" aria-pressed="${t===k}">${l}</button>`).join('')}</div></div>
    <h2 class="gtitle">Información y contacto</h2>
    <div class="group">
      ${fila(I.mail,'Buzón de sugerencias','Cuéntanos qué mejorarías', 'data-buzon="Sugerencias"')}
      ${fila(I.info,'Sobre esta app','Qué es y de dónde salen los datos','data-sobre="1"')}
      ${fila(I.ext,'Web de la federación','fsscv.es','href="https://fsscv.es/proximas-competiciones/" target="_blank" rel="noopener"')}
    </div>
    <h2 class="gtitle">Privacidad</h2>
    <div class="group">
      ${fila(I.shield,'Pedir que se retire un dato','Lo quitamos sin preguntas', 'data-buzon="Retirar datos"')}
      ${fila(I.folder,'Aviso legal','App no oficial','data-legal="1"')}
    </div>
    ${robotTxt()}
    <p class="foot" style="margin-top:22px">Salvamento CV. ${D.competiciones.length} competiciones con resultados.</p>`;
}
function robotTxt(){
  const r = D.robot; if(!r?.fin) return '';
  const f = new Date(r.fin), dias = Math.round((new Date(ymd(HOY)) - new Date(ymd(f)))/864e5);
  const cuando = (dias===0?'hoy':dias===1?'ayer':`hace ${dias} días`) + ' a las ' + f.toLocaleTimeString('es-ES',{hour:'2-digit',minute:'2-digit'});
  return `<h2 class="gtitle">Robot</h2><div class="group"><div class="cell"><div class="main"><div class="t">Última revisión: ${cuando}</div>
    <div class="s">${r.competiciones_revisadas||0} competiciones revisadas, ${r.nuevas||0} nuevas, ${r.procesadas||0} con resultados leídos${r.errores?`, ${r.errores} con error`:''}.${r.avisos?.length?` <span style="opacity:.75">${esc(r.avisos.join(' y '))} no disponible en ese momento; se reintenta en el siguiente repaso.</span>`:''}</div></div></div></div>`;
}
function hojaTexto(titulo, html){ $('#sheetBody').innerHTML = `<h2>${titulo}</h2>${html}`; document.body.classList.add('open'); }
function list(es){
  return `<div class="group">` + es.map(e=>`<a class="cell indent" href="#/c/${e.id}">${poster(e)}
    <div class="main"><div class="dateb">${fecha(e)}</div><div class="t wrap">${esc(e.titulo)}</div><div class="s">${esc([e.categorias,e.lugar].filter(Boolean).join('. '))}</div>
    ${e.conDatos?'<div style="margin-top:5px"><span class="badge live">Resultados</span></div>':''}</div>${I.chev}</a>`).join('') + `</div>`;
}

// ---------- españoles en internacionales (Liveheats) ----------
// Traducción al español de lo que llega en inglés (pruebas, rondas, eventos y países).
const LH_PRUEBAS = [
  [/line\s*throw/i,'Lanzamiento de cuerda'],
  [/\bSERC\b/i,'Respuesta a emergencia simulada (SERC)'],
  [/ocean\s*lifesaver\s*relay/i,'Relevo socorrista en el mar'],
  [/1\s*km.*run/i,'Carrera de 1 km en la playa'],
  [/4\s*x\s*50.*obstacle/i,'Relevo 4x50 m natación con obstáculos'],
  [/4\s*x\s*25.*manikin/i,'Relevo 4x25 m remolque de maniquí'],
  [/4\s*x\s*50.*medley/i,'Relevo 4x50 m combinada de salvamento'],
  [/4\s*x\s*50.*(lifesaver|tow|rescue)/i,'Relevo 4x50 m socorrista'],
  [/100.*manikin\s*carry.*fins/i,'100 m remolque de maniquí con aletas'],
  [/100.*manikin\s*tow.*fins/i,'100 m socorrista'],
  [/50.*manikin\s*carry/i,'50 m remolque de maniquí'],
  [/100.*rescue\s*medley/i,'100 m combinada de salvamento'],
  [/200.*super\s*life\s*saver/i,'200 m supersocorrista'],
  [/200.*obstacle/i,'200 m natación con obstáculos'],
  [/100.*obstacle/i,'100 m natación con obstáculos'],
  [/50.*obstacle/i,'50 m natación con obstáculos'],
  [/beach\s*flags/i,'Banderas en la playa'],
  [/beach\s*sprint\s*relay|sprint\s*relay/i,'Relevo sprint en la playa'],
  [/beach\s*sprint/i,'Sprint en la playa'],
  [/beach\s*relay/i,'Relevo en la playa'],
  [/2\s*km.*(beach\s*)?run/i,'Carrera de 2 km en la playa'],
  [/taplin/i,'Relevo Taplin'],
  [/ocean\s*(man|woman)?\s*relay|ocean\s*relay/i,'Relevo Ocean'],
  [/ocean\s*woman/i,'Oceanwoman'],
  [/ocean\s*man/i,'Oceanman'],
  [/rescue\s*tube/i,'Rescate con tubo de rescate'],
  [/board\s*rescue/i,'Rescate con tabla'],
  [/board\s*relay/i,'Relevo de tabla'],
  [/board\s*race|board/i,'Carrera de tabla'],
  [/ski\s*relay/i,'Relevo de surf ski'],
  [/ski\s*race|ski/i,'Carrera de surf ski'],
  [/surf\s*teams/i,'Natación en el mar por equipos'],
  [/surf\s*race|surf\s*swim|swim/i,'Natación en el mar'],
];
const LH_PAISES = {spain:'España',australia:'Australia',italy:'Italia','new zealand':'Nueva Zelanda',germany:'Alemania',france:'Francia',belgium:'Bélgica',netherlands:'Países Bajos','great britain':'Gran Bretaña','united kingdom':'Reino Unido',japan:'Japón','south africa':'Sudáfrica',usa:'Estados Unidos','united states':'Estados Unidos',poland:'Polonia',ireland:'Irlanda',portugal:'Portugal',egypt:'Egipto',denmark:'Dinamarca',sweden:'Suecia',switzerland:'Suiza',canada:'Canadá',brazil:'Brasil',argentina:'Argentina',hong:'Hong Kong',singapore:'Singapur',china:'China',korea:'Corea del Sur',czechia:'Chequia','czech republic':'Chequia',hungary:'Hungría',austria:'Austria',ukraine:'Ucrania',norway:'Noruega',finland:'Finlandia',mexico:'México',chile:'Chile',colombia:'Colombia',india:'India',iran:'Irán',thailand:'Tailandia',malaysia:'Malasia',estonia:'Estonia',lithuania:'Lituania',latvia:'Letonia',slovakia:'Eslovaquia',slovenia:'Eslovenia',croatia:'Croacia',serbia:'Serbia',turkey:'Turquía',israel:'Israel',greece:'Grecia',scotland:'Escocia',wales:'Gales',england:'Inglaterra',uruguay:'Uruguay',peru:'Perú',venezuela:'Venezuela','sri lanka':'Sri Lanka',philippines:'Filipinas',indonesia:'Indonesia',namibia:'Namibia',zimbabwe:'Zimbabue',mauritius:'Mauricio',morocco:'Marruecos',tunisia:'Túnez',senegal:'Senegal',kenya:'Kenia',nigeria:'Nigeria'};
// Liveheats pone "ESP - Spain" o "GER - Club X": se quita el código del país del principio.
const lhSinCodigo = n => (n||'').replace(/^[A-Z]{3}\s*-\s*/, '').trim();
const LH_COD = {ESP:'España',AUS:'Australia',NZL:'Nueva Zelanda',ITA:'Italia',GER:'Alemania',FRA:'Francia',BEL:'Bélgica',NED:'Países Bajos',GBR:'Gran Bretaña',JPN:'Japón',RSA:'Sudáfrica',USA:'Estados Unidos',POL:'Polonia',IRL:'Irlanda',POR:'Portugal',EGY:'Egipto',DEN:'Dinamarca',SWE:'Suecia',SUI:'Suiza',CAN:'Canadá',BRA:'Brasil',ARG:'Argentina',HKG:'Hong Kong',SGP:'Singapur',CHN:'China',KOR:'Corea del Sur',CZE:'Chequia',HUN:'Hungría',AUT:'Austria',UKR:'Ucrania',NOR:'Noruega',FIN:'Finlandia',MEX:'México',CHI:'Chile',COL:'Colombia',IND:'India',IRI:'Irán',THA:'Tailandia',MAS:'Malasia',EST:'Estonia',LTU:'Lituania',LAT:'Letonia',SVK:'Eslovaquia',SLO:'Eslovenia',CRO:'Croacia',SRB:'Serbia',TUR:'Turquía',ISR:'Israel',GRE:'Grecia',URU:'Uruguay',PER:'Perú',SRI:'Sri Lanka',PHI:'Filipinas',INA:'Indonesia',NAM:'Namibia',ZIM:'Zimbabue',MRI:'Mauricio',MAR:'Marruecos',TUN:'Túnez',SEN:'Senegal',KEN:'Kenia',NGR:'Nigeria',KSA:'Arabia Saudí'};
const lhPaisCod = e => LH_COD[(/^([A-Z]{3})\s*-/.exec(e||'')||[])[1]] || '';
const lhPais = n => LH_PAISES[lhSinCodigo(n).toLowerCase()] || lhSinCodigo(n) || '';
// Pruebas aún no nadadas: Liveheats pone puesto 1 y total 0 a todos, así que lo que cuenta es que haya total.
const lhHecho = f => f.total > 0;
// En el interclubes cada uno compite por su club: se pone al lado del nombre.
const lhClub = (f, ev) => /interclub/i.test(ev?.nombre||'') && f.equipo && !f.relevo ? lhMayus(lhSinCodigo(f.equipo)) : '';
const lhMayus = n => n && n === n.toUpperCase() ? n.toLowerCase().replace(/(^|[\s'-])(\p{L})/gu, (m,a,b)=>a+b.toUpperCase()) : n;
function lhCategoria(t){
  const edad = /(\d{2}\s*-\s*\d{2}|\d{2}\+)/.exec(t);
  const c = /youth|junior/i.test(t) ? 'Júnior' : edad ? 'Máster '+edad[1].replace(/\s/g,'') : /master/i.test(t) ? 'Máster' : /open|senior/i.test(t) ? 'Absoluta' : '';
  const g = /mixed/i.test(t) ? 'mixta' : /women|female|girls?\b|ladies/i.test(t) ? 'femenina' : /\bmen\b|\bmale\b|boys?\b/i.test(t) ? 'masculina' : '';
  return [c, g].filter(Boolean).join(' ');
}
function lhPrueba(t){
  const m = LH_PRUEBAS.find(([re])=>re.test(t||''));
  const cat = lhCategoria(t);
  return (m ? m[1] : t) + (m && cat ? ' · ' + cat.charAt(0).toUpperCase() + cat.slice(1) : '');
}
function lhRonda(r){
  const t = (r||'').trim();
  return t.replace(/^heats?$/i,'Series').replace(/^semi[\s-]*finals?$/i,'Semifinal').replace(/^quarter[\s-]*finals?$/i,'Cuartos de final')
    .replace(/^([A-D])\s*final$/i,'Final $1').replace(/^final\s*([A-D])$/i,'Final $1').replace(/^round\s*(\d+)$/i,'Ronda $1').replace(/^repechage$/i,'Repesca');
}
function lhEvento(t){
  const tipo = /interclub/i.test(t) ? 'Interclubes' : /national/i.test(t) ? 'Selecciones' : '';
  const cat = /youth|junior/i.test(t) ? 'júnior' : /open/i.test(t) ? 'absolutas' : /master/i.test(t) ? 'máster' : '';
  const medio = /pool/i.test(t) ? 'Piscina' : /ocean|beach|surf/i.test(t) ? 'Playa' : '';
  return tipo || medio ? [[tipo, tipo==='Interclubes'&&cat==='absolutas'?'absolutos':cat].filter(Boolean).join(' '), medio].filter(Boolean).join(' · ') : (t||'');
}
// Liveheats da el tiempo en "total"; si viene en milésimas (más de 1000) se pasa a segundos.
const lhEsTiempo = (t, formato) => /tim|elapsed|ms/i.test(formato||'') || t>1000;
// En pruebas de playa por puestos no hay tiempo que enseñar: solo el puesto.
const lhTiempo = (t, formato) => t==null || t===0 ? '' : lhEsTiempo(t, formato) ? fmt(t>1000 ? t/1000 : t) : '';
const lhNombre = f => { const n = lhSinCodigo(f.nombre).split(' Team ')[0]; return /^(spain|españa|espana|esp)\b/i.test(n) ? 'Equipo de España'+(/\s[A-D2-9]$/.test(n)?' '+n.slice(-1):'') : lhMayus(n); };
const lhHora = iso => { if(!iso) return ''; const d = new Date(iso); return isNaN(d) ? '' : d.toLocaleString('es-ES',{weekday:'short',day:'numeric',hour:'2-digit',minute:'2-digit',timeZone:'Europe/Madrid'}); };
// Resumen del día en una frase por persona: "Mario Gineres 2.º en 100 m socorrista y 5.º en 200 m supersocorrista".
// Por cada persona y prueba cuenta su última ronda nadada; si no es la final, se dice ("3.º en series de...").
const lhEsFinal = r => /final/i.test(r||'') && !/semi|quarter|cuartos/i.test(r||'');
const lhDia = iso => { const d = new Date(iso); return isNaN(d) ? '' : d.toLocaleDateString('sv-SE',{timeZone:'Europe/Madrid'}); };
function lhResumen(L){
  const dias = {};
  for(const ev of L.eventos) for(const pr of ev.pruebas){
    const [base, catTxt=''] = lhPrueba(pr.prueba).split(' · ');
    const cat = catTxt.replace(/\s+(femenina|masculina|mixta)$/,'').toLowerCase();   // "júnior", "absoluta", "máster 30-34"
    const ultima = {};
    for(const se of pr.series) for(const f of se.espanoles){
      if(!lhHecho(f)) continue;
      const k = lhNombre(f) + (/^Equipo de España/.test(lhNombre(f)) && cat ? ` (${cat})` : ''), prev = ultima[k];
      if(!prev || (se.orden_ronda||0) >= (prev.se.orden_ronda||0)) ultima[k] = {se, f};
    }
    for(const [quien, {se, f}] of Object.entries(ultima)){
      const dia = lhDia(se.hora || se.fin) || ev.fecha?.slice(0,10) || '';
      const gen = (/(femenina|masculina|mixta)$/.exec(catTxt)||[])[1];
      const prueba = base + (/^Equipo de España/.test(quien) ? (gen ? ` (${gen})` : '') : (cat ? ` (${cat})` : ''));
      const txt = lhEsFinal(se.ronda) ? `${f.puesto}.º en ${prueba}` : `${f.puesto}.º en ${lhRonda(se.ronda).toLowerCase()} de ${prueba}`;
      ((dias[dia] ||= {})[quien] ||= []).push({txt, p: f.puesto, fin: lhEsFinal(se.ronda)});
    }
  }
  const orden = Object.keys(dias).sort().reverse();
  if(!orden.length) return '';
  const hoy = lhDia(new Date().toISOString());
  const linea = (q, xs) => `<li><b>${esc(q)}</b> ${esc(xs.map(x=>(x.fin&&x.p<=3?['🥇','🥈','🥉'][x.p-1]+' ':'')+x.txt).join(' y '))}</li>`;
  const personas = d => Object.entries(dias[d])
    .map(([q, xs]) => ({q, xs: xs.sort((a,b)=>(b.fin-a.fin)||a.p-b.p), mejor: Math.min(...xs.filter(x=>x.fin).map(x=>x.p), 99)}))
    .sort((a,b)=>a.mejor-b.mejor);
  // A la vista solo las medallas (sus pruebas de podio); el resto de puestos, al desplegar.
  const bloque = d => {
    const P = personas(d), med = P.filter(x=>x.mejor<=3);
    const vista = med.length ? med : P.slice(0,4);
    const corto = vista.map(({q, xs}) => { const m = xs.filter(x=>x.fin&&x.p<=3); const ver = m.length ? m : xs.slice(0,1);
      return linea(q, ver).replace('</li>', xs.length>ver.length ? ` <span class="mas">y ${xs.length-ver.length} más</span></li>` : '</li>'); }).join('');
    const total = P.reduce((n,x)=>n+x.xs.length, 0), medallas = P.reduce((n,x)=>n+x.xs.filter(y=>y.fin&&y.p<=3).length, 0);
    return `<p class="rescuenta">${medallas ? `${medallas} medalla${medallas>1?'s':''} · ` : ''}${total} resultado${total>1?'s':''}</p><ul>${corto}</ul>`
      + `<details class="resant"><summary>Ver todos los puestos</summary><ul>${P.map(({q,xs})=>linea(q,xs)).join('')}</ul></details>`;
  };
  const titulo = d => d===hoy ? 'Hoy' : new Date(d+'T12:00').toLocaleDateString('es-ES',{weekday:'long', day:'numeric', month:'long'});
  let h = `<div class="resumen"><h3>${orden[0]===hoy ? 'España hoy' : 'España el '+esc(titulo(orden[0]))}</h3>${bloque(orden[0])}</div>`;
  if(orden.length>1) h += `<details class="resant"><summary>Días anteriores</summary>${orden.slice(1).map(d=>`<div class="resumen"><h3>${esc(titulo(d).replace(/^./,c=>c.toUpperCase()))}</h3>${bloque(d)}</div>`).join('')}</details>`;
  return h;
}
// Página de una prueba de Liveheats: todas sus rondas y series con españoles, con todos los participantes.
function vLhPrueba(cid, key){
  const e = calOf(cid), [eid, pid] = (key||'').split('|');
  const ev = e?.lh?.eventos.find(x=>String(x.id)===eid);
  const pr = ev && (ev.pruebas.find(x=>String(x.id)===pid) || ev.pruebas[+pid]);
  if(!pr) return `<div class="empty"><b>No encuentro esta prueba</b>Vuelve a la competición y elige otra.</div>`;
  let h = `<h1 class="lt" data-title="${esc(lhPrueba(pr.prueba))}">${esc(lhPrueba(pr.prueba))}<small>${esc(lhEvento(ev.nombre))}</small></h1>`;
  const series = pr.series.slice().sort((a,b)=>(b.orden_ronda||0)-(a.orden_ronda||0) || (a.serie||0)-(b.serie||0));
  for(const se of series){
    const filas = se.todos?.length ? se.todos.filter(f=>f.n||f.e) : se.espanoles.map(f=>({n:f.nombre, e:f.equipo, p:f.puesto, t:f.total, c:f.calle, esp:true, eq:f.relevo}));
    const nadada = filas.some(f=>f.t>0);
    const orden = nadada ? filas.slice().sort((a,b)=>(a.t>0?a.p:99)-(b.t>0?b.p:99)) : filas.slice().sort((a,b)=>(a.c??99)-(b.c??99));
    const cuando = se.hora ? lhHora(se.hora) : 'Hora sin publicar';
    h += `<h2 class="gtitle">${esc([lhRonda(se.ronda), se.serie!=null?'serie '+(se.serie+1):''].filter(Boolean).join(', '))}<span class="lhcuando">${nadada?'Terminada':esc(cuando)}</span></h2><div class="group">`;
    for(const f of orden){
      const nombre = f.eq ? (lhSinCodigo(f.n).split(' Team ')[0] === lhSinCodigo(f.e) || !f.n ? lhPais(f.e) : lhSinCodigo(f.n).split(' Team ')[0]) : lhMayus(f.n);
      const quien = /^(spain|españa|espana)$/i.test(nombre) ? 'España' : lhPais(nombre);
      const de = f.eq ? (/interclub/i.test(ev.nombre) ? lhPaisCod(f.e) : '') : (/interclub/i.test(ev.nombre) ? [lhPais(f.e), lhPaisCod(f.e)].filter(Boolean).join(', ') : lhPais(f.e));
      const t = lhTiempo(f.t, se.formato) || (f.t>0 && !/placing/i.test(se.formato||'') ? String(+(+f.t).toFixed(2)).replace('.',',')+' pts' : '');
      const izq = nadada ? (f.t>0 ? f.p : '') : (se.calles && f.c!=null ? f.c+1 : '');
      h += `<div class="cell ${f.esp?'hl':''}"><span class="pos ${nadada&&f.t>0&&f.p<=3?'p'+f.p:''}">${izq}</span><div class="main"><div class="t">${esc(quien)}</div>${de?`<div class="s">${esc(de)}</div>`:''}</div><span class="r">${nadada?`<span class="time">${esc(t)}</span>`:(se.calles?'<span class="delta">calle</span>':'')}</span></div>`;
    }
    h += `</div>`;
  }
  if(pr.id) h += `<div class="actions"><a class="chip" href="https://liveheats.com/events/${esc(ev.id)}/divisions/${esc(pr.id)}" target="_blank" rel="noopener">${I.ext}Ver en Liveheats</a></div>`;
  h += `<p class="hint">Solo salen las series en las que nada algún español. Datos de Liveheats, cada 15 minutos.</p>`;
  return h;
}
function lhBloque(L, cid){
  let h = `<h2 class="sec">España en la competición</h2><p class="hint">Piscina y playa, individual y por equipos. Resultados de Liveheats, la web oficial de resultados de la ILS. Se actualizan cada 15 minutos; horas de España.</p>`;
  const varios = L.eventos.length > 1, ahora = Date.now();
  h += lhResumen(L);
  // Una fila por prueba: sus españoles juntos (máx. 3 nombres) y la hora de su próxima serie.
  const porPrueba = [];
  for(const ev of L.eventos) ev.pruebas.forEach((pr, pi) => {
    const pend = pr.series.map(se => ({se, quedan: se.espanoles.filter(f=>!lhHecho(f))})).filter(x=>x.quedan.length);
    if(!pend.length) return;
    const conHora = pend.filter(x=>x.se.hora).map(x=>({...x, t: Date.parse(x.se.hora)})).filter(x=>x.t > ahora - 30*60e3).sort((a,b)=>a.t-b.t);
    const primera = conHora[0] || pend[0];
    const nombres = [...new Map(pend.flatMap(x=>x.quedan).map(f=>[lhNombre(f), f])).values()];
    porPrueba.push({ev, pr, pi, t: conHora[0]?.t ?? null, se: primera.se, nombres});
  });
  const conT = porPrueba.filter(x=>x.t!=null).sort((a,b)=>a.t-b.t), sinT = porPrueba.filter(x=>x.t==null && !x.pr.series.some(se=>se.hora && Date.parse(se.hora) <= ahora - 30*60e3 && se.espanoles.some(lhHecho)));
  const filaProx = x => {
    const ir = `#/c/${encodeURIComponent(cid)}/lh/${encodeURIComponent(x.ev.id+'|'+(x.pr.id||x.pi))}`;
    const quien = x.nombres.slice(0,3).map(f=>lhNombre(f)+(lhClub(f,x.ev)?` (${lhClub(f,x.ev)})`:'')).join(', ') + (x.nombres.length>3 ? ` y ${x.nombres.length-3} más` : '');
    return `<a class="cell" href="${ir}"><div class="main"><div class="t" style="white-space:normal">${esc(lhPrueba(x.pr.prueba))}</div><div class="s">${esc(lhRonda(x.se.ronda))}${varios?' · '+esc(lhEvento(x.ev.nombre)):''} · ${esc(quien)}</div></div><span class="r"><span class="delta">${x.t!=null?esc(lhHora(x.se.hora)):'Sin hora'}</span></span></a>`;
  };
  if(conT.length || sinT.length){
    h += `<h2 class="gtitle">Cuándo compite España</h2>`;
    if(conT.length) h += `<div class="group">${conT.slice(0,5).map(filaProx).join('')}</div>`;
    if(conT.length>5) h += `<details class="resant"><summary>Ver las ${conT.length-5} restantes</summary><div class="group">${conT.slice(5).map(filaProx).join('')}</div></details>`;
    if(sinT.length) h += `<details class="resant"><summary>Sin hora todavía: ${sinT.length} prueba${sinT.length>1?'s':''}</summary><div class="group">${sinT.map(filaProx).join('')}</div><p class="hint">La organización ya ha hecho las series pero aún no ha dicho a qué hora. Saldrá en cuanto la ponga.</p></details>`;
  }
  // Primero las selecciones y los clubes, los máster al final; dentro, lo más reciente primero. Sin españoles, no sale.
  const eventos = L.eventos.filter(ev => ev.pruebas.length || (Array.isArray(ev.paises) && ev.paises.some(p=>/^ESP\b|spain/i.test(p.pais||''))))
    .sort((a,b) => (/master/i.test(a.nombre)-/master/i.test(b.nombre)) || (b.fecha||'').localeCompare(a.fecha||''));
  for(const ev of eventos){
    if(varios) h += `<h2 class="sec">${esc(lhEvento(ev.nombre))}</h2>`;
    const P = Array.isArray(ev.paises) ? ev.paises : [];
    if(P.length){
      const esp = P.find(p=>/^ESP\b/.test(p.pais||'') || /^(spain|españa|espana)$/i.test(lhSinCodigo(p.pais)));
      const top = P.slice(0,5); if(esp && !top.includes(esp)) top.push(esp);
      h += `<h2 class="gtitle">Clasificación por países</h2><div class="group">${top.map(p=>`<div class="cell ${p===esp?'hl':''}"><span class="dorsal">${p.puesto??''}º</span><div class="main"><div class="t">${esc(lhPais(p.pais))}</div></div><span class="r">${p.puntos!=null?String(+(+p.puntos).toFixed(1)).replace('.',',')+' pts':''}</span></div>`).join('')}</div>`;
    }
    ev.pruebas.forEach((pr, pi) => {
      const ir = `#/c/${encodeURIComponent(cid)}/lh/${encodeURIComponent(ev.id+'|'+(pr.id||pi))}`;
      h += `<a class="gtitle lhlink" href="${ir}">${esc(lhPrueba(pr.prueba))}${I.chev}</a><div class="group">`;
      for(const se of pr.series) for(const f of se.espanoles){
        const hecho = lhHecho(f);
        const donde = [lhRonda(se.ronda), se.serie!=null?`serie ${se.serie+1}`:'', se.calles&&f.calle!=null?`calle ${f.calle+1}`:''].filter(Boolean).join(', ');
        h += `<a class="cell" href="${ir}"><div class="main"><div class="t">${esc(lhNombre(f))}${lhClub(f,ev)?`<span class="lhclub"> · ${esc(lhClub(f,ev))}</span>`:''}</div>${f.miembros?.length?`<div class="s" style="white-space:normal">${esc(f.miembros.map(lhMayus).join(', '))}</div>`:''}<div class="s">${esc(donde)}${!hecho&&se.hora?' · '+esc(lhHora(se.hora)):''}${hecho&&se.ganador&&se.ganador.total>0&&f.puesto!==1?` · ganó ${esc(se.ganador.nombre && se.ganador.nombre!==se.ganador.equipo && !/\s-\s/.test(se.ganador.nombre) ? lhMayus(se.ganador.nombre)+(se.ganador.equipo?' ('+lhPais(se.ganador.equipo)+')':'') : lhPais((se.ganador.equipo||se.ganador.nombre||'').split(' Team ')[0]))}${lhTiempo(se.ganador.total,se.formato)?' en '+esc(lhTiempo(se.ganador.total,se.formato)):''}`:''}</div></div>
          <span class="r" style="display:flex;flex-direction:column;align-items:flex-end;gap:2px">${hecho?(lhTiempo(f.total,se.formato)?`<span class="time">${esc(lhTiempo(f.total,se.formato))}</span><span class="delta">${f.puesto!=null?f.puesto+'º de '+se.participantes:''}</span>`:`<span class="time">${f.puesto!=null?f.puesto+'º':''}</span><span class="delta">de ${se.participantes}</span>`):'<span class="delta">Por nadar</span>'}</span></a>`;
      }
      h += `</div>`;
    });
    h += `<div class="actions"><a class="chip" href="${esc(ev.url)}" target="_blank" rel="noopener">${I.ext}Ver en Liveheats</a></div>`;
  }
  return h;
}

// ---------- competición ----------
function vComp(id){
  const e = calOf(id), c = compOf(id);
  if(!e) return `<div class="empty"><b>No encuentro esta competición</b>Vuelve a la lista y elige otra.</div>`;
  let h = `<header class="chead" data-title="${esc(e.titulo)}">${e.cartel?`<div class="bgimg" style="background-image:url('${esc(e.cartel)}')"></div>`:''}
    ${poster(e,'poster')}<h1>${esc(e.titulo)}</h1>
    <p>${fecha(e,true)}${e.horario?', '+esc(e.horario):''}</p><p>${esc([e.categorias,e.lugar].filter(Boolean).join('. '))}</p>
    ${e.inscripcion && e.inscripcion >= ymd(HOY) ? `<p><b>Inscripción hasta el ${fecha({inicio:e.inscripcion,fin:e.inscripcion},true)}</b></p>` : ''}</header>`;
  h += `<div class="actions">${Object.entries(e.docs||{}).map(([k,u])=> c && DOCS[k]
      ? `<a class="chip" href="#/c/${c.id}/doc/${DOCS[k]}">${I.doc}${esc(k)}</a>`
      : `<a class="chip" href="${esc(u)}" target="_blank" rel="noopener">${I.doc}${esc(k)}</a>`).join('')}
    ${e.directo?`<a class="chip vivo" href="${esc(e.directo)}" target="_blank" rel="noopener">${I.pulse.replace('width="26" height="26"','width="16" height="16"')}${esc(e.directo_etiqueta||'Ver en directo')}</a>`:''}
    ${e.directo2?`<a class="chip vivo" href="${esc(e.directo2.url)}" target="_blank" rel="noopener">${I.pulse.replace('width="26" height="26"','width="16" height="16"')}${esc(e.directo2.etiqueta)}</a>`:''}
    ${e.resultados?`<a class="chip" href="${esc(e.resultados)}" target="_blank" rel="noopener">${I.ext}${e.resultados_vivo?'Resultados en directo':'Resultados oficiales'}</a>`:''}
    <a class="chip" href="${esc(e.url)}" target="_blank" rel="noopener">${I.ext}${e.ambito==='nacional'||e.ambito==='internacional'?'Web oficial':e.prevista?'Calendario de la federación':'Web de la federación'}</a>
    ${d8(e.fin)>=HOY?`<button class="chip" data-ics="${e.id}">${I.cal.replace('width="24" height="24"','width="16" height="16"')}Añadir al calendario</button>`:''}</div>`;
  if(c){ const L = enDirecto(c);
    if(L?.antes) h += `<div class="livebar"><div class="dot"></div><div><b>Hoy se compite aquí</b><span>${L.descanso?'Siguiente':'Primera'} prueba: ${esc(pretty(L.primera))}, hacia las ${L.primera.hora}, ${faltan(L.primera.hora)}</span></div></div>`;
    else if(L) h += `<div class="livebar"><div class="dot"></div><div><b>Ahora, aproximadamente: ${L.cur?esc(pretty(L.cur)):'calentamiento'}</b><span>${L.cur?esc(subPrueba(L.cur))+'. ':''}${L.next?`Después: ${esc(pretty(L.next))}, ${L.next.hora}`:'Última prueba de la jornada'}. ${c.pruebas.some(p=>p.horas)?'Según la previsión horaria de la organización.':c.pruebas.some(p=>p.hueco)?'Estimado con la circular y los resultados.':'Estimado con el horario de la circular.'}</span></div></div>`;
    const mias = misPruebas(c);
    if(mias.length){
      // Nadada: con resultado, o con preliminares sin pasar a la final. Las que faltan van arriba.
      const hecha = x => !!x.r || (!!x.p.preliminares && !!prelimDe(x.p, x.a.id) && !finalDe(x.p, x.a.id));
      const pend = mias.filter(x=>!hecha(x)), hechas = mias.filter(hecha), dos = S.follows.length>1;
      h += `<h2 class="sec">Tus pruebas</h2>`;
      if(pend.length) h += `<div class="group">${pend.map(x=>filaMia(c,x,dos)).join('')}</div>`;
      if(hechas.length) h += pend.length
        ? `<details class="more"><summary>Ya nadadas · ${hechas.length}</summary><div class="group">${hechas.map(x=>filaMia(c,x,dos)).join('')}</div></details>`
        : `<div class="group">${hechas.map(x=>filaMia(c,x,dos)).join('')}</div>`;
    }
  }
  if(e.records_batidos?.length){
    const rs = e.records_batidos, mio = x => CLUB_FAV && normClub(x.club)===normClub(CLUB_FAV);
    h += `<details class="more"><summary>Récords de España batidos · ${rs.length}</summary><div class="group">${rs.map(x=>`<div class="cell ${mio(x)?'club':''}"><div class="main">
      <div class="t wrap">${esc(x.prueba.replace(/ m\. /,' m ').replace(/^(.)/,m=>m.toUpperCase()).replace(/ Socorrista/,' socorrista'))}</div>
      <div class="s">${esc(cap(x.categoria).replace('Junior','Júnior'))} ${esc(x.sexo.toLowerCase())}</div>
      <div class="s">${esc(x.nombres.map(n=>person(n).full).join(', '))}</div><div class="s">${esc(x.club)}</div></div>
      <div style="text-align:right">${x.segundos?`<span class="time">${fmt(x.segundos)}</span>`:''}${x.anterior?`<div class="s">antes ${fmt(x.anterior)}</div>`:''}</div></div>`).join('')}</div>
      <p class="hint" style="margin:8px 4px 0">Tabla publicada por la organización. Se actualiza durante el campeonato.</p></details>`;
  }
  if(e.videos?.length){
    const iv = Math.min(S.vid?.[e.id] ?? 0, e.videos.length-1), v = e.videos[iv];
    h += `<h2 class="sec">Directo</h2>${e.videos.length>1?`<div class="seg vidseg" role="group" aria-label="Canal">${e.videos.map((x,i)=>`<button data-vid="${e.id}|${i}" aria-pressed="${i===iv}">${i===iv?'<span class="vdot"></span>':''}${esc(x.nombre)}</button>`).join('')}</div>`:''}
      <div class="vidhueco"><div class="vidwrap"><button class="vidx" data-vidx aria-label="Cerrar el vídeo">✕</button><iframe src="${v.video ? `https://www.youtube-nocookie.com/embed/${esc(v.video)}?hl=es&rel=0` : `https://www.youtube.com/embed/live_stream?channel=${esc(v.canal)}&hl=es`}" title="Directo de ${esc(v.nombre)}" allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowfullscreen loading="lazy" referrerpolicy="strict-origin-when-cross-origin"></iframe></div></div>
      <p class="hint">Sale la emisión que esté en marcha. Si no hay ninguna, mira los horarios de emisión más abajo.</p>`;
  }
  if(e.lh) h += lhBloque(e.lh, e.id);

  if(/liveheats\.com/.test(e.resultados||'') && e.resultados_vivo) h += `<h2 class="sec">Resultados completos</h2><p class="hint">La página oficial de Liveheats dentro de la app, con todas las pruebas y países. Se actualiza sola.</p>
    <iframe class="lhframe" src="${esc(e.resultados.replace('://www.','://'))}" title="Resultados en Liveheats" loading="lazy" referrerpolicy="no-referrer"></iframe>`;
  if(e.horarios?.length) h += `<h2 class="gtitle">Horarios de emisión (hora de España)</h2><div class="group">${e.horarios.map(t=>`<div class="cell"><div class="main"><div class="t" style="font-weight:500;white-space:normal;overflow:visible">${esc(t)}</div></div></div>`).join('')}</div><p class="hint">Los horarios los publica la organización y pueden cambiar.</p>`;
  if(!c && e.ambito && e.ambito!=='autonomico') return h + `<div class="empty"><b>${e.tipo==='tecnificacion'?'Evento de tecnificación':e.ambito==='nacional'?'Campeonato de España':'Competición internacional'}</b>Lo organiza ${e.organiza?'la '+esc(e.organiza):'otra federación'}, no la FSSCV. Aparece aquí porque está en el calendario de la temporada de la federación valenciana.${e.directo&&e.resultados?' Usa los botones de arriba para seguirla en directo o ver sus resultados.':e.directo?' Usa el botón de arriba para seguirla en directo.':e.resultados?' Usa el botón de arriba para ver sus resultados.':''}</div>${e.nota?`<p class="hint" style="margin-top:12px">${esc(e.nota)}</p>`:''}`;
  if(e.prevista) return h + `<div class="empty"><b>Prevista en el calendario de la temporada</b>La federación aún no ha abierto su página. Cuando publique el cartel y la circular, aparecerán aquí solos.</div>`;
  if(!c) return h + `<div class="empty"><b>Sin resultados en la app todavía</b>Los documentos oficiales están en los botones de arriba.</div>`;
  h += `<div class="seg" role="group"><button data-seg="programa" aria-pressed="${S.seg==='programa'}">Programa</button><button data-seg="clubes" aria-pressed="${S.seg==='clubes'}">Clubes</button></div>`;
  if(S.seg==='programa'){
    h += catChips(c);
    h += `<div class="group">` + filt(c).map(p=>`<button class="cell" style="width:100%;border:0;background:none;text-align:left" data-prueba="${c.id}|${p.num}">
      <span class="hora">${horaTxt(p)}</span><div class="main"><div class="t wrap">${esc(pretty(p))}</div><div class="s">${esc(subPrueba(p))}</div>${clubLinea(p)}</div>
      ${p.resultados.length?`<span class="s okline">Finalizada</span>`:p.preliminares?`<span class="s okline">Preliminares</span>`:`<span class="s" style="color:var(--label2)">${p.series.length}</span>`}${I.chev}</button>`).join('') + `</div>
      <p class="hint" style="margin-top:10px">Horas estimadas según la circular de la federación.</p>`;
  } else {
    const pts = {}, n = {};
    c.pruebas.forEach(p=>p.resultados.forEach(r=>{ pts[r.club]=(pts[r.club]||0)+(r.puntos||0); }));
    c.dorsales.forEach(d=>{ n[d.club]=(n[d.club]||0)+1; });
    const hayPts = Object.values(pts).some(v=>v>0);
    if(!c.dorsales.length){ const vistos={}; c.pruebas.forEach(p=>p.series.forEach(r=>{ if(r.id && !vistos[r.id]){ vistos[r.id]=1; n[r.club]=(n[r.club]||0)+1; } })); }
    const rank = Object.keys({...pts,...n}).sort((a,b)=> hayPts ? (pts[b]||0)-(pts[a]||0) : (n[b]||0)-(n[a]||0) || a.localeCompare(b));
    h += `<div class="group">` + rank.map((k,i)=>`<a class="cell" href="#/c/${c.id}/club/${encodeURIComponent(k)}">${hayPts?posCell({estado:'OK',puesto:i+1}):''}
      <div class="main"><div class="t">${esc(k)}</div><div class="s">${n[k]||0} deportistas</div></div>${hayPts?`<span class="time" style="font-size:17px">${pts[k]||0}</span><span class="s">pts</span>`:''}${I.chev}</a>`).join('') + `</div>
      <p class="hint" style="margin-top:10px">${hayPts?'Puntos sumados a partir de los resultados oficiales.':'Clubes inscritos, de más a menos deportistas. Los puntos aparecerán con los resultados.'}</p>`;
  }
  return h;
}

// ---------- filtros por categoría ----------
const CATORD = ['benjamín','alevín','infantil','cadete','juvenil','junior','absoluto','máster'];
const catsOf = c => [...new Set(c.pruebas.map(p=>p.categoria).filter(Boolean))].sort((a,b)=>CATORD.indexOf(a)-CATORD.indexOf(b));
function catOf(c){
  if(S.cat[c.id]) return S.cat[c.id];
  const mine = new Set(S.follows.map(id=>A.get(id)).filter(Boolean).flatMap(a=>a.entradas.filter(e=>e.c===c).map(e=>e.p.categoria)));
  return mine.size===1 ? [...mine][0] : 'todas';
}
const filt = c => { const k = catOf(c); return k==='todas' ? c.pruebas : c.pruebas.filter(p=>p.categoria===k); };
const catChips = c => { const cs = catsOf(c); if(cs.length<2) return ''; const k = catOf(c);
  return `<div class="fchips" role="group" aria-label="Categoría">${['todas',...cs].map(x=>`<button data-cat="${c.id}|${x}" aria-pressed="${k===x}">${x==='todas'?'Todas':cap(x)}</button>`).join('')}</div>`; };

// ---------- páginas de los documentos ----------
const DOCS = {Circular:'circular', Dorsales:'dorsales', Series:'series', Resultados:'resultados'};
const DOCNAME = {circular:'Circular', dorsales:'Dorsales', series:'Series', resultados:'Resultados'};
function vDoc(cid, kind){
  const c = compOf(cid), e = calOf(cid);
  if(!c || !DOCNAME[kind]) return `<div class="empty"><b>Documento no disponible</b></div>`;
  const pdf = e.docs?.[DOCNAME[kind]];
  let h = `<h1 class="lt" data-title="${DOCNAME[kind]}">${DOCNAME[kind]}<small>${esc(e.titulo)}, ${fecha(e)}</small></h1>`;
  if(kind==='circular'){
    h += `<div class="group">
      <div class="cell"><div class="main"><div class="s">Fecha y horario</div><div class="t wrap">${fecha(e,true)}${e.horario?', '+esc(e.horario):''}</div></div></div>
      <div class="cell"><div class="main"><div class="s">Sede</div><div class="t wrap">${esc(c.lugar ? `${e.lugar||''}${e.lugar&&c.lugar&&!e.lugar.includes(c.lugar)?' ('+c.lugar+')':''}` : e.lugar)}</div></div></div>
      <div class="cell"><div class="main"><div class="s">Piscina</div><div class="t">${c.piscina} m</div></div></div>
      <div class="cell"><div class="main"><div class="s">Categorías</div><div class="t wrap">${esc(e.categorias||catsOf(c).map(cap).join(', '))}</div></div></div>
      <div class="cell"><div class="main"><div class="s">Inscritos</div><div class="t">${c.dorsales.length} deportistas de ${new Set(c.dorsales.map(d=>d.club)).size} clubes</div></div></div>
    </div><h2 class="sec">Horario de pruebas</h2><p class="hint">Hora estimada de cada prueba según la circular.</p>${catChips(c)}
    <div class="group">` + filt(c).map(p=>`<button class="cell" style="width:100%;border:0;background:none;text-align:left" data-prueba="${c.id}|${p.num}"><span class="hora">${horaTxt(p)}</span><div class="main"><div class="t wrap">${esc(pretty(p))}</div><div class="s">${esc(subPrueba(p))}</div></div>${I.chev}</button>`).join('') + `</div>`;
  }
  if(kind==='dorsales'){
    h += `<div class="search">${I.search}<input id="dq" type="search" placeholder="Nombre, dorsal o club" value="${esc(S.dq)}" autocomplete="off" aria-label="Buscar en los dorsales"></div><div id="dres">${dorsalList(c, S.dq)}</div>`;
  }
  if(kind==='series'){
    h += `<p class="hint">Serie y calle de cada deportista. Marca de inscripción a la derecha.</p>${catChips(c)}`;
    filt(c).forEach(p => {
      const series = [...new Set(p.series.map(s=>s.serie))];
      h += `<h2 class="sec" style="font-size:17px;margin-top:24px"><span class="hora" style="width:auto;margin-right:6px">${p.hora||''}</span>${esc(pretty(p))}<span style="display:block;font:400 14px var(--font);color:var(--label2);margin-top:2px">${esc(subPrueba(p))}</span></h2>`;
      series.forEach(n => {
        h += `<div class="subsec">Serie ${n}</div><div class="group">` + p.series.filter(s=>s.serie===n).sort((a,b)=>a.calle-b.calle).map(s=>{
          const inner = `<span class="calle">${s.calle}</span><div class="main"><div class="t">${esc(s.nombre?person(s.nombre).full:s.club)}</div><div class="s">${esc(s.nombre?clubAnio(s):'Equipo '+(s.equipo||''))}</div></div>${s.marca?`<span class="time" style="font-size:16px;color:var(--label2)">${tH(s.marca_seg)}</span>`:''}`;
          return s.id ? `<a class="cell ${isFollow(s.id)?'hl':''}" href="#/d/${encodeURIComponent(s.id)}">${inner}</a>` : `<div class="cell">${inner}</div>`;
        }).join('') + `</div>`;
      });
    });
  }
  if(kind==='resultados'){
    h += `<p class="hint">Clasificación completa de cada prueba, con los puntos para la liga de clubes.</p>${catChips(c)}`;
    filt(c).forEach(p => {
      if(!p.resultados.length) return;
      h += `<h2 class="sec" style="font-size:17px;margin-top:24px">${esc(pretty(p))}<span style="display:block;font:400 14px var(--font);color:var(--label2);margin-top:2px">${esc(subPrueba(p))}</span></h2><div class="group">` + p.resultados.map(r=>{
        const name = r.nombre ? person(r.nombre).full : r.club, sub = r.nombre ? clubAnio(r) : (r.integrantes||[]).map(x=>person(x).nombre).join(', ');
        const inner = `${posCell(r)}<div class="main"><div class="t">${esc(name)}</div><div class="s">${esc(sub)}${r.id?deltaTag(deltaOf(c,p,r)):''}</div>${recTag(c,p,r)}</div>${timeCell(r)}`;
        return r.id ? `<button class="cell bt ${isFollow(r.id)?'hl':''}" data-res="${c.id}|${p.num}|${esc(r.id)}">${inner}</button>` : `<div class="cell">${inner}</div>`;
      }).join('') + `</div>`;
    });
  }
  if(pdf) h += `<a class="chip official" href="${esc(pdf)}" target="_blank" rel="noopener">${I.doc}Ver documento oficial</a>`;
  return h;
}
function dorsalList(c, q){
  const w = norm(q||'').split(' ').filter(Boolean);
  const ds = c.dorsales.filter(d => !w.length || w.every(x => norm(`${d.nombre} ${d.club} ${d.dorsal}`).includes(x)));
  if(!ds.length) return `<div class="empty"><b>Sin coincidencias</b>Prueba con el apellido o el número de dorsal.</div>`;
  const clubs = [...new Set(ds.map(d=>d.club))].sort((a,b)=>a.localeCompare(b,'es'));
  return clubs.map(cl => { const xs = ds.filter(d=>d.club===cl).sort((a,b)=>a.dorsal-b.dorsal);
    return `<div class="subsec">${esc(cl)}, ${xs.length}</div><div class="group">` + xs.map(d=>`<a class="cell ${isFollow(d.id)?'hl':''}" href="#/d/${encodeURIComponent(d.id)}"><span class="dorsal">${d.dorsal}</span><div class="main"><div class="t">${esc(person(d.nombre).full)}</div><div class="s">${d.anio}</div></div>${I.chev}</a>`).join('') + `</div>`; }).join('');
}

function vClub(cid, club){
  const c = compOf(cid), e = calOf(cid);
  if(!c) return `<div class="empty"><b>Sin datos</b></div>`;
  let h = `<h1 class="lt" data-title="${esc(club)}">${esc(club)}<small>${esc(e.titulo)}, ${fecha(e)}</small></h1><a class="chip" href="#/club/${encodeURIComponent(club)}" style="margin:-4px 0 6px">Mejores marcas del club</a>`;
  let n = 0;
  c.pruebas.forEach(p => {
    let rows = [];
    if(p.relevo || [...p.series,...p.resultados].some(r=>r.club===club && !r.nombre)){
      const eq = p.resultados.filter(r=>r.club===club);
      rows = eq.map(r=>`<button class="cell bt" data-prueba="${c.id}|${p.num}|${esc(club)}">${posCell(r)}<div class="main"><div class="t wrap">${esc((r.integrantes||[]).map(x=>person(x).nombre).join(', ')||'Equipo del club')}</div><div class="s">Equipo ${esc(r.equipo||'')}</div></div>${timeCell(r)}</button>`);
      if(!eq.length) rows = p.series.filter(s=>s.club===club).map(s=>`<button class="cell bt" data-prueba="${c.id}|${p.num}|${esc(club)}"><div class="main"><div class="t">Equipo inscrito</div></div><span class="s">Serie ${s.serie}, calle ${s.calle}</span></button>`);
    } else {
      const ids = [...new Set([...p.series.filter(s=>s.club===club).map(s=>s.id), ...p.resultados.filter(r=>r.club===club).map(r=>r.id)])];
      const ord = id => { const r=p.resultados.find(x=>x.id===id); return r?.estado==='OK'?r.puesto:999; };
      rows = ids.sort((a,b)=>ord(a)-ord(b)).map(id=>{ const r=p.resultados.find(x=>x.id===id), s=p.series.find(x=>x.id===id), a=A.get(id);
        return `<button class="cell bt ${isFollow(id)?'hl':''}" data-prueba="${c.id}|${p.num}|${esc(club)}">${posCell(r)}<div class="main"><div class="t">${esc(person(a.nombre).full)}</div><div class="s">${s?`Serie ${s.serie}, calle ${s.calle}`:''}</div></div>${timeCell(r)}</button>`; });
    }
    if(!rows.length) return; n++;
    h += `<h2 class="sec bt" style="font-size:17px;margin-top:22px;cursor:pointer" data-prueba="${c.id}|${p.num}|${esc(club)}"><span class="hora" style="width:auto;margin-right:6px">${p.hora||''}</span>${esc(pretty(p))}<span style="display:block;font:400 14px var(--font);color:var(--label2);margin-top:2px">${esc(subPrueba(p))}</span></h2><div class="group">${rows.join('')}</div>`;
  });
  if(!n) h += `<div class="empty"><b>Nadie de este club en esta competición</b></div>`;
  return h;
}

// ---------- ficha ----------
// ---------- ficha del deportista ----------
// Cuatro pestañas: Mejores marcas (pantalla principal), Evolución (gráfica de su tiempo por prueba),
// Competiciones (cada jornada, con las mejores marcas marcadas) y España (ranking de la RFESS).
const tempTxt = t => t ? t.replace(/^(\d{4})\/(\d{2})$/, (m,a,b)=>`${a}/${a.slice(0,2)}${b}`) : '';   // 2026/27 -> 2026/2027
const nk = s => norm(s).replace(/[^A-Z0-9 ]/g,' ').replace(/\s+/g,' ').trim();
// ---------- objetivos: mínimas del Campeonato de España y récords de España (RFESS) ----------
const MIN = window.MINIMAS || null, REC = window.RECORDS || null;
const canon = n => nk(n).replace(/\b(DE GOMA|PEQUENO|CATEGORIA)\b/g,' ').replace(/COMBINADA DE SALVAMENTO/,'COMBINADA').replace(/\s+/g,' ').trim();
function catRFESS(anio){   // categoría y año (1 o 2) de la temporada de las mínimas, por año de nacimiento
  if(!MIN?.anios || !anio) return null;
  for(const c of ['infantil','cadete','juvenil','junior']){ const ys = MIN.anios[c]; const i = ys.indexOf(anio); if(i>=0) return {cat:c, n:i+1}; }
  return anio <= MIN.anios.absoluto_hasta ? {cat:'absoluto', n:0} : null;
}
const sexoDe = a => { const c = {femenina:0, masculina:0}; a.entradas.forEach(e=>{ const x = sexo(e.p.nombre); if(x in c) c[x]++; }); return c.femenina===c.masculina ? null : c.femenina>c.masculina ? 'femenina' : 'masculina'; };
function objetivos(a, g){
  const cr = catRFESS(a.anio), sx = sexoDe(a), cg = canon(g.nombre), out = {};
  if(MIN && cr && sx && g.piscina==25){
    const m = MIN.minimas.find(x => x.cat===cr.cat && x.anio===cr.n && x.sexo===sx && canon(x.prueba)===cg);
    if(m){
      const conv = m.piscina===50 ? (Object.entries(MIN.conversion_25_a_50).find(([k])=>canon(k)===cg)?.[1] ?? 0) : 0;
      const val = g.pts.filter(x => (x.cal?.inicio||'') >= MIN.valida_desde);
      const b = val.reduce((r,x)=>!r||x.secs<r.secs?x:r, null);
      out.min = {t:m.t, conv, piscina:m.piscina, cat:cr.cat, n:cr.n, mejor:b, eq: b ? b.secs+conv : null, ok: b ? b.secs+conv <= m.t : false,
        lim25: m.t - conv};   // tiempo en piscina de 25 m que equivale a la mínima
    }
  }
  if(REC && cr && sx && g.piscina==25){
    const k = Object.keys(REC.records).find(k => { const [pr,c,s2] = k.split('|'); return c===cr.cat && s2===sx && canon(pr)===cg; });
    if(k) out.rec = {t:REC.records[k], cat:cr.cat};
  }
  return out;
}
const catNom = (c,n) => `${catTxt(c).replace('Junior','Júnior')}${n?` de ${n===1?'primer':'segundo'} año`:''}`;
function fichaDatos(a){
  const GE = gruposEvo(a);
  // mejor marca personal en cada momento: marca MMP en cada competición donde la bajó
  GE.forEach(g => { let m = Infinity; g.pts.forEach((pt,i) => { pt.mmp = i>0 && pt.secs < m; pt.prev = m===Infinity?null:m; m = Math.min(m, pt.secs); });
    const tl = g.pts.at(-1).temp; g.tUlt = tl;
    g.bestT = g.pts.filter(x=>x.temp===tl).reduce((b,x)=>!b||x.secs<b.secs?x:b, null); });
  const ES = rkDe(a), esDe = g => ES.find(x => { const [n,,,pl] = x.k.split('|'); return nk(n)===nk(g.nombre) && String(pl)===String(g.piscina); });
  return {GE, ES, esDe};
}
function vFicha(id){
  const a = A.get(id);
  if(!a) return `<div class="empty"><b>No encuentro a esta persona</b>Búscala por nombre en la pestaña Buscar.</div>`;
  const p = person(a.nombre), ok = a.entradas.filter(e=>e.r?.estado==='OK');
  const {GE, ES, esDe} = fichaDatos(a);
  const F = S.fic && S.fic.id===id ? S.fic : (S.fic = {id, tab:'marcas', sel:null, rg:null, v:'g', pt:null});
  const tAct = GE.map(g=>g.tUlt).sort().at(-1) || '';
  const mmpT = GE.reduce((n,g)=>n+g.pts.filter(x=>x.mmp && x.temp===tAct).length, 0);
  let h = `<div class="phead" data-title="${esc(p.full)}"><div class="avatar" style="${avatarStyle(a.nombre)}">${esc(initials(a.nombre))}</div>
    <h1>${esc(p.full)}</h1><p>${esc(a.club)}, ${a.anio}</p>
    <button class="follow" data-follow="${esc(id)}" aria-pressed="${isFollow(id)}">${isFollow(id)?'Siguiendo':'Seguir'}</button>
    <div class="btnrow"><a class="chip" href="#/cmp/${encodeURIComponent(id)}">Comparar</a><button class="chip" data-season="${esc(id)}">Compartir temporada</button><a class="chip" href="#/club/${encodeURIComponent(a.club)}">Su club</a></div></div>
    <div class="stats"><div class="stat"><b>${ok.length}</b><span>pruebas nadadas</span></div>
    <div class="stat"><b>${ok.reduce((t,e)=>t+(e.r.puntos||0),0)}</b><span>puntos</span></div>
    <div class="stat"><b style="color:var(--good)">${mmpT}</b><span>mejores marcas en ${esc(tAct||'la temporada')}</span></div></div>`;
  const tabs = [['marcas','Marcas'],['evo','Evolución'],['comps','Competiciones'],...(ES.length?[['espana','España']]:[])];
  if(!tabs.some(t=>t[0]===F.tab)) F.tab = 'marcas';
  h += `<div class="seg ${tabs.length>3?'seg4':''} ftabs" role="tablist">${tabs.map(([k,l])=>`<button data-ft="${k}" aria-pressed="${F.tab===k}">${l}</button>`).join('')}</div>`;
  if(F.tab==='marcas') h += fichaMarcas(a, GE, esDe, tAct);
  else if(F.tab==='evo') h += fichaEvo(a, GE, F);
  else if(F.tab==='comps') h += fichaComps(a, GE);
  else h += fichaEspana(ES);
  return h;
}
function fichaMarcas(a, GE, esDe, tAct){
  if(!GE.length) return `<div class="empty"><b>Aún sin tiempos</b>Aparecerán cuando se publiquen sus resultados.</div>`;
  const orden = GE.slice().sort((x,y)=>(y.tUlt||'').localeCompare(x.tUlt||'') || y.pts.length-x.pts.length || x.nombre.localeCompare(y.nombre,'es'));
  return `<p class="hint">Su mejor tiempo en cada prueba. Toca una para ver cómo ha evolucionado.</p><div class="group">` + orden.map(g => {
    const b = g.best, e = b.cal||{}, es = esDe(g), deEsta = b.temp===tAct;
    const tb = g.bestT && g.bestT!==b && g.tUlt===tAct ? `<div class="s">Mejor en ${esc(tAct)}: ${fmt(g.bestT.secs)} (${dif(g.bestT.secs-b.secs)} s)</div>` : '';
    return `<button class="cell bt" data-fsel="${esc(g.k)}"><div class="main"><div class="t wrap">${esc(g.nombre)}${g.piscina!=25?` <span class="s">(${g.piscina} m)</span>`:''}</div>
      <div class="s">${esc(fecha(e,true))}. ${esc(e.lugar||e.titulo||'')}</div>${tb}
      <div class="mtags">${(o=>o.min?(o.min.ok?`<span class="mtag new">Mínima Cto. España ✓</span>`:o.min.mejor?`<span class="mtag warn">Mínima: le faltan ${(o.min.eq-o.min.t).toFixed(2).replace('.',',')} s</span>`:''):'')(objetivos(a,g))}${deEsta?`<span class="mtag new">MMP ${esc(tAct)}</span>`:''}${b.puesto<=3?`<span class="medal m${b.puesto}">${b.puesto}º</span>`:''}${es?`<span class="mtag">${es.puesto}.º de España</span>`:''}</div></div>
      <span class="time">${tH(b.secs)}</span>${I.chev}</button>`; }).join('') + `</div>
    <p class="hint">MMP: mejor marca personal, conseguida en esa temporada. Solo cuentan tiempos oficiales de los resultados de la FSSCV.${MIN?` Mínimas de los Campeonatos de España ${esc(tempTxt(MIN.temporada))} de la RFESS, según su categoría y año de nacimiento.`:''}</p>`;
}
function fichaEvo(a, GE, F){
  if(!GE.length) return `<div class="empty"><b>Aún sin tiempos</b>Aparecerán cuando se publiquen sus resultados.</div>`;
  const lista = GE.map(g=>g.k);
  if(!lista.includes(F.sel)) F.sel = lista[0];
  const g = GE.find(x=>x.k===F.sel), i = lista.indexOf(F.sel), n = lista.length;
  const temps = [...new Set(g.pts.map(x=>x.temp))].filter(Boolean).sort().reverse();
  if(temps.length<2) F.rg = temps[0] || 'todo'; else if(F.rg!=='todo' && !temps.includes(F.rg)) F.rg = temps[0];
  const P = F.rg==='todo' ? g.pts : g.pts.filter(x=>x.temp===F.rg);
  const best = g.best, bestR = P.reduce((b,x)=>!b||x.secs<b.secs?x:b, null);
  if(F.pt==null || !P[F.pt]) F.pt = P.indexOf(bestR);
  let h = `<div class="rknav noswipe"><button class="rkarr" data-fsel="${esc(lista[(i-1+n)%n])}" data-dir="-1" aria-label="Prueba anterior" ${n<2?'disabled':''}>‹</button>
    <div class="rkname"><b>${esc(g.nombre)}${g.piscina!=25?` (${g.piscina} m)`:''}</b><small>Prueba ${i+1} de ${n}${n>1?'. Usa las flechas para cambiar':''}</small><span class="rkdots">${lista.map((_,j)=>`<i class="${j===i?'on':''}"></i>`).join('')}</span></div>
    <button class="rkarr" data-fsel="${esc(lista[(i+1)%n])}" data-dir="1" aria-label="Prueba siguiente" ${n<2?'disabled':''}>›</button></div>`;
  h += swipeIn().replace('rkswipe','rkswipe noswipe');
  h += `<div class="pbbox"><div><span>Mejor marca</span><b>${tH(best.secs)}</b><small>${esc(fecha(best.cal||{},true))}</small></div>
    ${g.bestT && g.bestT!==best ? `<div><span>Mejor en ${esc(g.tUlt)}</span><b>${tH(g.bestT.secs)}</b><small>${dif(g.bestT.secs-best.secs)} s de su mejor marca</small></div>` : ''}
    <div><span>Última</span><b>${tH(g.pts.at(-1).secs)}</b><small>${g.pts.at(-1)===best?'Su mejor marca':`${dif(g.pts.at(-1).secs-best.secs)} s de su mejor marca`}</small></div></div>`;
  const ob = objetivos(a, g);
  if(ob.min || ob.rec){
    h += `<div class="objs">`;
    if(ob.min){ const m = ob.min, d = m.mejor ? m.eq - m.t : null;
      h += `<div class="obj ${m.ok?'ok':''}"><span>Mínima Cto. de España ${esc(tempTxt(MIN.temporada))}</span><b>${tH(m.t)}${m.piscina===50?' <small class="pis">piscina 50 m</small>':''}</b>
        <small>${catNom(m.cat,m.n)}. ${m.ok?'¡Conseguida!':d!=null?`Le faltan ${d.toFixed(2).replace('.',',')} s`:'Sin marca válida desde octubre de 2025'}${m.conv?`. En piscina de 25 m equivale a ${fmt(m.lim25)} (se suman ${String(m.conv).replace('.',',')} s)`:''}</small></div>`; }
    if(ob.rec){ const d = best.secs - ob.rec.t;
      h += `<div class="obj"><span>Récord de España ${esc(catTxt(ob.rec.cat).replace('Junior','Júnior').toLowerCase())}</span><b>${tH(ob.rec.t)}</b><small>Piscina de 25 m. Su mejor marca está a ${d.toFixed(2).replace('.',',')} s</small></div>`; }
    h += `</div>`;
  }
  h += `<div class="fbar"><div class="fchips">${temps.length>1?`<button data-frg="todo" aria-pressed="${F.rg==='todo'}">Historial completo</button>`:''}${temps.map(t=>`<button data-frg="${t}" aria-pressed="${F.rg===t}">${tempTxt(t)}</button>`).join('')}</div>
    <div class="vsw" role="group" aria-label="Vista"><button data-fv="g" aria-pressed="${F.v!=='l'}" aria-label="Gráfica"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 17l6-6 4 4 8-8"/></svg></button><button data-fv="l" aria-pressed="${F.v==='l'}" aria-label="Lista">☰</button></div></div>`;
  if(F.v==='l'){
    h += `<div class="group">` + P.slice().reverse().map(pt => `<button class="cell bt" data-res="${pt.c.id}|${pt.p.num}|${esc(a.id)}"><div class="main"><div class="t wrap">${esc(pt.cal?.lugar||pt.cal?.titulo||'')}</div>
      <div class="s">${esc(fecha(pt.cal||{},true))}. ${esc(catTxt(pt.cat))}, ${pt.puesto}º de ${pt.tot}</div>${pt.mmp||pt===g.pts[0]?`<div class="mtags"><span class="mtag new">${pt===g.pts[0]?'Primera vez':'MMP'}</span></div>`:''}</div>
      <span class="r" style="display:flex;flex-direction:column;align-items:flex-end;gap:2px"><span class="time">${tH(pt.secs)}</span>${pt.prev!=null?`<span class="delta ${pt.secs>pt.prev?'bad':''}">${dif(pt.secs-pt.prev)}</span>`:''}</span></button>`).join('') + `</div>
      <p class="hint">La diferencia es respecto a su mejor marca hasta ese día.</p>`;
  } else {
    h += chartTiempo(g, P, F.pt, ob.min ? ob.min.lim25 : null);
    const pt = P[F.pt];
    if(pt){
      const dPod = pt.secs - pt.podio;
      h += `<button class="fdet" data-res="${pt.c.id}|${pt.p.num}|${esc(a.id)}"><div class="fdt">${pt===best?'<span class="mtag new">Mejor marca</span>':pt.mmp?'<span class="mtag new">MMP</span>':''}<b>${tH(pt.secs)}</b></div>
        <div class="fdm"><div class="t">${esc(pt.cal?.lugar||pt.cal?.titulo||'')}</div><div class="s">${esc(fecha(pt.cal||{},true))}. ${esc(catTxt(pt.cat))}. ${pt.puesto}º de ${pt.tot}</div>
        <div class="s">${pt===best?'Es su mejor marca':`${dif(pt.secs-best.secs)} s de su mejor marca`}. ${dPod<=0?'Podio':`${dif(dPod)} s del podio`}</div></div>${I.chev}</button>`;
    }
    h += `<p class="hint">Más arriba es más rápido. Toca un punto para ver sus datos.${P.length>1?' La línea discontinua es el tiempo del 3.º de cada competición (si queda dentro de la gráfica).':''}</p>`;
  }
  // "Ver más análisis": carriles y puesto, con su animación
  h += `<details class="more" ${F.more?'open':''}><summary>Ver más análisis</summary>${cardEvo(g, true).replace(/^<details[^>]*>[\s\S]*?<\/summary>/,'').replace(/<\/details>\s*$/,'').replace(/<p class="minihead">De una competición a la siguiente<\/p>[\s\S]*$/,'')}</details>`;
  return h + `</div>`;
}
// Gráfica de su tiempo: más rápido arriba, eje en segundos reales, separación por temporadas
function chartTiempo(g, P, sel, minima){
  const n = P.length, W=340, H=220, L=48, R=12, T=16, B=30;
  if(!n) return '';
  const vs0 = P.map(x=>x.secs), cerca = minima!=null && minima >= Math.min(...vs0)*0.9;
  const vs = cerca ? vs0.concat(minima) : vs0, mn = Math.min(...vs), mx = Math.max(...vs);
  const span = Math.max(mx-mn, mn*0.02, 0.4);
  const pasos = [0.1,0.2,0.25,0.5,1,2,5,10,15,20,30,60], paso = pasos.find(s=>span/s<=4.5) || 60;
  let lo = Math.floor((mn-span*0.15)/paso)*paso, hi = Math.ceil((mx+span*0.15)/paso)*paso;
  if(hi-lo < paso*2) hi = lo + paso*2;
  const y = v => T + (v-lo)/(hi-lo)*(H-T-B);
  const xs = P.map((_,i)=> n===1 ? (L+W-R)/2 : L+16+i*(W-R-L-32)/(n-1));
  const tk = v => v>=60 ? `${Math.floor(v/60)}:${String(Math.round((v%60)*100)/100).replace('.',',').padStart(2,'0')}` : String(Math.round(v*100)/100).replace('.',',');
  let svg = `<defs><clipPath id="fclip"><rect x="${L}" y="${T-6}" width="${W-L}" height="${H-T-B+12}"/></clipPath></defs>`;
  for(let v=lo; v<=hi+1e-9; v+=paso) svg += `<line x1="${L}" x2="${W-R}" y1="${y(v)}" y2="${y(v)}" class="grid"/><text x="${L-6}" y="${y(v)+4}" text-anchor="end" class="ax">${tk(v)}</text>`;
  P.forEach((pt,i)=>{ if(i>0 && pt.temp!==P[i-1].temp){ const x=(xs[i]+xs[i-1])/2; svg += `<line x1="${x}" x2="${x}" y1="${T-6}" y2="${H-B}" class="sep"/><text x="${x+4}" y="${T+4}" class="tag">${esc(pt.temp)}</text>`; } });
  if(n>1) svg += `<g clip-path="url(#fclip)"><polyline points="${P.map((pt,i)=>`${xs[i]},${y(pt.podio)}`).join(' ')}" class="ref podio"/></g>`;
  else svg += `<g clip-path="url(#fclip)"><line x1="${L}" x2="${W-R}" y1="${y(P[0].podio)}" y2="${y(P[0].podio)}" class="ref podio"/></g>`;
  const verMin = minima!=null && minima>=lo && minima<=hi;
  if(verMin) svg += `<line x1="${L}" x2="${W-R}" y1="${y(minima)}" y2="${y(minima)}" class="minln"/><text x="${W-R}" y="${y(minima)-5}" text-anchor="end" class="tag minlbl">Mínima</text>`;
  if(n>1) svg += `<polyline points="${P.map((pt,i)=>`${xs[i]},${y(pt.secs)}`).join(' ')}" class="ln line"/>`;
  const varias = new Set(P.map(x=>x.temp)).size>1, hueco = n>1 ? (W-R-L-32)/(n-1) : 999, cabe = hueco >= (varias ? 74 : 46);
  P.forEach((pt,i)=>{ const best = pt===g.best, on = i===sel;
    svg += `<circle cx="${xs[i]}" cy="${y(pt.secs)}" r="${on?7:best?6:4.5}" class="pt ${best?'gold':''} ${pt.mmp&&!best?'mmp':''} ${on?'on':''}"/>
      <circle cx="${xs[i]}" cy="${y(pt.secs)}" r="16" class="hit" data-fpt="${i}"><title>${esc(fecha(pt.cal||{},true))}: ${fmt(pt.secs)}</title></circle>`;
    if(on || best) svg += `<text x="${Math.min(Math.max(xs[i],L+18),W-R-18)}" y="${y(pt.secs)-12}" text-anchor="middle" class="val">${fmt(pt.secs)}</text>`;
    if(cabe || i===0 || i===n-1 || (on && Math.min(xs[i]-xs[0], xs[n-1]-xs[i]) > (varias?78:50))) svg += `<text x="${n>1&&i===0?xs[i]-8:n>1&&i===n-1?xs[i]+8:xs[i]}" y="${H-10}" text-anchor="${n>1&&i===0?'start':n>1&&i===n-1?'end':'middle'}" class="ax">${esc(fecha(pt.cal||{inicio:'2000-01-01',fin:'2000-01-01'}))}${varias&&pt.cal?' '+pt.cal.fin.slice(0,4):''}</text>`; });
  return `<svg class="chart evo-svg ftime" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(P.map(pt=>`${fecha(pt.cal||{},true)}: ${fmt(pt.secs)}`).join('; '))}">${svg}</svg>
    <div class="legend"><span><i class="k ln"></i>Su tiempo</span><span><i class="k gold"></i>Mejor marca</span>${P.some(x=>x.podio>=lo&&x.podio<=hi)?'<span><i class="k podio"></i>Podio de cada día</span>':''}${verMin?'<span><i class="k minl"></i>Mínima Cto. España</span>':''}</div>`;
}
function fichaComps(a, GE){
  const id = a.id, comps = [...new Set(a.entradas.map(e=>e.c).concat(a.relevos.map(x=>x.c)))].sort((x,y)=>calOf(y.id).inicio.localeCompare(calOf(x.id).inicio));
  const ptDe = (c,p) => { for(const g of GE){ const pt = g.pts.find(x=>x.c===c && x.p===p); if(pt) return {g,pt}; } return null; };
  let h = '';
  comps.forEach(c => {
    const e = calOf(c.id), es = a.entradas.filter(x=>x.c===c), rs = a.relevos.filter(x=>x.c===c);
    const nm = es.filter(x=>ptDe(c,x.p)?.pt.mmp).length;
    h += `<h2 class="sec" style="font-size:19px">${esc(e.lugar||e.titulo)}<span style="display:block;font:400 14px var(--font);color:var(--label2);margin-top:2px">${fecha(e,true)}${a.dorsales[c.id]?`. Dorsal ${a.dorsales[c.id]}`:''}${nm?`. ${nm} ${nm===1?'mejor marca':'mejores marcas'}`:''}</span></h2><div class="group">`;
    es.forEach(({p,r,s}) => {
      const tot = p.resultados.filter(x=>x.estado==='OK').length, q = ptDe(c,p);
      const d = q && q.pt.prev!=null ? q.pt.secs - q.pt.prev : null;
      h += `<button class="cell bt" ${r?`data-res="${c.id}|${p.num}|${esc(id)}"`:`data-prueba="${c.id}|${p.num}"`}>${posCell(r)}
        <div class="main"><div class="t wrap">${esc(pretty(p))}</div><div class="s">${r?.estado==='OK'?`${r.puesto}º de ${tot}`:s?`${p.hora?p.hora+', ':''}serie ${s.serie}, calle ${s.calle}`:''}</div>
        ${q?.pt.mmp?'<div class="mtags"><span class="mtag new">MMP</span></div>':''}</div>
        <div class="r">${timeCell(r)}${d!=null?`<div class="delta ${d>0?'bad':''}">${dif(d)}</div>`:''}</div></button>`;
    });
    rs.forEach(({p,r}) => h += `<button class="cell bt" data-prueba="${c.id}|${p.num}">${posCell(r)}<div class="main"><div class="t wrap">${esc(pretty(p))}</div>
      <div class="s">Relevo con ${esc(r.integrantes.filter(x=>norm(x)!==norm(a.nombre)).map(x=>person(x).nombre).join(', '))}</div></div>${timeCell(r)}</button>`);
    h += `</div>`;
  });
  return (h ? `<p class="hint">MMP: bajó su mejor marca en esa prueba. La cifra de la derecha es la diferencia con su mejor marca hasta ese día.</p>` : '') + (h || `<div class="empty"><b>Sin competiciones</b></div>`);
}
function fichaEspana(ES){
  const cats = [...new Set(ES.map(x=>x.k.split('|')[1]))], f = RK.categorias[cats[0]]?.fecha;
  return `<p class="hint">Su puesto en el ranking nacional de la RFESS, temporada ${esc(tempTxt(RK.temporada))}${f?`, a ${d8(f).toLocaleDateString('es-ES')}`:''}. Cuenta marcas de toda España, así que puede incluir tiempos que no están en esta app.</p><div class="group">`
    + ES.map(x => { const [n,c,sx,pl] = x.k.split('|'); return `<button class="cell bt" data-rkes="${esc(x.k)}"><div class="main"><div class="t wrap">${esc(n[0].toUpperCase()+n.slice(1))}</div><div class="s">${catTxt(c).replace('Junior','Júnior')} ${sx}, piscina de ${pl} m. ${tH(x.seg)}</div></div>
      <span class="tc"><span class="time" style="font-size:20px">${x.puesto}.º</span><span class="s">de ${x.total}</span></span></button>`; }).join('')
    + `</div><p class="hint"><a href="${esc(RK.categorias[cats[0]]?.url||RK.pagina)}" target="_blank" rel="noopener">Ver el ranking oficial en rfess.es</a></p>`;
}

// ---------- siguiendo ----------
function vSiguiendo(){
  let h = `<h1 class="lt" data-title="Siguiendo">Siguiendo</h1>`;
  const fs = S.follows.map(id=>A.get(id)).filter(Boolean);
  if(!fs.length){
    return h + `<div class="empty" style="padding-top:12px"><b>¿A quién quieres seguir?</b>Busca a tu hija, a tu hijo o a cualquier deportista. Lo verás aquí con sus pruebas y sus tiempos.</div>
      <div class="search">${I.search}<input id="q" type="search" placeholder="Nombre o apellido" autocomplete="off" aria-label="Buscar deportista"></div><div id="res"></div>`;
  }
  const hoyC = D.competiciones.filter(c=>esHoy(c) && misPruebas(c).length);
  hoyC.forEach(c => { const e = calOf(c.id), xs = misPruebas(c), m = nowMin();
    const sig = xs.find(x=>x.p.hora && minOf(x.p.hora)>=m);
    h += `<article class="live"><div class="k" style="font-size:13px;font-weight:600;color:var(--accent)">Hoy en ${esc(e.lugar)}</div>
      ${sig?`<div class="next"><div class="k">Siguiente: ${faltan(sig.p.hora)}</div><div class="v">${sig.p.hora}, ${esc(person(sig.a.nombre).nombre)}: ${esc(pretty(sig.p))}</div><div class="sub">${sig.s?`Serie ${sig.s.serie}, calle ${sig.s.calle}`:esc(subPrueba(sig.p))}</div></div>`:''}
      <div class="rows">${xs.map(x=>filaMia(c,x,true)).join('')}</div>
      <div class="btnrow"><button class="chip" data-ics="${c.id}">${I.cal.replace('width="24" height="24"','width="16" height="16"')}Añadir al calendario</button></div></article>`; });
  fs.forEach(a => {
    const p = person(a.nombre);
    const ult = [...new Set(a.entradas.map(e=>e.c))].sort((x,y)=>calOf(y.id).inicio.localeCompare(calOf(x.id).inicio))[0];
    const e = calOf(ult.id), es = a.entradas.filter(x=>x.c===ult);
    const pend = d8(e.fin)>=HOY ? es.filter(x=>!x.r && x.s) : [];
    const mej = es.filter(x=>x.r?.segundos && x.s?.marca_seg).sort((x,y)=>(x.r.segundos-x.s.marca_seg)-(y.r.segundos-y.s.marca_seg))[0];
    h += `<article class="live"><a class="top" href="#/d/${encodeURIComponent(a.id)}"><div class="avatar" style="${avatarStyle(a.nombre)}">${esc(initials(a.nombre))}</div>
      <div style="flex:1;min-width:0"><div class="name">${esc(p.full)}</div><div class="sub">${esc(a.club)}</div>${(es=>es?`<span class="rkbadge">${es.puesto}.º de España en ${esc(es.k.split('|')[0].replace(/ m /,' m '))}</span>`:'')(rkDe(a)[0])}</div>${I.chev}</a>`;
    if(pend.length){
      const n = pend[0];
      h += `<div class="next"><div class="k">Próxima prueba</div><div class="v">${n.p.hora?`${n.p.hora}, `:''}${esc(pretty(n.p))}</div><div class="sub">Serie ${n.s.serie}, calle ${n.s.calle}. ${esc(e.lugar)}</div></div>`;
    } else if(mej && mej.r.segundos<mej.s.marca_seg){
      h += `<div class="next"><div class="k">Su mejor momento en ${esc(e.lugar)}</div><div class="v">${esc(pretty(mej.p))}: ${fmt(mej.r.segundos)}</div><div class="sub">${dif(mej.r.segundos-mej.s.marca_seg)} s sobre su marca de inscripción</div></div>`;
    }
    h += `<div class="rows">` + es.map(({p:pp,r,s})=>`<button class="cell" style="width:100%;border:0;background:none;text-align:left" ${r?`data-res="${ult.id}|${pp.num}|${esc(a.id)}"`:`data-prueba="${ult.id}|${pp.num}"`}>${posCell(r)}<div class="main"><div class="t wrap" style="font-size:15px">${esc(pretty(pp))}</div></div>
      <div class="r">${timeCell(r)}${r?.segundos&&s?.marca_seg?`<div class="delta ${r.segundos>s.marca_seg?'bad':''}">${dif(r.segundos-s.marca_seg)}</div>`:''}</div></button>`).join('') + `</div>
      <div class="sub" style="margin-top:8px;font-size:13px;color:var(--label2)">${esc(e.titulo)}, ${fecha(e,true)}</div></article>`;
  });
  return h + `<a class="chip" href="#/buscar" style="margin:6px auto 0;display:flex;width:max-content">${I.search.replace('width="24" height="24"','width="16" height="16"')}Seguir a alguien más</a>`;
}

// ---------- buscar ----------
function vBuscar(){
  return `<h1 class="lt" data-title="Buscar">Buscar</h1><div class="search">${I.search}<input id="q" type="search" placeholder="Deportista o club" value="${esc(S.q)}" autocomplete="off" aria-label="Buscar deportista o club"></div><div id="res">${results(S.q)}</div>`;
}
function results(q, soloDep){
  const t = norm(q||'');
  if(t.length<2) return soloDep ? '' : `<p class="hint">Escribe dos letras o más. No hace falta poner tildes.</p>`;
  const w = t.split(' ');
  const as = [...A.values()].filter(a=>{ const s=norm(a.nombre+' '+a.club); return w.every(x=>s.includes(x)); }).sort((x,y)=>x.nombre.localeCompare(y.nombre,'es')).slice(0,40);
  const cs = soloDep ? [] : CLUBS.filter(c=>w.every(x=>norm(c).includes(x)));
  if(!as.length && !cs.length) return `<div class="empty"><b>Sin coincidencias</b>Prueba solo con el apellido.</div>`;
  const lastWith = club => D.competiciones.filter(c=>c.dorsales.some(d=>d.club===club)).sort((x,y)=>calOf(y.id).inicio.localeCompare(calOf(x.id).inicio))[0];
  let h = '';
  if(cs.length) h += `<h2 class="sec" style="font-size:17px;margin-top:6px">Clubes</h2><div class="group">` + cs.map(c=>`<a class="cell" href="#/club/${encodeURIComponent(c)}"><div class="main"><div class="t">${esc(c)}</div><div class="s">${[...A.values()].filter(a=>a.club===c).length} deportistas</div></div>${I.chev}</a>`).join('') + `</div>`;
  if(as.length) h += `<h2 class="sec" style="font-size:17px;margin-top:${cs.length?22:6}px">Deportistas</h2><div class="group">` + as.map(a=>`<div class="cell"><a href="#/d/${encodeURIComponent(a.id)}" style="display:flex;gap:12px;align-items:center;flex:1;min-width:0">
      <div class="avatar" style="${avatarStyle(a.nombre)};width:36px;height:36px;font-size:14px;margin:0;box-shadow:none">${esc(initials(a.nombre))}</div>
      <div class="main"><div class="t">${esc(person(a.nombre).full)}</div><div class="s">${esc(a.club)}, ${a.anio}</div></div></a>
      <button class="follow sm" data-follow="${esc(a.id)}" aria-pressed="${isFollow(a.id)}">${isFollow(a.id)?'Siguiendo':'Seguir'}</button></div>`).join('') + `</div>`;
  return h;
}

// ---------- hoja de una prueba ----------
// ---------- prueba: series / resultados y detalle ----------
const seedOk = (c,s) => s?.marca_seg && s.marca_piscina?.startsWith(String(c.piscina));
const seedOf = (p,id) => id ? p.series.find(x=>x.id===id) : null;
const deltaOf = (c,p,r) => { const s = seedOf(p,r.id); return r.segundos && seedOk(c,s) ? r.segundos - s.marca_seg : null; };
const deltaTag = d => d==null ? '' : `<span class="delta ${d>0?'bad':''}" style="margin-left:6px">${dif(d)}</span>`;
const estado = p => { const ns = new Set(p.series.map(s=>s.serie)).size, n = p.resultados.length || p.series.length;
  return `${ns?`${ns} ${ns===1?'serie':'series'}, `:''}${n} ${p.relevo?'equipos':'nadadores'}, ${p.resultados.length?'terminada':p.preliminares?'preliminares nadadas, falta la final':'pendiente'}`; };
// Preliminares y finales (RFESS): fila de una persona y texto corto de cómo le ha ido
// ¿Este tiempo es uno de los récords de España batidos en el campeonato? (mismo tiempo, misma prueba y sexo)
const normClub = s => norm(s||'').toLowerCase().replace(/[^a-z0-9]/g,'').replace(/^club/,'');
const clavePrueba = n => { n = norm(n).toLowerCase(); return [(n.match(/^\d+x?[\d,]*/)||[''])[0], ...['obst','socorr','combin','super','remolq','aleta'].filter(k=>n.includes(k))].join('|'); };
function recordDe(c, p, r){
  const rs = calOf(c.id)?.records_batidos; if(!rs || !r || !r.segundos) return null;
  const sx = p.sexo==='F' ? 'fem' : p.sexo==='M' ? 'mas' : '';
  return rs.find(x => Math.abs(x.segundos - r.segundos) < 0.005 && clavePrueba(x.prueba)===clavePrueba(p.nombre) && (!sx || norm(x.sexo).toLowerCase().startsWith(sx)) && normClub(x.club)===normClub(r.club)
    && (!r.cat || norm(x.categoria).toLowerCase().startsWith(norm(r.cat).toLowerCase().slice(0,4)))) || null;
}
const recTag = (c,p,r) => { const x = recordDe(c,p,r); return x ? `<div class="s rectag">Récord de España ${esc(x.categoria.toLowerCase().replace('junior','júnior'))}</div>` : ''; };
const prelimDe = (p,id) => (p.preliminares||[]).find(x=>x.id===id);
const finalDe = (p,id) => (p.finales||[]).find(x=>x.id===id);
function textoPrelim(p, id){
  const r = prelimDe(p,id); if(!r) return '';
  const f = finalDe(p,id), cat = r.cat;
  if(f) return `A la final ${cat}, calle ${f.calle}`;
  if(r.estado!=='OK') return `${r.estado} en preliminares`;
  const enFinal = (p.finales||[]).filter(x=>x.cat===cat).length;
  const reserva = enFinal && r.puesto>enFinal && r.puesto<=enFinal+2 ? ` · ${r.puesto-enFinal}ª reserva` : '';
  return `${r.puesto}º en preliminares ${cat}${reserva}`;
}
let SH = {};
// Con club favorito: debajo de cada prueba, quién del club nada en ella (máx. 4 nombres)
function clubLinea(p){
  const base = p.resultados.length ? p.resultados : p.series;
  const mios = base.filter(r => r.id && isFollow(r.id)), del = CLUB_FAV ? base.filter(r => r.club===CLUB_FAV && !(r.id && isFollow(r.id))) : [];
  const filas = [...mios, ...del];
  if(!filas.length) return '';
  const como = r => {
    const n = (p.relevo || !r.nombre) ? 'Equipo del club' : person(r.nombre).nombre;
    if(p.resultados.length) return r.estado==='OK' ? `${n} ${r.puesto}º` : n;
    if(r.id && finalDe(p,r.id)) return `${n}, final`;
    const pr = r.id && prelimDe(p,r.id);
    return pr && pr.estado==='OK' ? `${n} ${pr.puesto}º` : n;
  };
  const nombres = [...new Set(filas.map(como))];
  const txt = nombres.slice(0,4).join(', ') + (nombres.length>4 ? ` y ${nombres.length-4} más` : '');
  return `<div class="clubline">${esc(txt)}</div>`;
}
function openPrueba(cid, num, club, mode){
  club = club || CLUB_FAV || '';
  const c = compOf(cid), p = c.pruebas.find(x=>x.num==num), e = calOf(cid);
  mode = mode || (p.resultados.length || p.preliminares ? 'res' : 'ser');
  SH = {cid, num, club, mode, cat: SH.cat, pcat: SH.pcat};
  let h = `<h2>${esc(pretty(p))}</h2><p class="hint">${esc(subPrueba(p))}${p.hora?`, ${p.ronda==='final'?'final ':''}${p.dia&&p.dia!==hoyTxt()?DIAS[d8(p.dia).getDay()]+' ':''}hacia las ${p.hora}`:''}. ${esc(estado(p))}.${club?`<br>${esc(club)} resaltado.`:''}</p>
    <div class="seg" role="group" aria-label="Vista de la prueba"><button data-pmode="ser" aria-pressed="${mode==='ser'}">Series</button><button data-pmode="res" aria-pressed="${mode==='res'}">Resultados</button></div>`;
  const mark = (id, cl) => isFollow(id) ? 'hl' : (club && cl===club ? 'club' : '');
  if(mode==='res'){
    const porCat = p.resultados.some(r=>r.cat) ? p.resultados : (!p.resultados.length && p.preliminares ? p.preliminares : null);
    const esFinal = porCat === p.resultados;
    if(porCat){
      const cats = ['juvenil','júnior','absoluta'].filter(k=>porCat.some(r=>r.cat===k));
      const suya = porCat.find(r=>isFollow(r.id)) || porCat.find(r=>club && r.club===club);
      const cat = cats.includes(SH.cat) && SH.pcat===`${cid}|${num}` ? SH.cat : (suya?.cat || cats[0]);
      SH.cat = cat; SH.pcat = `${cid}|${num}`;
      const nf = esFinal ? p.resultados.filter(x=>x.cat===cat && x.final).length : (p.finales||[]).filter(x=>x.cat===cat).length;
      h += `<div class="seg" role="group" aria-label="Categoría" style="margin-top:10px">${cats.map(k=>`<button data-pcat="${k}" aria-pressed="${k===cat}">${k[0].toUpperCase()+k.slice(1)}</button>`).join('')}</div>
        <p class="hint">${esFinal?`Clasificación final. Las ${nf} primeras, con el tiempo de la final; el resto, con el de preliminares.`:`Preliminares. ${nf?`Las ${nf} primeras de cada categoría nadan la final.`:'La final se publica después.'}`}</p>`;
      [cat].forEach(cat => {
        const rs = porCat.filter(r=>r.cat===cat);
        const ver = r => r.puesto <= (nf||8) + 2 || isFollow(r.id) || (club && r.club===club);
        const vis = rs.filter(ver), resto = rs.filter(r=>!ver(r));
        const fila = r=>{
          if(esFinal){
            const inner = `${posCell(r)}<div class="main"><div class="t">${esc(person(r.nombre).full)}</div><div class="s">${esc(clubAnio(r))}</div>${recTag(c,p,r)}${r.elim?`<div class="s">Preliminares ${fmt(r.elim)}</div>`:''}</div>${timeCell(r)}`;
            return r.id ? `<button class="cell bt ${mark(r.id,r.club)}" data-res="${c.id}|${p.num}|${esc(r.id)}">${inner}</button>` : `<div class="cell ${mark(r.id,r.club)}">${inner}</div>`;
          }
          const f = finalDe(p,r.id);
          return `<div class="cell ${mark(r.id,r.club)}">${posCell(r)}<div class="main"><div class="t">${esc(person(r.nombre).full)}</div><div class="s">${esc(clubAnio(r))}</div>${recTag(c,p,r)}${f?`<div class="s okline">Final, calle ${f.calle}</div>`:(()=>{const n=p.finales?p.finales.filter(x=>x.cat===cat).length:0;return n&&r.puesto>n&&r.puesto<=n+2?`<div class="s">${r.puesto-n}ª reserva</div>`:''})()}</div>${timeCell(r)}</div>`;
        };
        h += `<div class="group">${vis.map(fila).join('')}</div>` + (resto.length ? `<details class="more"><summary>Ver ${resto.length===1?'el resto':`los ${resto.length} restantes`}</summary><div class="group">${resto.map(fila).join('')}</div></details>` : '');
      });
    }
    else if(!p.resultados.length) h += `<div class="empty"><b>Aún sin resultados</b>Mira las series para saber quién nada en cada calle.</div>`;
    else h += `<div class="group">` + p.resultados.map(r=>{
      const name = r.nombre ? person(r.nombre).full : r.club, sub = r.nombre ? clubAnio(r) : (r.integrantes||[]).map(x=>person(x).nombre).join(', ');
      const inner = `${posCell(r)}<div class="main"><div class="t">${esc(name)}</div><div class="s">${esc(sub)}${r.id?deltaTag(deltaOf(c,p,r)):''}</div>${recTag(c,p,r)}</div>${timeCell(r)}`;
      return r.id ? `<button class="cell bt ${mark(r.id,r.club)}" data-res="${c.id}|${p.num}|${esc(r.id)}">${inner}</button>` : `<div class="cell ${mark(null,r.club)}">${inner}</div>`;
    }).join('') + `</div>`;
  } else {
    const ns = [...new Set(p.series.map(x=>x.serie))];
    if(!ns.length) h += `<div class="empty"><b>Sin series publicadas</b></div>`;
    ns.forEach(n => {
      h += `<div class="subsec">Serie ${n}</div><div class="group">` + p.series.filter(x=>x.serie===n).sort((a,b)=>a.calle-b.calle).map(x=>{
        const inner = `<span class="calle">${x.calle}</span><div class="main"><div class="t">${esc(x.nombre?person(x.nombre).full:x.club)}</div><div class="s">${esc(x.nombre?clubAnio(x):'Equipo '+(x.equipo||''))}</div></div><span class="time" style="font-size:16px;color:var(--label2)">${x.marca?fmt(x.marca_seg):'Sin marca'}</span>`;
        return x.id && p.resultados.some(r=>r.id===x.id) ? `<button class="cell bt ${mark(x.id,x.club)}" data-res="${c.id}|${p.num}|${esc(x.id)}">${inner}</button>` : `<div class="cell ${mark(x.id,x.club)}">${inner}</div>`;
      }).join('') + `</div>`;
    });
  }
  const doc = mode==='res' ? (p.resultados.length ? e.docs?.Resultados : null) : e.docs?.Series;   // en preliminares, el PDF de resultados sería de otra prueba
  if(doc) h += `<a class="chip official" href="${esc(doc)}" target="_blank" rel="noopener">${I.doc}${mode==='res'?'Resultados':'Series'} oficiales en PDF</a>`;
  showSheet(h, true);
}
function openResult(cid, num, id){
  const c = compOf(cid), p = c.pruebas.find(x=>x.num==num), e = calOf(cid);
  const r = p.resultados.find(x=>x.id===id), s = seedOf(p,id), a = A.get(id);
  if(!r) return openPrueba(cid, num);
  if(!(SH.cid===cid && SH.num==num)) SH = {cid, num, club:null, mode:'res'};
  const tot = p.resultados.filter(x=>x.estado==='OK' && (!r.cat || x.cat===r.cat)).length;
  const d = deltaOf(c,p,r);
  let enSerie = null;
  if(s && r.estado==='OK'){
    const mismos = p.series.filter(x=>x.serie===s.serie).map(x=>p.resultados.find(y=>y.id===x.id)).filter(y=>y?.estado==='OK').sort((x,y)=>x.segundos-y.segundos);
    enSerie = {pos: mismos.findIndex(y=>y.id===id)+1, de: mismos.length};
  }
  const P = person(a.nombre);
  let h = `<button class="chip" data-back-prueba style="margin:0 0 12px">${I.back.replace('width="11" height="18"','width="8" height="13"')}Clasificación</button>
    <div class="rhead"><div class="rpos">${r.estado==='OK'?`${r.puesto}<small>º</small>`:'—'}</div>
      <div><div class="rname">${esc(P.full)}</div><div class="s">${esc(a.club)}</div><div class="s">${esc(pretty(p))}, ${esc(subPrueba(p).toLowerCase())}</div></div></div>
    <div class="rgrid">
      <div class="rbox"><span>Tiempo</span><b>${r.tiempo?fmt(r.segundos):esc(r.estado)}</b></div>
      <div class="rbox"><span>Inscripción</span><b>${seedOk(c,s)?fmt(s.marca_seg):'Sin marca'}</b></div>
    </div>
    ${d!=null?`<div class="rdelta ${d>0?'bad':''}">${d<0?`Bajó ${Math.abs(d).toFixed(2).replace('.',',')} s su marca`:`${d.toFixed(2).replace('.',',')} s más que su marca`}</div>`:''}
    <div class="group" style="margin-top:14px">
      <div class="cell"><div class="main">Puesto final${r.cat?` ${esc(r.cat)}`:''}</div><span class="r">${r.estado==='OK'?`${r.puesto}º de ${tot}`:esc(r.estado)}</span></div>
      ${r.elim?`<div class="cell"><div class="main">Tiempo en preliminares</div><span class="r">${fmt(r.elim)}</span></div>`:''}
      ${s?`<div class="cell"><div class="main">Serie y calle</div><span class="r">Serie ${s.serie}, calle ${s.calle}</span></div>`:''}
      ${enSerie?`<div class="cell"><div class="main">Puesto en su serie</div><span class="r">${enSerie.pos}º de ${enSerie.de}</span></div>`:''}
      <div class="cell"><div class="main">Puntos para su club</div><span class="r">${r.puntos||0}</span></div>
      ${p.hora?`<div class="cell"><div class="main">Hora estimada</div><span class="r">${p.hora}${p.horaC&&p.horaC!==p.hora?` (circular: ${p.horaC})`:''}</span></div>`:''}
      <div class="cell"><div class="main">Competición</div><span class="r" style="max-width:60%;text-align:right">${esc(e.lugar)}, ${fecha(e)}</span></div>
    </div>
    <div class="btnrow" style="margin-top:20px"><button class="chip" data-share="${c.id}|${p.num}|${esc(id)}">Compartir</button><a class="chip" href="#/d/${encodeURIComponent(id)}">Ver su ficha y su evolución</a></div>`;
  showSheet(h, false);
}
function showSheet(h, scrollToMine){
  $('#sheetBody').innerHTML = h; $('#sheetBody').scrollTop = 0;
  if(scrollToMine){ const first = $('#sheetBody .cell.hl, #sheetBody .cell.club');
    if(first) setTimeout(() => { const b=$('#sheetBody'); b.scrollTop = Math.max(0, first.offsetTop - b.clientHeight/3); }, 60); }
  document.body.classList.add('open');
}
function openTema(){
  const t = store.get('tema','light');
  $('#sheetBody').innerHTML = `<h2>Apariencia</h2><p class="hint">Elige cómo se ve la app en este móvil.</p>
    <div class="seg" role="group" aria-label="Apariencia">${[['light','Claro'],['dark','Oscuro'],['auto','Como el móvil']].map(([k,l])=>`<button data-tema="${k}" aria-pressed="${t===k}">${l}</button>`).join('')}</div>`;
  document.body.classList.add('open');
}
function setTema(k){ store.set('tema',k); if(k==='auto') delete document.documentElement.dataset.theme; else document.documentElement.dataset.theme=k;
  document.querySelectorAll('[data-tema]').forEach(b=>b.setAttribute('aria-pressed', b.dataset.tema===k)); }
const closeSheet = () => document.body.classList.remove('open');
$('#scrim').onclick = closeSheet; $('#closeSheet').onclick = closeSheet;
addEventListener('keydown', e => { if(e.key==='Escape') closeSheet(); });
(() => { let y0=null; const sh=$('#sheet');
  sh.addEventListener('touchstart', e=>{ if($('#sheetBody').scrollTop<=0) y0=e.touches[0].clientY; }, {passive:true});
  sh.addEventListener('touchmove', e=>{ if(y0==null) return; const dy=e.touches[0].clientY-y0; if(dy>0) sh.style.transform=`translateY(${dy}px)`; }, {passive:true});
  sh.addEventListener('touchend', e=>{ if(y0==null) return; const dy=e.changedTouches[0].clientY-y0; sh.style.transform=''; y0=null; if(dy>110) closeSheet(); });
})();


// ---------- tiempo real (o simulado con ?simular=AAAA-MM-DDTHH:MM) ----------
const SIM = (()=>{ try{ const v = new URLSearchParams(location.search).get('simular'); return v ? new Date(v) : null; }catch(e){ return null; } })();
const SIM0 = Date.now();
const ahora = () => SIM ? new Date(SIM.getTime() + (Date.now()-SIM0)) : new Date();
const ymd = d => `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
const minOf = h => { const [a,b] = h.split(':').map(Number); return a*60+b; };
const nowMin = () => { const d = ahora(); return d.getHours()*60 + d.getMinutes(); };
const esHoy = c => { const e = calOf(c.id), t = ymd(ahora()); return e && e.inicio<=t && e.fin>=t; };
// Pruebas de una sesión posterior nadadas antes (p. ej. relevos de la tarde nadados por la mañana) dejan su hueco:
// las pruebas pendientes de detrás adelantan su hora, sin cruzar el inicio de la sesión. Nunca se retrasa nada.
// Campeonatos con horario por ronda (preliminares y final, en días distintos): se enseña la ronda que toca
const hoyTxt = () => ymd(ahora());
const DIAS = ['dom','lun','mar','mié','jue','vie','sáb'];
const horaTxt = p => p.hora ? `<span${p.resultados.length?' class="hpasada"':''}>${(p.dia && p.dia!==hoyTxt() ? `<small style="display:block;font-size:11px">${DIAS[d8(p.dia).getDay()]}</small>` : '') + p.hora + (p.ronda==='final' && !p.resultados.length ? `<small style="display:block;font-size:11px;font-weight:500">final</small>` : '')}</span>` : '';
function horasRonda(c){
  c.pruebas.forEach(p => { if(!p.horas) return;
    const k = p.resultados.length || p.preliminares || !p.horas.pre ? 'fin' : 'pre';
    const [dia, hora] = (p.horas[k] || p.horas.pre || '').split(' ');
    p.dia = dia; p.hora = p.horaC = hora; p.ronda = k==='fin' && p.horas.pre ? 'final' : k==='pre' ? 'preliminares' : ''; p.hueco = false;
  });
}
function ajustarHoras(c){
  if(c.pruebas.some(p=>p.horas)) return horasRonda(c);   // horario oficial por ronda: no se recalcula
  const ps = c.pruebas.filter(p=>p.hora||p.horaC);
  ps.forEach(p => { if(p.horaC===undefined) p.horaC = p.hora; p.hora = p.horaC; p.hueco = false; });
  if(!esHoy(c)) return;
  const fmt = m => `${Math.floor(m/60)}:${String(m%60).padStart(2,'0')}`, m = nowMin(), ses = [];
  ps.forEach((p,i) => { if(!i || minOf(p.horaC) - minOf(ps[i-1].horaC) > 60) ses.push([]); ses[ses.length-1].push(p); });
  ses.forEach(S => {
    const ini = minOf(S[0].horaC), hecha = p => p.resultados.length > 0;
    const dur = i => i+1 < S.length ? minOf(S[i+1].horaC) - minOf(S[i].horaC) : 2;
    let quita = 0;
    S.forEach((p,i) => {
      if(hecha(p)){ if(m < ini || S.slice(0,i).some(r=>!hecha(r))){ p.hueco = true; quita += dur(i); } }
      else if(quita) p.hora = fmt(Math.max(ini, minOf(p.horaC) - quita));
    });
  });
}
function enDirecto(c){
  if(!esHoy(c)) return null;
  const m = nowMin(), ps = c.pruebas.filter(p=>p.hora && !p.hueco && (!p.dia || p.dia===hoyTxt())).sort((a,b)=>minOf(a.hora)-minOf(b.hora));
  if(!ps.length) return null;   // sin horario publicado (p. ej. campeonatos RFESS): no hay aviso de "ahora"
  if(m < minOf(ps[0].hora)-30) return {antes:true, primera:ps[0]};
  let cur = null; ps.forEach(p => { if(minOf(p.hora)<=m) cur = p; });
  const next = ps.find(p => minOf(p.hora) > m);
  // descanso entre sesiones (mañana y tarde): se anuncia la siguiente en vez de dar por buena la última de la mañana
  if(cur && next && minOf(next.hora)-minOf(cur.hora) > 90 && m > minOf(cur.hora)+30) return {antes:true, primera:next, descanso:true};
  return {cur, next};
}
const faltan = h => { const d = minOf(h) - nowMin(); return d<=0 ? 'ahora' : d<60 ? `en ${d} min` : `en ${Math.floor(d/60)} h ${d%60} min`; };
function misPruebas(c){
  const out = [];
  S.follows.forEach(id => { const a = A.get(id); if(!a) return;
    a.entradas.filter(e=>e.c===c).forEach(e => out.push({a, p:e.p, r:e.r, s:e.s}));
    a.relevos.filter(x=>x.c===c).forEach(x => out.push({a, p:x.p, r:x.r, rel:true}));
  });
  const k = p => (p.dia||'') + (p.hora ? String(minOf(p.hora)).padStart(4,'0') : '9999');
  return out.sort((x,y)=>k(x.p).localeCompare(k(y.p)) || x.p.num-y.p.num);
}
function filaMia(c, x, showName){
  const P = person(x.a.nombre);
  const attr = x.r && !x.rel ? `data-res="${c.id}|${x.p.num}|${esc(x.a.id)}"` : `data-prueba="${c.id}|${x.p.num}"`;
  const sub = x.r ? (x.r.estado==='OK' ? `${x.r.puesto}º de ${x.p.resultados.filter(y=>y.estado==='OK' && (!x.r.cat || y.cat===x.r.cat)).length}${x.r.cat?` ${x.r.cat}`:''}` : x.r.estado) : textoPrelim(x.p, x.a.id) || (x.s ? `Serie ${x.s.serie}, calle ${x.s.calle}` : x.rel ? 'Relevo' : '');
  return `<button class="cell bt" ${attr}><span class="hora">${horaTxt(x.p)}</span><div class="main"><div class="t wrap">${showName?`${esc(P.nombre)}: `:''}${esc(pretty(x.p))}${x.rel?' (relevo)':''}</div><div class="s">${esc(sub)}</div></div>${x.r?timeCell(x.r):''}</button>`;
}

// ---------- calendario (.ics) ----------
function icsFile(name, evs){
  const z = n => String(n).padStart(2,'0');
  const dt = (d, h) => { const [y,m,dd] = d.split('-'); if(!h) return `;VALUE=DATE:${y}${m}${dd}`; const [hh,mm]=h.split(':'); return `;TZID=Europe/Madrid:${y}${m}${dd}T${z(hh)}${mm}00`; };
  const add = (d,h,min) => { const t = minOf(h)+min; return `${z(Math.floor(t/60)%24)}:${z(t%60)}`; };
  const esc2 = t => String(t).replace(/[,;\\]/g, m=>'\\'+m).replace(/\n/g,'\\n');
  const lines = ['BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//SalvamentoCV//ES','CALSCALE:GREGORIAN'];
  evs.forEach((e,i) => { lines.push('BEGIN:VEVENT', `UID:${Date.now()}-${i}@salvamentocv`, `DTSTAMP:${new Date().toISOString().replace(/[-:]/g,'').slice(0,15)}Z`,
    `DTSTART${dt(e.dia, e.hora)}`, e.hora ? `DTEND${dt(e.dia, e.fin || add(e.dia,e.hora,20))}` : `DTEND${dt(ymd(new Date(d8(e.dia).getTime()+864e5)))}`,
    `SUMMARY:${esc2(e.titulo)}`, `LOCATION:${esc2(e.lugar||'')}`, `DESCRIPTION:${esc2(e.desc||'')}`, 'END:VEVENT'); });
  lines.push('END:VCALENDAR');
  const url = URL.createObjectURL(new Blob([lines.join('\r\n')], {type:'text/calendar'}));
  const a = document.createElement('a'); a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(()=>URL.revokeObjectURL(url), 4000);
}
function calComp(cid){
  const e = calOf(cid), c = compOf(cid);
  const [h1,h2] = (e.horario||'').split('–');
  const evs = [{dia:e.inicio, hora:h1||null, fin:h2||null, titulo:e.titulo, lugar:e.lugar, desc:`${e.categorias||''}\n${e.url}`}];
  if(c) misPruebas(c).forEach(x => x.p.hora && evs.push({dia:e.inicio, hora:x.p.hora, titulo:`${person(x.a.nombre).nombre}: ${pretty(x.p)}`, lugar:e.lugar,
    desc:`${subPrueba(x.p)}${x.s?`. Serie ${x.s.serie}, calle ${x.s.calle}`:''}. Hora estimada.`}));
  icsFile(`${e.id}.ics`, evs);
}

// ---------- tarjeta para compartir ----------
function tarjeta(t){
  const W=1080,H=1350, cv=document.createElement('canvas'); cv.width=W; cv.height=H; const g=cv.getContext('2d');
  const F = (w,sz) => `${w} ${sz}px -apple-system, "Segoe UI", Roboto, Arial, sans-serif`;
  const grd = g.createLinearGradient(0,0,0,H); grd.addColorStop(0,'#0D2C4A'); grd.addColorStop(1,'#16406A'); g.fillStyle=grd; g.fillRect(0,0,W,H);
  g.fillStyle='#E8392E'; g.fillRect(0,0,W,14);
  for(let x=0;x<W;x+=72){ g.fillStyle = (x/72)%2 ? '#ffffff' : '#E8392E'; g.fillRect(x,H-30,72,14); }
  const wrap = (txt, x, y, maxW, lh) => { const ws = String(txt).split(' '); let line=''; for(const w of ws){ const tst = line ? line+' '+w : w; if(g.measureText(tst).width>maxW && line){ g.fillText(line,x,y); y+=lh; line=w; } else line=tst; } if(line){ g.fillText(line,x,y); y+=lh; } return y; };
  g.fillStyle='#A9C3D6'; g.font=F(600,38); g.fillText(t.arriba||'', 80, 120);
  g.fillStyle='#fff'; g.font=F(800,84); let y = wrap(t.nombre, 80, 240, W-160, 92);
  g.fillStyle='#D4E3EE'; g.font=F(500,40); y = wrap(t.sub||'', 80, y+10, W-160, 52);
  let yy = y + 60;
  (t.filas||[]).forEach(f => { g.fillStyle='rgba(255,255,255,.08)'; g.beginPath(); g.roundRect ? g.roundRect(60,yy,W-120,f.alto||150,28) : g.rect(60,yy,W-120,f.alto||150); g.fill();
    g.fillStyle='#A9C3D6'; g.font=F(600,34); g.fillText(f.k, 100, yy+56);
    g.fillStyle=f.color||'#fff'; g.font=F(800,f.big?96:60); g.fillText(f.v, 100, yy+(f.big?150:118));
    if(f.extra){ g.fillStyle=f.extraColor||'#5BE39A'; g.font=F(700,48); const w=g.measureText(f.extra).width; g.fillText(f.extra, W-100-w, yy+(f.big?150:118)); }
    yy += (f.alto||150) + 22; });
  g.fillStyle='#A9C3D6'; g.font=F(500,32); g.fillText(t.pie||'Datos oficiales de la FSSCV', 80, H-70);
  return new Promise(res => cv.toBlob(res, 'image/png'));
}
async function compartir(t, texto){
  try{
    const blob = await tarjeta(t), file = new File([blob], 'resultado.png', {type:'image/png'});
    if(navigator.canShare && navigator.canShare({files:[file]})){ await navigator.share({files:[file], text:texto}); return; }
    if(navigator.share){ await navigator.share({text:texto}); return; }
    const url = URL.createObjectURL(blob), a = document.createElement('a'); a.href=url; a.download='resultado.png'; document.body.appendChild(a); a.click(); a.remove();
  }catch(e){ if(e && e.name==='AbortError') return; try{ await navigator.clipboard.writeText(texto); toast('Texto copiado para pegar en WhatsApp'); }catch(_){ } }
}
function toast(m){ const d=document.createElement('div'); d.className='toast'; d.textContent=m; document.body.appendChild(d); setTimeout(()=>d.remove(),2600); }
function shareResult(cid,num,id){
  const c=compOf(cid), p=c.pruebas.find(x=>x.num==num), e=calOf(cid), r=p.resultados.find(x=>x.id===id), a=A.get(id), P=person(a.nombre), d=deltaOf(c,p,r);
  const tot = p.resultados.filter(x=>x.estado==='OK').length;
  compartir({arriba:`${e.lugar}, ${fecha(e,true)}`, nombre:P.full, sub:`${a.club}. ${pretty(p)}, ${subPrueba(p).toLowerCase()}`,
    filas:[{k:'Tiempo', v:r.tiempo?fmt(r.segundos):r.estado, big:true, alto:190, extra:d!=null?`${dif(d)} s`:'', extraColor:d!=null&&d>0?'#FF8A80':'#5BE39A'},
           {k:'Puesto', v:r.estado==='OK'?`${r.puesto}º de ${tot}`:'—'}, {k:'Puntos para el club', v:String(r.puntos||0)}]},
    `${P.full} (${a.club}): ${pretty(p)} en ${fmt(r.segundos)}${d!=null?`, ${dif(d)} s sobre su marca`:''}. ${r.estado==='OK'?`${r.puesto}º de ${tot}. `:''}${e.lugar}, ${fecha(e,true)}.`);
}
function shareSeason(id){
  const a=A.get(id), P=person(a.nombre), ok=a.entradas.filter(e=>e.r?.estado==='OK');
  const mej=a.entradas.filter(e=>e.r?.segundos && seedOk(e.c,e.s)), baja=mej.filter(e=>e.r.segundos<e.s.marca_seg);
  const best = baja.sort((x,y)=>(x.r.segundos-x.s.marca_seg)-(y.r.segundos-y.s.marca_seg))[0];
  const comps = new Set(a.entradas.map(e=>e.c)).size, pts = ok.reduce((t,e)=>t+(e.r.puntos||0),0);
  compartir({arriba:'Resumen de temporada', nombre:P.full, sub:`${a.club}, ${a.anio}`,
    filas:[{k:'Competiciones y pruebas', v:`${comps} y ${ok.length}`}, {k:'Puntos para el club', v:String(pts)}, {k:'Pruebas en las que bajó su marca', v:`${baja.length} de ${mej.length}`, color:'#5BE39A'},
      ...(best?[{k:`Mayor mejora: ${base(best.p.nombre)}`, v:fmt(best.r.segundos), extra:`${dif(best.r.segundos-best.s.marca_seg)} s`, alto:170}]:[])]},
    `${P.full} (${a.club}): ${comps} competiciones, ${ok.length} pruebas y ${pts} puntos. Bajó su marca en ${baja.length} de ${mej.length} pruebas.`);
}

// ---------- marcas: mejores por deportista ----------
function todas(){ const out=[]; D.competiciones.forEach(c=>c.pruebas.forEach(p=>{ if(p.relevo) return; p.resultados.forEach(r=>{ if(r.id && r.segundos) out.push({c,p,r}); }); })); return out; }
const mejoresPor = rows => { const m = new Map(); rows.forEach(x => { const k = x.r.id; if(!m.has(k) || x.r.segundos < m.get(k).r.segundos) m.set(k,x); }); return [...m.values()].sort((a,b)=>a.r.segundos-b.r.segundos); };
const claveP = x => `${base(x.p.nombre)}|${x.c.piscina}|${x.p.categoria}|${sexo(x.p.nombre)}`;

// Barra de prueba tipo carrusel (flechas, puntos y deslizar)
function navPruebas(lista, sel, campo, nom){
  const i = lista.indexOf(sel), n = lista.length;
  if(!n) return '';
  return `<div class="rknav"><button class="rkarr" data-rk="${campo}|${esc(lista[(i-1+n)%n])}" data-dir="-1" aria-label="Prueba anterior" ${n<2?'disabled':''}>‹</button>
    <div class="rkname"><b>${esc(nom(sel))}</b><small>Prueba ${i+1} de ${n}${n>1?'. Desliza para cambiar':''}</small><span class="rkdots">${lista.map((_,j)=>`<i class="${j===i?'on':''}"></i>`).join('')}</span></div>
    <button class="rkarr" data-rk="${campo}|${esc(lista[(i+1)%n])}" data-dir="1" aria-label="Prueba siguiente" ${n<2?'disabled':''}>›</button></div>`;
}
const swipeIn = () => { const c = S.rkDir>0?'in-r':S.rkDir<0?'in-l':''; S.rkDir = 0; return `<div class="rkswipe ${c}">`; };
function vRanking(){
  const T = todas();
  // categorías con marcas en la app y, además, las que solo tienen ranking nacional (juvenil y júnior)
  const cats = [...new Set([...T.map(x=>x.p.categoria), ...(RK?Object.keys(RK.pruebas).map(k=>k.split('|')[1]):[])])].filter(c=>CATORD.includes(c)).sort((a,b)=>CATORD.indexOf(a)-CATORD.indexOf(b));
  const R = S.rk ||= {};
  if(!cats.includes(R.cat)){ const mine = S.follows.map(id=>A.get(id)).filter(Boolean).flatMap(a=>a.entradas.map(e=>e.p.categoria)); R.cat = cats.find(c=>mine.includes(c)) || cats[0]; }
  const sx = ['femenina','masculina'];
  if(!sx.includes(R.sexo)){ const a = A.get(S.follows[0]); R.sexo = a && a.entradas.some(e=>/masculin/i.test(e.p.nombre)) ? 'masculina' : 'femenina'; }
  const pool0 = T.filter(x=>x.p.categoria===R.cat && sexo(x.p.nombre)===R.sexo);
  // por defecto, la temporada más reciente con marcas en esta categoría; "todas" es el histórico; "espana", el ranking de la RFESS
  const temps = [...new Set(pool0.map(x=>tempOf(x.c)).filter(Boolean))].sort().reverse();
  const hayEs = rkPruebas(R.cat, R.sexo).length > 0;
  if(R.temp==='espana' && !hayEs) R.temp = temps[0] || 'todas';
  if(R.temp!=='todas' && R.temp!=='espana' && !temps.includes(R.temp)) R.temp = temps[0] || 'todas';
  if(!temps.length && hayEs) R.temp = 'espana';   // juvenil y júnior: la FSSCV no los separa, solo hay ranking nacional
  const sub = R.temp==='espana' ? `Ranking nacional de la RFESS, temporada ${esc(RK.temporada)}, con marcas de toda España. Destacados, quienes han competido en la FSSCV`
    : `Mejor marca de cada deportista ${R.temp==='todas'?'desde que hay datos en la app (histórico)':`en la temporada ${R.temp}`}, en competiciones de la FSSCV`;
  let h = `<h1 class="lt" data-title="Ranking">Ranking<small>${sub}</small></h1>
    <div class="fchips">${cats.map(c=>`<button data-rk="cat|${c}" aria-pressed="${R.cat===c}">${catTxt(c).replace('Junior','Júnior')}</button>`).join('')}</div>
    <div class="fchips">${[...temps,...(temps.length?['todas']:[]),...(hayEs?['espana']:[])].map(t=>`<button data-rk="temp|${t}" aria-pressed="${R.temp===t}">${t==='todas'?'Histórico':t==='espana'?'España':'Temporada '+t}</button>`).join('')}</div>
    <div class="seg" role="group">${sx.map(x=>`<button data-rk="sexo|${x}" aria-pressed="${R.sexo===x}">${cap(x)}</button>`).join('')}</div>`;
  if(R.temp==='espana') return h + rankingEspana(R);
  const pool = pool0.filter(x=>R.temp==='todas' || tempOf(x.c)===R.temp);
  const pruebas = [...new Set(pool.map(x=>`${base(x.p.nombre)}|${x.c.piscina}`))];
  if(!pruebas.includes(R.prueba)) R.prueba = pruebas[0];
  const filas = mejoresPor(pool.filter(x=>`${base(x.p.nombre)}|${x.c.piscina}`===R.prueba));
  h += navPruebas(pruebas, R.prueba, 'prueba', k => { const [x,pl]=k.split('|'); return x + (pruebas.some(o=>o!==k&&o.startsWith(x+'|'))?` (${pl} m)`:''); });
  if(!filas.length) return h + `<div class="empty"><b>Sin marcas todavía</b>Aparecerán cuando se carguen competiciones de esta categoría.</div>`;
  const comps = new Set(pool.map(x=>x.c.id)).size;
  h += swipeIn();
  if(R.temp==='todas'){
    const quien = R.sexo==='femenina' ? 'La más rápida' : 'El más rápido';
    const cuando = x => { const e=calOf(x.c.id); return `${cap(MESL[d8(e.fin).getMonth()])} de ${d8(e.fin).getFullYear()}`; };
    const top = filas[0];
    const porTemp = temps.map(t => [t, mejoresPor(pool0.filter(x=>tempOf(x.c)===t && `${base(x.p.nombre)}|${x.c.piscina}`===R.prueba))[0]]).filter(([,x])=>x);
    h += `<h2 class="gtitle">Mejor marca histórica en la app</h2><div class="group"><button class="cell bt ${isFollow(top.r.id)?'hl':''}" data-res="${top.c.id}|${top.p.num}|${esc(top.r.id)}">
      <div class="main"><div class="t">${esc(person(top.r.nombre).full)}</div><div class="s">${esc(top.r.club)}. ${cuando(top)}, temporada ${esc(tempOf(top.c))}</div></div><span class="time">${tH(top.r.segundos)}</span></button></div>`;
    if(porTemp.length>1) h += `<h2 class="gtitle">${quien} de cada temporada</h2><div class="group">` + porTemp.map(([t,x])=>`<button class="cell bt ${isFollow(x.r.id)?'hl':''}" data-res="${x.c.id}|${x.p.num}|${esc(x.r.id)}">
      <div class="main"><div class="s">Temporada ${esc(t)}</div><div class="t">${esc(person(x.r.nombre).full)}</div><div class="s">${esc(x.r.club)}. ${cuando(x)}</div></div><span class="time">${tH(x.r.segundos)}</span></button>`).join('') + `</div>`;
    h += `<h2 class="gtitle">Todas las marcas</h2>`;
  }
  h += `<p class="hint">${filas.length} deportistas, ${comps===1?'1 competición':`${comps} competiciones`}. Solo tiempos oficiales de resultados, nadados en esta categoría${R.temp==='todas'?'. En el histórico puede salir gente que ya ha cambiado de categoría.':'.'}</p><div class="group">` + filas.map((x,i)=>`<button class="cell bt ${isFollow(x.r.id)?'hl':''}" data-res="${x.c.id}|${x.p.num}|${esc(x.r.id)}">${posCell({estado:'OK',puesto:i+1})}
    <div class="main"><div class="t">${esc(person(x.r.nombre).full)}</div><div class="s">${esc(x.r.club)}. ${(e=>`${esc(e.lugar||e.titulo)}, ${fecha(e)} ${d8(e.fin).getFullYear()}`)(calOf(x.c.id))}</div></div><span class="time">${tH(x.r.segundos)}</span></button>`).join('') + `</div></div>`;
  return h;
}
// Ranking nacional de la RFESS para la categoría y sexo elegidos
function rankingEspana(R){
  const lista = rkPruebas(R.cat, R.sexo);
  if(!lista.includes(R.pe)) R.pe = lista[0];
  const filas = RK.pruebas[R.pe] || [];
  const soloCV = !!R.cv;
  const vis = filas.filter(f => !soloCV || AK.has(rkKey(f[1],f[2])));
  const cat = RK.categorias[R.cat] || {};
  let h = navPruebas(lista, R.pe, 'pe', k => k.split('|')[0]);
  h += `<div class="fchips"><button data-rk="cv|" aria-pressed="${!soloCV}">Toda España</button><button data-rk="cv|1" aria-pressed="${soloCV}">Solo quienes salen en la app</button></div>`;
  h += swipeIn() + `<p class="hint">${filas.length} deportistas en el ranking${soloCV?`, ${vis.length} han competido en la FSSCV`:''}. Según la RFESS${cat.fecha?` a ${d8(cat.fecha).toLocaleDateString('es-ES')}`:''}. Los marcados han competido en la FSSCV (también clubes invitados de fuera): tócalos para ver su ficha.</p>`;
  if(!vis.length) h += `<div class="empty"><b>Nadie de la app en esta prueba</b></div>`;
  else h += `<div class="group">` + vis.map(f => { const a = AK.get(rkKey(f[1],f[2]));
    const inner = `${posCell({estado:'OK',puesto:f[0]})}<div class="main"><div class="t wrap">${esc(titulo(f[1]))}${a&&!soloCV?' <span class="cvtag">FSSCV</span>':''}</div><div class="s">${esc(f[3])}${f[5]?`. ${esc(titulo(f[5]))}`:''}, ${f[2]}</div></div><span class="time">${tH(f[4])}</span>`;
    return a ? `<a class="cell ${isFollow(a.id)?'hl':'cv'}" href="#/d/${encodeURIComponent(a.id)}">${inner}</a>` : `<div class="cell">${inner}</div>`; }).join('') + `</div>`;
  h += `<p class="hint" style="text-align:center"><a href="${esc(cat.url||RK.pagina)}" target="_blank" rel="noopener">Ver el ranking oficial en rfess.es</a></p></div>`;
  return h;
}

// ---------- clubes ----------
const tempOf = c => calOf(c.id)?.temporada || '';
function statsClubes(temp){
  const M = new Map();
  const get = k => { if(!M.has(k)) M.set(k,{club:k, pts:0, dep:new Set(), comps:new Set(), oros:0}); return M.get(k); };
  D.competiciones.forEach(c => { if(temp!=='todas' && tempOf(c)!==temp) return;
    c.dorsales.forEach(d => { const x=get(d.club); x.dep.add(d.id); x.comps.add(c.id); });
    c.pruebas.forEach(p => p.resultados.forEach(r => { const x=get(r.club); x.pts += r.puntos||0; x.comps.add(c.id); if(r.estado==='OK' && r.puesto===1) x.oros++; if(r.id) x.dep.add(r.id); }));
  });
  // deportistas: los mismos que en la página del club (cada uno en el club de esa temporada)
  M.forEach(x => { x.dep = new Set([...A.values()].filter(a=>enClub(a,x.club,temp)).map(a=>a.id)); });
  return [...M.values()];
}
function vClubes(){
  const temps = [...new Set(D.competiciones.map(tempOf).filter(Boolean))].sort().reverse();
  const T = S.cl ||= {temp: temps[0] || 'todas', orden:'pts', q:''};
  if(T.temp!=='todas' && !temps.includes(T.temp)) T.temp = temps[0] || 'todas';
  let xs = statsClubes(T.temp);
  const w = norm(T.q).split(' ').filter(Boolean);
  if(w.length) xs = xs.filter(x => w.every(t => norm(x.club).includes(t)));
  xs.sort((a,b) => T.orden==='pts' ? b.pts-a.pts : T.orden==='dep' ? b.dep.size-a.dep.size : a.club.localeCompare(b.club,'es'));
  const total = statsClubes(T.temp).length;
  let h = `<h1 class="lt" data-title="Clubes">Clubes<small>${total} clubes con resultados${T.temp==='todas'?'':` en la temporada ${T.temp}`}</small></h1>
    <div class="search">${I.search}<input id="clq" type="search" placeholder="Buscar club" value="${esc(T.q)}" autocomplete="off" aria-label="Buscar club"></div>
    <div class="fchips">${[...temps,'todas'].map(t=>`<button data-cl="temp|${t}" aria-pressed="${T.temp===t}">${t==='todas'?'Todas las temporadas':'Temporada '+t}</button>`).join('')}</div>
    <div class="seg" role="group" aria-label="Ordenar"><button data-cl="orden|pts" aria-pressed="${T.orden==='pts'}">Puntos</button><button data-cl="orden|dep" aria-pressed="${T.orden==='dep'}">Deportistas</button><button data-cl="orden|az" aria-pressed="${T.orden==='az'}">A-Z</button></div>
    <div id="clres">${listaClubes(xs, T)}</div>`;
  return h;
}
// Dónde compite cada club: de la Comunitat (2 o más competiciones autonómicas que no sean abiertas),
// internacional (solo en abiertas tipo Full Lifeguard Cup, nunca en un campeonato de España) o resto de España.
let AMB_CLUB = null;
// Correcciones a mano cuando la regla se equivoca (club, ámbito: 'cv' | 'nac' | 'int')
const AMB_FIJO = {'Club Inia Salvamento y Socorrismo':'nac'};   // Totana (Murcia)
function ambitoClub(club){
  if(!AMB_CLUB){
    AMB_CLUB = {};
    const cal = Object.fromEntries(D.calendario.map(e=>[e.id,e]));
    const abierta = c => /flg|full-life|open|liga-espanola/i.test(c.id+' '+(cal[c.id]?.titulo||''));
    const M = {};
    D.competiciones.forEach(c => {
      const amb = cal[c.id]?.ambito || 'autonomico', tipo = amb==='nacional' ? 'nac' : amb==='internacional' ? 'int' : abierta(c) ? 'abierta' : 'cv';
      c.pruebas.forEach(p => [...p.series,...p.resultados].forEach(r => { if(!r.club) return; const m = M[r.club] ||= {cv:new Set(), nac:0, int:0, abierta:0}; if(tipo==='cv') m.cv.add(c.id); else m[tipo]++; }));
    });
    Object.entries(M).forEach(([k,m]) => AMB_CLUB[k] = m.cv.size>=2 ? 'cv' : (!m.nac && !m.cv.size && (m.int || m.abierta)) ? 'int' : 'nac');
  }
  return AMB_FIJO[club] || AMB_CLUB[club] || 'nac';
}
function listaClubes(xs, T){
  if(!xs.length) return `<div class="empty"><b>Ningún club coincide</b>Prueba con otra palabra del nombre.</div>`;
  const busca = !!norm(T.q).trim();
  const grupos = [['cv','Comunitat Valenciana'],['nac','Resto de España'],['int','Internacional']].map(([k,t])=>[k,t,xs.filter(x=>ambitoClub(x.club)===k)]).filter(g=>g[2].length);
  return grupos.map(([k,t,g]) => k==='cv'
    ? `<h2 class="sec" style="margin-top:18px">${t}</h2>${listaClubesG(g,T)}`
    : `<details class="more"${busca?' open':''}><summary>${t} · ${g.length} ${g.length===1?'club':'clubes'}</summary>${listaClubesG(g,T)}</details>`).join('');
}
function listaClubesG(xs, T){
  return `<div class="group">` + xs.map((x,i)=>`<a class="cell" href="#/club/${encodeURIComponent(x.club)}">${T.orden!=='az'?posCell({estado:'OK',puesto:i+1}):''}
    <div class="main"><div class="t wrap">${esc(x.club)}</div><div class="s">${x.dep.size} deportistas, ${x.comps.size} ${x.comps.size===1?'competición':'competiciones'}${x.oros?`, ${x.oros} ${x.oros===1?'victoria':'victorias'}`:''}</div></div>
    <span class="tc"><span class="time" style="font-size:17px">${x.pts}</span><span class="s">puntos</span></span>${I.chev}</a>`).join('') + `</div>`;
}
function depClub(club, t){
  const deT = x => t==='todas' || tempOf(x.c)===t;
  const A2 = [...A.values()].filter(a=>enClub(a,club,t)).map(a => {
    const ent = a.entradas.filter(e=>deT(e) && (e.r||e.s)?.club===club);
    const ok = ent.filter(e=>e.r?.estado==='OK');
    const ult = (ent.length?ent:a.entradas).slice().sort((x,y)=>(calOf(y.c.id)?.inicio||'').localeCompare(calOf(x.c.id)?.inicio||''))[0];
    return {a, cat: ult?.p.categoria || '', sx: a.entradas.some(e=>/masculin/i.test(e.p.nombre)) ? 'M' : a.entradas.some(e=>/femenin/i.test(e.p.nombre)) ? 'F' : '',
      pts: ok.reduce((s,e)=>s+(e.r.puntos||0),0) + a.relevos.filter(x=>deT(x) && x.r.club===club).reduce((s,x)=>s+(x.r.puntos||0),0), pruebas: ok.length};
  });
  return A2;
}

const delClubC = (c, club) => c.dorsales.some(d=>d.club===club) || c.pruebas.some(p=>p.resultados.some(r=>r.club===club) || p.series.some(x=>x.club===club));
function vClubHome(club){
  const todasC = D.competiciones.filter(c=>delClubC(c,club)).sort((x,y)=>calOf(y.id).inicio.localeCompare(calOf(x.id).inicio));
  const temps = [...new Set(todasC.map(tempOf).filter(Boolean))].sort().reverse();
  const CT = S.ct ||= {};
  if(CT.club!==club){ CT.club=club; CT.t = temps[0] || 'todas'; }
  if(CT.t!=='todas' && !temps.includes(CT.t)) CT.t = temps[0] || 'todas';
  const t = CT.t, deT = c => t==='todas' || tempOf(c)===t;
  const miembros = [...A.values()].filter(a=>enClub(a,club,t));
  const T = todas().filter(x=>x.r.club===club && deT(x.c));
  const compsC = todasC.filter(deT);
  const mode = S.chMode || 'marcas';
  let h = `<h1 class="lt" data-title="${esc(club)}">${esc(club)}<small>${miembros.length} deportistas, ${compsC.length} ${compsC.length===1?'competición':'competiciones'}${t==='todas'?' en la app':` en la temporada ${t}`}</small></h1>
    <button class="follow favbtn" data-clubfav="${esc(club)}" aria-pressed="${isClubFav(club)}">${isClubFav(club)?'♥ Es mi club':'♡ Seguir este club'}</button>
    ${isClubFav(club)?'<p class="hint" style="margin-top:6px">Los días de competición te avisaremos de sus pruebas.</p>':''}
    ${temps.length>1?`<div class="fchips">${[...temps,'todas'].map(x=>`<button data-ct="${x}" aria-pressed="${t===x}">${x==='todas'?'Todas':'Temporada '+x}</button>`).join('')}</div>`:''}
    <div class="seg seg4" role="group"><button data-chm="marcas" aria-pressed="${mode==='marcas'}">Marcas</button><button data-chm="dep" aria-pressed="${mode==='dep'}">Deportistas</button><button data-chm="mapa" aria-pressed="${mode==='mapa'}">Mapa</button><button data-chm="comp" aria-pressed="${mode==='comp'}">Competiciones</button></div>`;
  if(mode==='mapa') return h + mapaClub(club, t);
  if(mode==='dep'){
    const F = S.cf ||= {cat:'todas', sx:'todos', orden:'nombre'};
    let xs = depClub(club, t);
    const cats = [...new Set(xs.map(x=>x.cat).filter(Boolean))].sort((a,b)=>CATORD.indexOf(a)-CATORD.indexOf(b));
    if(F.cat!=='todas' && !cats.includes(F.cat)) F.cat='todas';
    xs = xs.filter(x => (F.cat==='todas' || x.cat===F.cat) && (F.sx==='todos' || x.sx===F.sx));
    xs.sort((a,b) => F.orden==='pts' ? b.pts-a.pts : F.orden==='pruebas' ? b.pruebas-a.pruebas : a.a.nombre.localeCompare(b.a.nombre,'es'));
    h += `${cats.length>1?`<div class="fchips">${['todas',...cats].map(c=>`<button data-cf="cat|${c}" aria-pressed="${F.cat===c}">${c==='todas'?'Todas':catTxt(c)}</button>`).join('')}</div>`:''}
      <div class="fchips">${[['todos','Todos'],['F','Chicas'],['M','Chicos']].map(([k,l])=>`<button data-cf="sx|${k}" aria-pressed="${F.sx===k}">${l}</button>`).join('')}</div>
      <div class="seg" role="group" aria-label="Ordenar"><button data-cf="orden|nombre" aria-pressed="${F.orden==='nombre'}">Nombre</button><button data-cf="orden|pts" aria-pressed="${F.orden==='pts'}">Puntos</button><button data-cf="orden|pruebas" aria-pressed="${F.orden==='pruebas'}">Pruebas</button></div>
      <p class="hint">${xs.length} deportistas${t==='todas'?' que han competido con el club alguna vez':` que compitieron con el club en la temporada ${t}`}. La categoría es la de su última competición${t==='todas'?'':' de esa temporada'}.${t==='todas'?'':' Quien cambió de club a mitad de temporada cuenta en el último.'}</p>`;
    if(!xs.length) return h + `<div class="empty"><b>Nadie con estos filtros</b></div>`;
    return h + `<div class="group">` + xs.map(x=>`<a class="cell ${isFollow(x.a.id)?'hl':''}" href="#/d/${encodeURIComponent(x.a.id)}"><div class="avatar" style="${avatarStyle(x.a.nombre)};width:36px;height:36px;font-size:14px;margin:0;box-shadow:none">${esc(initials(x.a.nombre))}</div>
      <div class="main"><div class="t">${esc(person(x.a.nombre).full)}</div><div class="s">${catTxt(x.cat)}, ${x.a.anio}. ${x.pruebas} ${x.pruebas===1?'prueba':'pruebas'}</div></div>
      <span class="tc"><span class="time" style="font-size:17px">${x.pts}</span><span class="s">puntos</span></span>${I.chev}</a>`).join('') + `</div>`;
  }
  if(false) return h + `<div class="group">` + miembros.map(a=>`<a class="cell ${isFollow(a.id)?'hl':''}" href="#/d/${encodeURIComponent(a.id)}"><div class="avatar" style="${avatarStyle(a.nombre)};width:36px;height:36px;font-size:14px;margin:0;box-shadow:none">${esc(initials(a.nombre))}</div><div class="main"><div class="t">${esc(person(a.nombre).full)}</div><div class="s">${a.anio}</div></div>${I.chev}</a>`).join('') + `</div>`;
  if(mode==='comp') return h + `<div class="group">` + compsC.map(c=>{ const e=calOf(c.id); return `<a class="cell" href="#/c/${c.id}/club/${encodeURIComponent(club)}"><div class="main"><div class="dateb">${fecha(e)}</div><div class="t wrap">${esc(e.titulo)}</div><div class="s">${esc(e.lugar)}</div></div>${I.chev}</a>`; }).join('') + `</div>`;
  const grupos = {};
  T.forEach(x => { (grupos[`${x.p.categoria}|${sexo(x.p.nombre)}`] ||= []).push(x); });
  const orden = Object.keys(grupos).sort((a,b)=>CATORD.indexOf(a.split('|')[0])-CATORD.indexOf(b.split('|')[0]) || a.localeCompare(b));
  if(!orden.length) return h + `<div class="empty"><b>Sin marcas todavía</b></div>`;
  h += `<p class="hint">El mejor tiempo del club en cada prueba, por categoría.</p>`;
  orden.forEach(k => { const [cat,sx] = k.split('|');
    const porPrueba = {}; grupos[k].forEach(x => { const kk=`${base(x.p.nombre)}|${x.c.piscina}`; if(!porPrueba[kk] || x.r.segundos<porPrueba[kk].r.segundos) porPrueba[kk]=x; });
    h += `<div class="subsec">${cap(cat)} ${sx}</div><div class="group">` + Object.values(porPrueba).map(x=>`<button class="cell bt ${isFollow(x.r.id)?'hl':''}" data-res="${x.c.id}|${x.p.num}|${esc(x.r.id)}"><div class="main"><div class="t wrap">${esc(base(x.p.nombre))}</div><div class="s">${esc(person(x.r.nombre).full)}, ${fecha(calOf(x.c.id))}</div></div><span class="time">${tH(x.r.segundos)}</span></button>`).join('') + `</div>`;
  });
  return h;
}

// Mapa de calor del club: deportistas × pruebas, coloreado por percentil frente a toda su categoría y sexo.
const HMC = ['#E6ECF3','#DCEBFA','#A8D8EA','#B5EAD7','#7FD1B0'];
const hmNivel = q => q==null ? -1 : Math.min(4, Math.floor(q*5));
function mapaClub(club, t='todas'){
  const T = todas().filter(x => t==='todas' || tempOf(x.c)===t);
  const mejores = new Map();                       // clave prueba -> [mejores por deportista, ordenados]
  T.forEach(x => { const k = claveP(x); (mejores.get(k) || mejores.set(k,[]).get(k)).push(x); });
  mejores.forEach((xs,k) => mejores.set(k, mejoresPor(xs)));
  const delClub = [...mejores.entries()].flatMap(([k,xs]) => xs.map((x,i) => ({k, x, q: xs.length>1 ? 1 - i/(xs.length-1) : null, n: xs.length})).filter(o=>o.x.r.club===club));
  if(!delClub.length) return `<div class="empty"><b>Sin marcas todavía</b></div>`;
  const grupo = o => `${o.x.p.categoria}|${sexo(o.x.p.nombre)}`;
  const gs = [...new Set(delClub.map(grupo))].sort((a,b)=>CATORD.indexOf(a.split('|')[0])-CATORD.indexOf(b.split('|')[0]) || a.localeCompare(b));
  const H = S.hm ||= {};
  if(!gs.includes(H.g)){ const mine = S.follows.map(id=>A.get(id)).filter(a=>a && enClub(a,club,t)).flatMap(a=>a.entradas.map(e=>`${e.p.categoria}|${sexo(e.p.nombre)}`)); H.g = gs.find(g=>mine.includes(g)) || gs[0]; }
  const sel = delClub.filter(o=>grupo(o)===H.g);
  // la mejor marca de cada deportista ya viene única por prueba; quedarse con la de mejor tiempo si hay varias competiciones
  const cols = [...new Set(sel.map(o=>o.k))].sort((a,b)=>a.localeCompare(b,'es',{numeric:true}));
  const filas = new Map(); sel.forEach(o => { (filas.get(o.x.r.id) || filas.set(o.x.r.id,{id:o.x.r.id, nombre:o.x.r.nombre, c:{}}).get(o.x.r.id)).c[o.k] = o; });
  const rows = [...filas.values()].map(f => ({...f, media: Object.values(f.c).filter(o=>o.q!=null).reduce((t,o,_,a)=>t+o.q/a.length,0)})).sort((a,b)=>b.media-a.media);
  const corto = n => n.replace(/natación con obstáculos/,'obstáculos').replace(/remolque de maniquí/,'remolque maniquí').replace(/ con aletas/,' + aletas').replace(/ pequeño/,' peq.').replace(/ con tubo de rescate/,' + tubo').replace(/ con tubo/,' + tubo');
  const colTxt = k => { const [n,pis] = k.split('|'); return `<span title="${esc(n)}">${esc(corto(n))}</span><small>${pis} m</small>`; };
  let h = `<div class="fchips">${gs.map(g=>{ const [c,sx]=g.split('|'); return `<button data-hm="${esc(g)}" aria-pressed="${H.g===g}">${catTxt(c)} ${sx}</button>`; }).join('')}</div>
    <p class="hint">La mejor marca de cada deportista${t==='todas'?'':` en la temporada ${t}`}. El color dice cómo de buena es frente a toda su categoría en la Comunitat: cuanto más verde, mejor. Toca una celda para ver la prueba.</p>
    <div class="hm-wrap"><table class="hm"><thead><tr><th class="hm-n">Deportista</th>${cols.map(k=>`<th>${colTxt(k)}</th>`).join('')}</tr></thead><tbody>`;
  h += rows.map(f => { const P = person(f.nombre);
    return `<tr class="${isFollow(f.id)?'hl':''}"><th class="hm-n"><a href="#/d/${encodeURIComponent(f.id)}">${esc(P.nombre)} <span>${esc(P.apellidos.split(' ')[0])}</span></a></th>${cols.map(k => { const o = f.c[k]; if(!o) return `<td class="hm-v"></td>`;
      const lv = hmNivel(o.q), pos = o.q==null ? 'única marca' : `puesto ${Math.round((1-o.q)*(o.n-1))+1} de ${o.n}`;
      return `<td><button class="hm-c" style="background:${lv<0?HMC[0]:HMC[lv]}" data-res="${o.x.c.id}|${o.x.p.num}|${esc(o.x.r.id)}" aria-label="${esc(P.full)}, ${esc(k.split('|')[0])}: ${fmt(o.x.r.segundos)}, ${pos}">${fmt(o.x.r.segundos)}<small>${o.q==null?'—':`${Math.round((1-o.q)*(o.n-1))+1}/${o.n}`}</small></button></td>`; }).join('')}</tr>`; }).join('');
  h += `</tbody></table></div>
    <div class="hm-ley"><span>Más lejos</span>${HMC.map(c=>`<i style="background:${c}"></i>`).join('')}<span>Mejores</span></div>
    <p class="hint" style="text-align:center">Debajo de cada tiempo, su puesto entre todos los de su categoría que tienen marca en esa prueba.</p>`;
  return h;
}

function vComparar(id1, id2){
  const a = A.get(id1);
  if(!a) return `<div class="empty"><b>No encuentro a esta persona</b></div>`;
  if(!id2 || !A.get(id2)){
    return `<h1 class="lt" data-title="Comparar">Comparar<small>${esc(person(a.nombre).full)} con…</small></h1>
      <div class="search">${I.search}<input id="cq" type="search" placeholder="Nombre de otra persona" autocomplete="off" aria-label="Buscar a quién comparar"></div><div id="cres"><p class="hint">Escribe un nombre o un apellido.</p></div>`;
  }
  const b = A.get(id2);
  const best = x => { const m = {}; x.entradas.forEach(e=>{ if(!e.r?.segundos) return; const k=`${base(e.p.nombre)}|${e.c.piscina}`; if(!m[k]||e.r.segundos<m[k].r.segundos) m[k]=e; }); return m; };
  const A1 = best(a), B1 = best(b), ks = Object.keys(A1).filter(k=>B1[k]);
  const PA = person(a.nombre), PB = person(b.nombre);
  let h = `<h1 class="lt" data-title="Comparar">Comparar</h1>
    <div class="cmphead"><a href="#/d/${encodeURIComponent(a.id)}"><div class="avatar" style="${avatarStyle(a.nombre)}">${esc(initials(a.nombre))}</div><b>${esc(PA.nombre)}</b><span>${esc(a.club)}</span></a>
    <span class="vs">vs</span><a href="#/d/${encodeURIComponent(b.id)}"><div class="avatar" style="${avatarStyle(b.nombre)}">${esc(initials(b.nombre))}</div><b>${esc(PB.nombre)}</b><span>${esc(b.club)}</span></a></div>`;
  if(!ks.length) return h + `<div class="empty"><b>No han nadado las mismas pruebas</b>Prueba con alguien de su misma categoría.</div>`;
  let ga=0, gb=0;
  h += `<div class="group">` + ks.map(k => { const x=A1[k].r.segundos, y=B1[k].r.segundos; if(x<y) ga++; else if(y<x) gb++;
    return `<div class="cell" style="display:block"><div class="s" style="margin-bottom:6px">${esc(k.split('|')[0])}, piscina de ${k.split('|')[1]} m</div>
      <div class="cmprow"><span class="time ${x<=y?'win':''}">${tH(x)}</span><span class="delta ${x<=y?'':'bad'}">${x===y?'=':dif(x-y)}</span><span class="time ${y<=x?'win':''}">${tH(y)}</span></div></div>`; }).join('') + `</div>
    <p class="hint" style="margin-top:12px;text-align:center">Mejor tiempo de cada uno. ${esc(PA.nombre)} gana en ${ga} y ${esc(PB.nombre)} en ${gb}.</p>`;
  return h;
}

// ---------- navegación ----------
// Visitas anónimas con GoatCounter: un píxel por página, sin cookies. Nunca se envía el nombre de un deportista.
const GOAT = 'salvamento-cv';
function contarVisita(){
  if(!GOAT || !/github\.io$/.test(location.hostname)) return;   // en pruebas locales no cuenta
  const r = (location.hash.replace(/^#\/?/, '') || '').split('/');
  const p = r[0]==='d' ? '/deportista' : r[0]==='cmp' ? '/comparar' : '/' + r.map(x=>decodeURIComponent(x)).join('/');
  const q = new URLSearchParams({p, t: document.title, s: `${screen.width},${screen.height},${devicePixelRatio||1}`, rnd: Math.random().toString(36).slice(2)});
  new Image().src = `https://${GOAT}.goatcounter.com/count?${q}`;
}
function route(){
  closeSheet();
  D.competiciones.forEach(c => { if(c.pruebas && (esHoy(c) || c.pruebas.some(p=>p.horaC!==undefined || p.horas))) ajustarHoras(c); });
  const [r,x,y,z] = location.hash.replace(/^#\/?/,'').split('/').map(decodeURIComponent);
  let html, tab, back = null;
  if(r==='c' && y==='club'){ html = vClub(x,z); back = `#/c/${x}`; tab='home'; }
  else if(r==='c' && y==='lh'){ html = vLhPrueba(x,z); back = `#/c/${x}`; tab='home'; }
  else if(r==='c' && y==='doc'){ html = vDoc(x,z); back = `#/c/${x}`; tab='home'; }
  else if(r==='c'){ html = vComp(x); back = '#/'; tab='home'; }
  else if(r==='d'){ html = vFicha(x); back = 'history'; tab = isFollow(x)?'sig':null; }
  else if(r==='siguiendo'){ html = vSiguiendo(); tab='sig'; }
  else if(r==='ranking'){ html = vRanking(); tab='rk'; }
  else if(r==='clubes'){ html = vClubes(); tab='cl'; }
  else if(r==='club'){ html = vClubHome(x); back = 'history'; tab='cl'; }
  else if(r==='cmp'){ html = vComparar(x, y); back = 'history'; tab=null; }
  else if(r==='ajustes'){ html = vAjustes(); back = 'history'; tab=null; }
  else if(r==='buscar'){ html = vBuscar(); tab='bus'; }
  else { html = vHome(); tab='home'; }
  const pg = $('#page');
  pg.className = 'page' + (back ? ' has-back' : '');
  pg.innerHTML = html + `<p class="foot">App no oficial, sin relación con la FSSCV ni la RFESS. Datos de los documentos públicos de fsscv.es y rfess.es. Dirección oficial de esta app: salvamento-cv.github.io. Nunca pide datos personales ni pagos.</p>`;
  $('#backSlot').innerHTML = back ? `<button class="back" id="backBtn" aria-label="Atrás">${I.back}</button>` : '';
  $('#backBtn')?.addEventListener('click', () => back==='history' && history.length>1 ? history.back() : (location.hash = back==='history' ? '#/' : back));
  $('#tabs').innerHTML = [['home','#/','Competiciones',I.cal],['sig','#/siguiendo','Siguiendo',I.star],['cl','#/clubes','Clubes',I.club],['rk','#/ranking','Ranking',I.trophy],['bus','#/buscar','Buscar',I.search]]
    .map(([k,href,l,ic])=>`<a href="${href}" ${tab===k?'aria-current="page"':''}>${ic}${l}</a>`).join('');
  const titled = pg.querySelector('[data-title]');
  $('#navTitle').textContent = titled?.dataset.title || '';
  bind();
  contarVisita();
}
let io;
// ---------- animaciones al aparecer en pantalla ----------
const quieto = matchMedia('(prefers-reduced-motion: reduce)').matches;
const contar = el => { const v = +el.dataset.v, t0 = performance.now(), dur = 900;
  const paso = t => { const k = Math.min(1,(t-t0)/dur), e = 1-Math.pow(1-k,3); el.textContent = fmt(Math.round(v*e*100)/100); if(k<1) requestAnimationFrame(paso); };
  requestAnimationFrame(paso); };
// Las gráficas se repiten en bucle mientras están en pantalla: animación, pausa para leer, vuelta a empezar.
const CICLO = {anim: 2000, pausa: 5000, hueco: 500};
const bucles = new WeakMap();
function arrancar(el){
  if(bucles.has(el)) return;
  const vuelta = () => {
    el.classList.add('go');
    const t1 = setTimeout(() => {               // terminada la animación y la pausa de lectura
      el.classList.add('reset'); el.classList.remove('go');
      void el.getBoundingClientRect();         // vuelve al inicio sin animar
      el.classList.remove('reset');
      const t2 = setTimeout(vuelta, CICLO.hueco);
      bucles.set(el, t2);
    }, CICLO.anim + CICLO.pausa);
    bucles.set(el, t1);
  };
  vuelta();
}
function parar(el){ clearTimeout(bucles.get(el)); bucles.delete(el); el.classList.add('go'); }
const obsAnim = 'IntersectionObserver' in window ? new IntersectionObserver(ents => ents.forEach(en => {
  const el = en.target;
  if(el.classList.contains('count')){ if(en.isIntersecting){ obsAnim.unobserve(el); el.classList.add('go'); contar(el); } return; }
  if(en.isIntersecting) arrancar(el); else parar(el);   // fuera de pantalla no gasta batería
}), {threshold:0.35}) : null;
function animar(raiz){
  (raiz||document).querySelectorAll('.anim:not(.go), .count:not(.go)').forEach(el => {
    if(quieto || !obsAnim){ el.classList.add('go'); return; }
    if(el.classList.contains('count')) el.textContent = fmt(0);
    obsAnim.observe(el);
  });
}
function bind(){
  animar();
  io?.disconnect();
  const t = $('#page [data-title]');
  if(t){ io = new IntersectionObserver(([en]) => $('#nav').classList.toggle('on', !en.isIntersecting && en.boundingClientRect.top<0), {rootMargin:'-50px 0px 0px 0px'}); io.observe(t); }
  else $('#nav').classList.remove('on');
  document.querySelectorAll('[data-seg]').forEach(b => b.onclick = () => { S.seg=b.dataset.seg; route(); });
  const cq = $('#cq'); if(cq){ const id1 = decodeURIComponent(location.hash.split('/')[2]||''); cq.focus();
    cq.oninput = () => { const w = norm(cq.value).split(' ').filter(Boolean); if(norm(cq.value).length<2){ $('#cres').innerHTML='<p class="hint">Escribe un nombre o un apellido.</p>'; return; }
      const xs = [...A.values()].filter(a=>a.id!==id1 && w.every(t=>norm(a.nombre+' '+a.club).includes(t))).slice(0,30);
      $('#cres').innerHTML = xs.length ? `<div class="group">${xs.map(a=>`<a class="cell" href="#/cmp/${encodeURIComponent(id1)}/${encodeURIComponent(a.id)}"><div class="main"><div class="t">${esc(person(a.nombre).full)}</div><div class="s">${esc(a.club)}, ${a.anio}</div></div>${I.chev}</a>`).join('')}</div>` : '<div class="empty"><b>Sin coincidencias</b></div>'; }; }
  const clq = $('#clq'); if(clq){ clq.oninput = () => { S.cl.q = clq.value; let xs = statsClubes(S.cl.temp); const w = norm(clq.value).split(' ').filter(Boolean);
    if(w.length) xs = xs.filter(x => w.every(t => norm(x.club).includes(t)));
    xs.sort((a,b) => S.cl.orden==='pts' ? b.pts-a.pts : S.cl.orden==='dep' ? b.dep.size-a.dep.size : a.club.localeCompare(b.club,'es'));
    $('#clres').innerHTML = listaClubes(xs, S.cl); }; }
  const dq = $('#dq'); if(dq){ dq.oninput = () => { S.dq = dq.value; const c = compOf(location.hash.split('/')[2]); $('#dres').innerHTML = dorsalList(c, dq.value); }; }
  const q = $('#q');
  if(q){ const solo = !!q.closest('.page') && location.hash.includes('siguiendo');
    q.oninput = () => { S.q=q.value; $('#res').innerHTML = results(q.value, solo); };
    if(location.hash.includes('buscar')) q.focus(); }
}
document.addEventListener('click', e => {
  const f = e.target.closest('[data-follow]');
  if(f){ e.preventDefault(); toggleFollow(f.dataset.follow); const on=isFollow(f.dataset.follow); f.setAttribute('aria-pressed',on); f.textContent = on?'Siguiendo':'Seguir'; return; }
  const ct = e.target.closest('[data-cat]'); if(ct){ const [cid,k] = ct.dataset.cat.split('|'); S.cat[cid]=k; const y=scrollY; route(); scrollTo(0,y); return; }
  const ic = e.target.closest('[data-ics]'); if(ic){ calComp(ic.dataset.ics); return; }
  const sh = e.target.closest('[data-share]'); if(sh){ const [cid,num,...rest] = sh.dataset.share.split('|'); shareResult(cid,num,rest.join('|')); return; }
  const se = e.target.closest('[data-season]'); if(se){ shareSeason(se.dataset.season); return; }
  const rk = e.target.closest('[data-rk]'); if(rk){ if(rk.dataset.dir) S.rkDir = +rk.dataset.dir; const [k,...v] = rk.dataset.rk.split('|'); S.rk[k] = v.join('|'); const y=scrollY; route(); scrollTo(0,y); return; }
  const rke = e.target.closest('[data-rkes]'); if(rke){ const [,c,sx] = rke.dataset.rkes.split('|'); S.rk = {...(S.rk||{}), cat:c, sexo:sx, temp:'espana', pe:rke.dataset.rkes, cv:''}; location.hash = '#/ranking'; return; }
  const ctb = e.target.closest('[data-ct]'); if(ctb){ S.ct.t = ctb.dataset.ct; const y=scrollY; route(); scrollTo(0,y); return; }
  const chm = e.target.closest('[data-chm]'); if(chm){ S.chMode = chm.dataset.chm; route(); return; }
  const cl = e.target.closest('[data-cl]'); if(cl){ const [k,v] = cl.dataset.cl.split('|'); S.cl[k]=v; const y=scrollY; route(); scrollTo(0,y); return; }
  const hm = e.target.closest('[data-hm]'); if(hm){ S.hm.g = hm.dataset.hm; const y=scrollY, x=hm.parentElement.scrollLeft; route(); scrollTo(0,y); const f=document.querySelector('[data-hm]')?.parentElement; if(f) f.scrollLeft=x; return; }
  const cf = e.target.closest('[data-cf]'); if(cf){ const [k,v] = cf.dataset.cf.split('|'); S.cf[k]=v; const y=scrollY; route(); scrollTo(0,y); return; }
  const mas = e.target.closest('details.more > summary'); if(mas && S.fic) S.fic.more = !mas.parentElement.open;
  const fic = e.target.closest('[data-ft],[data-fsel],[data-frg],[data-fv],[data-fpt]');
  if(fic && S.fic){ e.preventDefault(); const F = S.fic, d = fic.dataset;
    if(d.ft) F.tab = d.ft;
    if(d.fsel){ if(F.tab!=='evo'){ F.tab='evo'; F.rg=null; } else if(d.dir) S.rkDir = +d.dir; F.sel = d.fsel; F.pt = null; if(!d.dir) F.rg = null; }
    if(d.frg){ F.rg = d.frg; F.pt = null; }
    if(d.fv) F.v = d.fv;
    if(d.fpt!=null && d.fpt!=='') F.pt = +d.fpt;
    const y = scrollY; route(); scrollTo(0, d.ft || (d.fsel && !d.dir && fic.closest('.group')) ? Math.min(y, document.querySelector('.ftabs')?.offsetTop-70 || y) : y); return; }
  const ev = e.target.closest('[data-evo]'); if(ev){ e.preventDefault(); const k = ev.dataset.evo.slice(0,-2), m = ev.dataset.evo.slice(-1); (S.evo ||= {})[k] = m;
    if(ev.closest('details.more')){ const y = scrollY; route(); scrollTo(0,y); return; }
    const a = A.get(decodeURIComponent(location.hash.split('/')[2]||'')); const g = a && gruposEvo(a).find(x=>x.k===k);
    if(g){ const el = ev.closest('details'), id = el.id; el.outerHTML = cardEvo(g, true); animar(document.getElementById(id)); } return; }
  const tm = e.target.closest('[data-tema]'); if(tm){ setTema(tm.dataset.tema); return; }
  if(e.target.closest('#gear')){ openTema(); return; }
  const an = e.target.closest('[data-ancla]'); if(an){ e.preventDefault(); document.getElementById(an.dataset.ancla)?.scrollIntoView({behavior:'smooth'}); return; }
  const bz = e.target.closest('[data-buzon]'); if(bz){ abrirBuzon(bz.dataset.buzon); return; }
  const bt = e.target.closest('[data-btipo]'); if(bt){ const f = $('#buzon'); f.tipo.value = bt.dataset.btipo; f.querySelectorAll('[data-btipo]').forEach(x=>x.setAttribute('aria-pressed', x===bt));
    const r = bt.dataset.btipo==='Retirar datos'; $('#sheetBody h2').textContent = r?'Pedir que se retire un dato':'Buzón de sugerencias';
    f.msg.placeholder = r?'Di qué dato quieres que quitemos: nombre, competición y prueba.':'Qué mejorarías o qué has echado en falta.'; return; }
  if(e.target.closest('[data-sobre]')){ hojaTexto('Sobre esta app', `<p>Salvamento CV ordena la información que publica la Federación de Salvamento y Socorrismo de la Comunitat Valenciana: circulares, dorsales, series y resultados.</p><p>Un programa revisa la web de la federación dos veces al día y, los días de competición, cada 15 minutos. En los Campeonatos de España lee también la web de la federación española (RFESS). Solo lee documentos públicos y siempre enlaza al original.</p><p class="hint">Si un dato no cuadra, manda el documento oficial: el que vale es el de la federación.</p>`); return; }
  if(e.target.closest('[data-legal]')){ hojaTexto('Aviso legal', `<p>App no oficial, sin relación con la FSSCV ni con la RFESS. No usa logotipos de la federación.</p><p>Muestra solo datos que la federación ya publica, no los indexa en buscadores y retira cualquier dato a petición de la familia.</p><p>No pide pagos ni cuentas, no usa cookies. Si escribes al buzón y dejas tu correo, solo se usa para contestarte. Lo que sigues se guarda solo en tu móvil.</p>`); return; }
  const p = e.target.closest('[data-prueba]');
  if(p){ const [cid,num,club] = p.dataset.prueba.split('|'); openPrueba(cid,num,club); return; }
  const rs = e.target.closest('[data-res]');
  if(rs){ const [cid,num,...rest] = rs.dataset.res.split('|'); openResult(cid,num,rest.join('|')); return; }
  const pm = e.target.closest('[data-pmode]'); if(pm){ openPrueba(SH.cid, SH.num, SH.club, pm.dataset.pmode); return; }
  const pc = e.target.closest('[data-pcat]'); if(pc){ SH.cat = pc.dataset.pcat; openPrueba(SH.cid, SH.num, SH.club, 'res'); return; }
  if(e.target.closest('[data-back-prueba]')){ openPrueba(SH.cid, SH.num, SH.club, 'res'); return; }
});
addEventListener('hashchange', () => { route(); scrollTo(0,0); pintarAviso(); });
route();
if('serviceWorker' in navigator && location.protocol.startsWith('http')) navigator.serviceWorker.register('sw.js').catch(()=>{});

// Ranking: deslizar a izquierda o derecha sobre la lista cambia de prueba.
(() => { let x0=null, y0=null;
  document.addEventListener('touchstart', e => { if(!e.target.closest('.rkswipe, .rknav') || e.target.closest('.noswipe')) return; x0=e.touches[0].clientX; y0=e.touches[0].clientY; }, {passive:true});
  document.addEventListener('touchend', e => { if(x0==null) return; const dx=e.changedTouches[0].clientX-x0, dy=e.changedTouches[0].clientY-y0; x0=null;
    if(Math.abs(dx)<60 || Math.abs(dy)>Math.abs(dx)*0.7) return;
    const b = document.querySelector(`.rkarr[data-dir="${dx<0?1:-1}"]`); if(b && !b.disabled) b.click(); }, {passive:true});
})();

// ---------- aviso del día de competición (con la app abierta) ----------
// Abajo, encima de las pestañas: la próxima prueba de quien sigues ("≈11:00 · Vega · 100 m socorrista")
// y, cuando sale, su resultado. Cada familia ve a los suyos (lo que tiene en Siguiendo, guardado en su móvil).
const VISTOS_K = 'resultadosVistos';
const vistos = () => { try{ return new Set(JSON.parse(localStorage.getItem(VISTOS_K)||'[]')); }catch(e){ return new Set(); } };
const marcarVisto = k => { const v = vistos(); v.add(k); try{ localStorage.setItem(VISTOS_K, JSON.stringify([...v].slice(-400))); }catch(e){} };
const claveRes = (c,x) => `${c.id}|${x.p.num}|${x.a.id}`;
// Cada prueba de hoy con gente "tuya": primero los que sigues, después el resto de tu club favorito.
function gruposHoy(c){
  const out = [];
  for(const p of c.pruebas){
    const quien = [], visto = new Set();
    if(p.ronda==='final' && !p.resultados.length && p.finales){   // final: solo los tuyos o los del club que la nadan
      p.finales.filter(f => isFollow(f.id) || (CLUB_FAV && f.club===CLUB_FAV)).sort((a,b)=>isFollow(b.id)-isFollow(a.id)).forEach(f => {
        if(visto.has(f.id)) return; visto.add(f.id);
        quien.push({nombre: person(f.nombre).nombre, r:null, s:{serie:'final', calle:f.calle}, mio:isFollow(f.id), aid:f.id});
      });
      if(quien.length) out.push({c, p, quien, res:false});
      continue;
    }
    misPruebas(c).filter(x=>x.p===p).forEach(x => {
      const k = x.a.id; if(visto.has(k)) return; visto.add(k);
      quien.push({nombre: person(x.a.nombre).nombre, r: x.r, s: x.s, mio: true, aid: x.a.id});
    });
    if(CLUB_FAV){
      const filas = p.resultados.length ? p.resultados : p.series;
      filas.filter(r => r.club===CLUB_FAV).forEach(r => {
        if(p.relevo || !r.nombre){ const k = 'rel|'+(r.equipo||''); if(visto.has(k)) return; visto.add(k);
          const mio = (r.integrantes||[]).some(n => S.follows.some(id => A.get(id)?.nombre===n));
          if(!mio) quien.push({nombre: 'Relevo del club', r: p.resultados.length ? r : null, s: p.resultados.length ? null : r, mio:false});
          return; }
        if(r.id && (visto.has(r.id) || isFollow(r.id))) return;
        visto.add(r.id); quien.push({nombre: person(r.nombre).nombre, r: p.resultados.length ? r : null, s: p.resultados.length ? null : r, mio:false, aid:r.id});
      });
    }
    if(quien.length) out.push({c, p, quien, res: p.resultados.length>0});
  }
  return out;
}
function avisoHoy(){
  if(!S.follows.length && !CLUB_FAV) return null;
  const hoyC = D.competiciones.filter(esHoy);
  if(!hoyC.length) return null;
  const m = nowMin(), v = vistos(), G = hoyC.flatMap(gruposHoy);
  if(!G.length) return null;
  const nuevos = G.filter(g => g.res && !v.has(`${g.c.id}|${g.p.num}|grupo`));
  if(nuevos.length){ const g = nuevos.at(-1); return {tipo:'res', g, mas: nuevos.length-1}; }
  const fuera = new Set(store.get('avisoFuera', []));
  const prox = G.filter(g => !g.res && g.p.hora && minOf(g.p.hora) >= m-20 && !fuera.has(`${g.c.id}|${g.p.num}|${g.p.ronda||''}`)).sort((x,y)=>minOf(x.p.hora)-minOf(y.p.hora));
  if(prox.length) return {tipo:'prox', g: prox[0], mas: prox.length-1};
  return null;
}
const nombresAviso = (q, f) => { const ver = q.slice(0,3).map(f), resto = q.length-3; return ver.join(', ') + (resto>0 ? ` y ${resto} más` : ''); };
function pintarAviso(){
  const el = $('#aviso'); if(!el) return;
  const a = avisoHoy();
  if(!a){ el.hidden = true; document.body.classList.remove('con-aviso'); el.dataset.k=''; return; }
  const {c, p, quien} = a.g, clave = `${a.tipo}|${c.id}|${p.num}`;
  if(a.tipo==='res'){
    const primero = quien[0].r, tot = p.resultados.filter(y=>y.estado==='OK' && (!primero?.cat || y.cat===primero.cat)).length;
    const txt = x => `${x.nombre} ${x.r?.estado==='OK' ? (x.r.segundos?fmt(x.r.segundos)+' ':'')+`(${x.r.puesto}.º)` : x.r ? x.r.estado : ''}`.trim();
    el.innerHTML = `<div class="ah">${primero?.estado==='OK'?`${primero.puesto}.º`:'—'}<small>${primero?.estado==='OK'?`de ${tot}`:esc(primero?.estado||'')}</small></div>
      <div class="am" data-avres="${c.id}|${p.num}|grupo"><b>${esc(pretty(p))}</b><span>${esc(nombresAviso(quien, txt))}${a.mas?`. Hay ${a.mas} resultado${a.mas>1?'s':''} más`:''}</span></div>
      <button class="ax" data-avok="${c.id}|${p.num}|grupo" aria-label="Visto">✓</button>`;
    el.className = 'aviso nuevo';
  } else {
    const d = minOf(p.hora) - nowMin(), uno = quien.length===1 ? quien[0] : null;
    el.innerHTML = `<div class="ah">≈${p.hora}<small>${d<=0?'ahora':faltan(p.hora)}</small></div>
      <div class="am" data-avres="${c.id}|${p.num}|"><b>${esc(pretty(p))}</b><span>${esc(nombresAviso(quien, x=>x.nombre))}${uno?.s?.serie==='final'?`. Final, calle ${uno.s.calle}`:uno?.s?.serie?`. Serie ${uno.s.serie}, calle ${uno.s.calle}`:''}${a.mas?`. Después, ${a.mas} prueba${a.mas>1?'s':''} más`:''}</span></div>`;
    el.className = 'aviso';
  }
  el.dataset.quitar = a.tipo==='res' ? `res|${c.id}|${p.num}|grupo` : `prox|${c.id}|${p.num}|${p.ronda||''}`;
  if(el.dataset.k !== clave) el.classList.add('entra');
  el.dataset.k = clave; el.hidden = false; document.body.classList.add('con-aviso');
}
document.addEventListener('click', e => {
  const vb = e.target.closest('[data-vid]'); if(vb){ const [cid,i] = vb.dataset.vid.split('|'); (S.vid ||= {})[cid] = +i; route(); return; }
  const fv = e.target.closest('[data-clubfav]'); if(fv){ e.preventDefault(); toggleClubFav(fv.dataset.clubfav); route(); pintarAviso(); return; }
  const ok = e.target.closest('[data-avok]'); if(ok){ marcarVisto(ok.dataset.avok); pintarAviso(); return; }
  const r = e.target.closest('[data-avres]'); if(r){ const [cid,num,aid] = r.dataset.avres.split('|');
    if(aid) marcarVisto(`${cid}|${num}|${aid}`);   // "grupo": resultado de la prueba visto
    location.hash = `#/c/${cid}`; setTimeout(() => { const b = document.querySelector(`[data-prueba="${cid}|${num}"], [data-res^="${cid}|${num}|"]`); b?.click(); pintarAviso(); }, 60); }
});
// Datos nuevos: los días de competición, con la app abierta, mira cada 2 minutos si el robot ha publicado algo
// (data/version.json pesa unos bytes) y, si hay cambios, recarga sin perder la página ni el sitio.
(() => {
  try{ const y = sessionStorage.getItem('scrollTras'); if(y){ sessionStorage.removeItem('scrollTras'); setTimeout(()=>scrollTo(0,+y), 50); } }catch(e){}
  const hayHoy = () => D.competiciones.some(esHoy) || (D.calendario||[]).some(e => { const t = ymd(ahora()); return e.inicio<=t && e.fin>=t && (!e.ambito || e.ambito==='autonomico' || e.lh || e.videos); });
  const mirar = async () => {
    if(document.hidden || !hayHoy() || !window.DATA_V) return;
    try{
      const r = await fetch('data/version.json', {cache:'no-store'}); if(!r.ok) return;
      const {v} = await r.json();
      if(v && v !== window.DATA_V){
        // Si hay un vídeo en la pantalla, no se recarga de golpe (cortaría la emisión): se avisa y decide quien mira.
        if(document.querySelector('.vidwrap iframe')){
          if(!$('#hayNuevo')){ const b = document.createElement('button'); b.id = 'hayNuevo'; b.className = 'haynuevo';
            b.textContent = 'Hay resultados nuevos · Actualizar';
            b.onclick = () => { try{ sessionStorage.setItem('scrollTras', String(scrollY)); }catch(e){} location.reload(); };
            document.body.appendChild(b); }
          return;
        }
        try{ sessionStorage.setItem('scrollTras', String(scrollY)); }catch(e){} location.reload();
      }
    }catch(e){}
  };
  setInterval(() => { pintarAviso(); mirar(); }, 120000);
  document.addEventListener('visibilitychange', () => { if(!document.hidden){ pintarAviso(); mirar(); } });
})();

pintarAviso();
// Vídeo en directo: si lo estás viendo y bajas, se queda pequeño arriba a la derecha (sin cortarse). Botón para subir.
let VID_ON = false;
addEventListener('blur', () => setTimeout(() => { if(document.activeElement?.closest?.('.vidwrap')) { VID_ON = true; vidFlota(); } }, 0));
function vidFlota(){
  const h = $('.vidhueco'), w = h?.querySelector('.vidwrap'); if(!w) return;
  const tope = $('.nav')?.getBoundingClientRect().bottom || 48;
  const fuera = h.getBoundingClientRect().top < tope || document.body.classList.contains('open');   // pegado bajo la barra; con una ventana abierta, también
  const fl = VID_ON && fuera;
  w.classList.toggle('flota', fl);
  document.body.classList.toggle('con-video', fl);
  if(fl) document.documentElement.style.setProperty('--vidb', `${Math.round(tope + w.getBoundingClientRect().width * 9/16)}px`);
}
const subir = document.createElement('button');
subir.className = 'subir'; subir.setAttribute('aria-label','Subir arriba del todo'); subir.hidden = true;
subir.innerHTML = '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 19V5M5.5 11.5 12 5l6.5 6.5"/></svg>';
subir.onclick = () => scrollTo({top:0, behavior:'smooth'});
document.body.appendChild(subir);
addEventListener('scroll', () => { subir.hidden = scrollY < 900; vidFlota(); }, {passive:true});
addEventListener('hashchange', () => { VID_ON = false; document.body.classList.remove('con-video'); });
new MutationObserver(() => vidFlota()).observe(document.body, {attributes:true, attributeFilter:['class']});
document.addEventListener('click', e => { const x = e.target.closest('[data-vidx]'); if(!x) return;
  const f = x.parentElement.querySelector('iframe'); VID_ON = false; x.parentElement.classList.remove('flota'); if(f) f.src = f.src;   // lo para
}, true);
// Arrastrar el aviso a un lado lo quita; el de la siguiente prueba sale a su hora. Un toque sigue abriendo la prueba.
(() => {
  const el = $('#aviso'); if(!el) return;
  let x0 = null, y0 = null, dx = 0, movido = false;
  el.addEventListener('touchstart', e => { x0 = e.touches[0].clientX; y0 = e.touches[0].clientY; dx = 0; movido = false; el.style.transition = 'none'; }, {passive:true});
  el.addEventListener('touchmove', e => { if(x0==null) return;
    dx = e.touches[0].clientX - x0; const dy = e.touches[0].clientY - y0;
    if(!movido && Math.abs(dx) > 10 && Math.abs(dx) > Math.abs(dy)) movido = true;
    if(movido){ el.style.transform = `translateX(calc(-50% + ${dx}px))`; el.style.opacity = String(Math.max(0.2, 1 - Math.abs(dx)/300)); }
  }, {passive:true});
  el.addEventListener('touchend', () => { if(x0==null) return; x0 = null; el.style.transition = '';
    if(movido && Math.abs(dx) > 90){
      el.style.transform = `translateX(calc(-50% + ${dx>0?'110vw':'-110vw'}))`; el.style.opacity = '0';
      const q = el.dataset.quitar || '';
      setTimeout(() => {
        if(q.startsWith('res|')) marcarVisto(q.slice(4));
        else if(q.startsWith('prox|')){ const f = store.get('avisoFuera', []); f.push(q.slice(5)); store.set('avisoFuera', f.slice(-200)); }
        el.style.transform = ''; el.style.opacity = ''; pintarAviso();
      }, 200);
    } else { el.style.transform = ''; el.style.opacity = ''; }
  });
  el.addEventListener('click', e => { if(movido){ e.stopPropagation(); e.preventDefault(); movido = false; } }, true);
})();
