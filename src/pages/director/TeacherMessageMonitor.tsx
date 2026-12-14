import { useEffect, useMemo, useState } from 'react';
import { ErrorState, Field, Spinner, useAsync } from '../../components/ui';
import { StatCard } from '../../components/admission/ui';
import { api } from '../../lib/api';
import { friendlyError } from '../../lib/errors';
import { useToast } from '../../context/ToastContext';
import { fmtDateTime } from '../../lib/util';
import { useRealtime } from '../../lib/useRealtime';

const today = new Date();
const day = (d: Date) => `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
const STATUS: Record<string,string> = { UNREAD:'Оқылмаған', READ:'Оқылған, жауапсыз', REPLIED:'Жауап берілді', OVERDUE:'Мерзімі өткен' };
const STATUS_CLASS: Record<string,string> = { UNREAD:'adm-badge-bad', READ:'adm-badge-warn', REPLIED:'adm-badge-ok', OVERDUE:'adm-badge-bad' };

export default function TeacherMessageMonitor() {
  const toast=useToast();
  const [from,setFrom]=useState(day(new Date(today.getTime()-29*86400000)));
  const [to,setTo]=useState(day(today)); const [teacher,setTeacher]=useState(''); const [klass,setKlass]=useState('');
  const [status,setStatus]=useState(''); const [search,setSearch]=useState(''); const [hours,setHours]=useState(24);
  const data=useAsync(()=>api.messageMonitor.report({from,to,teacher,klass,status,search}),[from,to,teacher,klass,status,search]);
  const deadline=useAsync(()=>api.messageMonitor.deadline(),[]);
  useEffect(()=>{if(deadline.data) setHours(deadline.data);},[deadline.data]);
  useRealtime(['teacher_messages','teacher_assignments','class_members','notifications'],data.reload);
  const d=data.data;
  const classes=useMemo(()=>d?.classes??[],[d]);
  const exportExcel=()=>{
    const rows=[['Сынып','Мұғалім','Жіберуші рөлі','Жасалған уақыты','Жеткізілген уақыты','Оқылған уақыты','Жауап уақыты','Жауап ұзақтығы (мин)','Күй'],...(d?.rows??[]).map(m=>[m.class_name,m.teacher_name,m.sender_role,m.created_at,m.delivered_at,m.read_at??'',m.replied_at??'',m.response_minutes??'',STATUS[m.status]])];
    const esc=(v:unknown)=>String(v).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]!));
    const html='\\ufeff<table>'+rows.map((r,i)=>`<tr>${r.map(v=>i===0?`<th>${esc(v)}</th>`:`<td>${esc(v)}</td>`).join('')}</tr>`).join('')+'</table>';
    const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([html],{type:'application/vnd.ms-excel;charset=utf-8'}));a.download='mugalim-habarlama-esebi.xls';a.click();URL.revokeObjectURL(a.href);
  };
  const exportPdf=()=>{
    const w=window.open('','_blank'); if(!w){toast.show('PDF терезесін браузер бұғаттады','error');return;}
    const esc=(v:string)=>v.replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]!));
    const date=(v:string|null)=>v?esc(fmtDateTime(v)):'—';
    const rows=(d?.rows??[]).map(m=>`<tr><td>${esc(m.class_name)}</td><td>${esc(m.teacher_name)}</td><td>${STATUS[m.status]}</td><td>${date(m.created_at)}</td><td>${date(m.read_at)}</td><td>${date(m.replied_at)}</td></tr>`).join('');
    w.document.write(`<!doctype html><meta charset="utf-8"><title>Хабарлама есебі</title><h1>Мұғалім хабарламаларының есебі</h1><p>${from} — ${to}</p><table border="1" cellspacing="0" cellpadding="6"><thead><tr><th>Сынып</th><th>Мұғалім</th><th>Күй</th><th>Жасалған</th><th>Оқылған</th><th>Жауап берілген</th></tr></thead><tbody>${rows}</tbody></table><script>window.print()</script>`);w.document.close();
  };
  const setDeadline=async()=>{try{await api.messageMonitor.setDeadline(hours);deadline.reload();data.reload();toast.show('Жауап беру мерзімі сақталды','success');}catch(e){toast.show(friendlyError(e),'error');}};
  if(data.loading&&!d)return <Spinner/>;
  if(data.error&&!d)return <ErrorState message={friendlyError(data.error)} onRetry={data.reload}/>;
  const stats=d?.stats;
  return <div className="adm-page">
    <div className="adm-page-head"><div><span className="adm-eyebrow">Директор панелі</span><h1>Хабарлама бақылауы</h1><p className="muted">Мұғалім жауаптарының мерзімі мен статистикасы. Жеке хабарлама мәтіні есепке кірмейді.</p></div></div>
    <div className="adm-stat-grid">
      <StatCard icon="mail" label="Барлық хабарлама" value={stats?.total??0}/><StatCard icon="bell" label="Оқылмаған" value={stats?.unread??0}/>
      <StatCard icon="clock" label="Оқылған, жауапсыз" value={stats?.read_unanswered??0}/><StatCard icon="check" label="Жауап берілген" value={stats?.replied??0}/>
      <StatCard icon="warning" label="Мерзімі өткен" value={stats?.overdue??0}/><StatCard icon="chart" label="Жауап үлесі" value={stats?.response_percent==null?'Дерек жоқ':`${stats.response_percent}%`} hint={stats?.avg_response_minutes==null?'Орташа уақыты: дерек жоқ':`Орташа ${Math.round(stats.avg_response_minutes)} мин`}/>
    </div>
    <section className="card pad" style={{marginTop:16}}><h2>Хабарлама күйі</h2><div className="row gap" style={{flexWrap:'wrap'}}>{Object.entries(STATUS).map(([key,label])=>{const count=stats?.[key.toLowerCase() as 'unread'|'read_unanswered'|'replied'|'overdue']??0;const pct=stats?.total?Math.round(count*100/stats.total):0;return <button key={key} className={`btn ${status===key?'btn-gold':'btn-ghost'}`} onClick={()=>setStatus(status===key?'':key)} style={{minWidth:160,display:'grid',textAlign:'left'}}><b>{label} · {count}</b><span style={{height:5,width:'100%',background:'var(--border)',borderRadius:5,overflow:'hidden'}}><i style={{display:'block',height:'100%',width:`${pct}%`,background:key==='REPLIED'?'#22a06b':key==='READ'?'#e3b341':'#d94b4b'}}/></span></button>})}</div></section>
    <section className="card pad stack" style={{marginTop:16}}>
      <h2>Сүзгі және мерзім</h2>
      <div className="form-grid">
        <Field label="Басталу күні"><input className="input" type="date" value={from} onChange={e=>setFrom(e.target.value)}/></Field>
        <Field label="Аяқталу күні"><input className="input" type="date" value={to} onChange={e=>setTo(e.target.value)}/></Field>
        <Field label="Мұғалім"><select className="input" value={teacher} onChange={e=>setTeacher(e.target.value)}><option value="">Барлық мұғалім</option>{d?.teachers.map(t=><option key={t.id} value={t.id}>{t.name}</option>)}</select></Field>
        <Field label="Сынып"><select className="input" value={klass} onChange={e=>setKlass(e.target.value)}><option value="">Барлық сынып</option>{classes.map(c=><option key={c.class_name} value={c.class_name}>{c.class_name}</option>)}</select></Field>
        <Field label="Күй"><select className="input" value={status} onChange={e=>setStatus(e.target.value)}><option value="">Барлығы</option>{Object.entries(STATUS).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></Field>
        <Field label="Мұғалім/сынып іздеу"><input className="input" value={search} onChange={e=>setSearch(e.target.value)} placeholder="Аты немесе сынып"/></Field>
      </div>
      <div className="row gap"><label className="muted">Жауап беру мерзімі (сағат): <input className="input" style={{width:90}} type="number" min="1" max="168" value={hours} onChange={e=>setHours(Number(e.target.value))}/></label><button className="btn btn-ghost" onClick={()=>void setDeadline()}>Мерзімді сақтау</button><span className="muted small">Қазір: {deadline.data??d?.deadline_hours??24} сағат</span><span className="grow"/><button className="btn btn-ghost" onClick={exportExcel}>Excel (.xls)</button><button className="btn btn-ghost" onClick={exportPdf}>PDF басып шығару</button></div>
    </section>
    <section className="card pad" style={{marginTop:16}}><h2>Сынып бойынша</h2><div className="table-wrap"><table className="table"><thead><tr><th>Сынып</th><th>Тағайындалған мұғалімдер</th><th>Барлығы</th><th>Оқылмаған</th><th>Жауапсыз</th><th>Жауап берілген</th><th>Мерзімі өткен</th><th>Жауап үлесі</th></tr></thead><tbody>{classes.map(c=><tr key={c.class_name}><td>{c.class_name}</td><td>{c.teacher_name||'Тағайындалмаған'}</td><td>{c.total}</td><td>{c.unread}</td><td>{c.read_unanswered}</td><td>{c.replied}</td><td>{c.overdue}</td><td>{c.response_percent==null?'Дерек жоқ':`${c.response_percent}%`}</td></tr>)}</tbody></table></div></section>
    <section className="card pad" style={{marginTop:16}}><h2>Хабарлама уақыты</h2><p className="muted small">Құпиялылық үшін хабарлама мәтіні мен оқушы/ата-ана аты көрсетілмейді.</p><div className="table-wrap"><table className="table"><thead><tr><th>Сынып</th><th>Мұғалім</th><th>Жіберуші</th><th>Жасалған</th><th>Жеткізілген</th><th>Оқылған</th><th>Жауап берілген</th><th>Жауап уақыты</th><th>Күй</th></tr></thead><tbody>{d?.rows.map(m=><tr key={m.id}><td>{m.class_name}</td><td>{m.teacher_name}</td><td>{m.sender_role==='parent'?'Ата-ана':'Оқушы'}</td><td>{fmtDateTime(m.created_at)}</td><td>{fmtDateTime(m.delivered_at)}</td><td>{m.read_at?fmtDateTime(m.read_at):'—'}</td><td>{m.replied_at?fmtDateTime(m.replied_at):'—'}</td><td>{m.response_minutes==null?'—':`${Math.round(m.response_minutes)} мин`}</td><td><span className={`badge ${STATUS_CLASS[m.status]}`}>{STATUS[m.status]}</span></td></tr>)}</tbody></table></div>{!d?.rows.length&&<p className="muted">Бұл сүзгі бойынша хабарлама жоқ.</p>}</section>
  </div>;
}
