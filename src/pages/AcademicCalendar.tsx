import { useMemo,useState } from 'react';
import { Empty,ErrorState,Spinner,useAsync } from '../components/ui';
import { supabase } from '../lib/supabase';
import { useRealtime } from '../lib/useRealtime';
import { useSeo } from '../lib/seo';
import { friendlyError } from '../lib/errors';

interface Year { id:string;name:string;starts_on:string;ends_on:string;is_current:boolean }
interface Entry { id:string;academic_year_id:string;title:string;kind:'holiday'|'term'|'exam'|'other';starts_on:string;ends_on:string;notes:string }
const KIND:Record<Entry['kind'],string>={holiday:'Демалыс / мереке',term:'Тоқсан',exam:'Емтихан',other:'Басқа күн'};

export default function AcademicCalendar(){
  useSeo('Оқу жылының күнтізбесі','Демалыс, тоқсан және емтихан күндері.','/calendar');
  const years=useAsync(async()=>{const{data,error}=await supabase.from('academic_years').select('id,name,starts_on,ends_on,is_current').order('starts_on',{ascending:false});if(error)throw error;return(data??[])as Year[]},[]);
  const [yearId,setYearId]=useState('');
  const selected=yearId||years.data?.find(x=>x.is_current)?.id||years.data?.[0]?.id||'';
  const entries=useAsync(async()=>{if(!selected)return[]as Entry[];const{data,error}=await supabase.from('school_calendar_events').select('id,academic_year_id,title,kind,starts_on,ends_on,notes').eq('academic_year_id',selected).eq('published',true).order('starts_on');if(error)throw error;return(data??[])as Entry[]},[selected]);
  useRealtime(['academic_years','school_calendar_events'],()=>{years.reload();entries.reload()});
  const byMonth=useMemo(()=>{const groups=new Map<string,Entry[]>();for(const e of entries.data??[]){const key=e.starts_on.slice(0,7);groups.set(key,[...(groups.get(key)??[]),e])}return [...groups.entries()]},[entries.data]);
  return <section className="container page"><header className="page-head"><span className="eyebrow">165 MEKTEP</span><h1>Оқу жылының күнтізбесі</h1><p className="muted">Демалыс, тоқсан және емтихан мерзімдері.</p></header>
    {years.loading&&!years.data?<Spinner/>:years.error?<ErrorState message={friendlyError(years.error)} onRetry={years.reload}/>:<label className="field calendar-year"><span className="field-label">Оқу жылы</span><select className="input" value={selected} onChange={e=>setYearId(e.target.value)}>{(years.data??[]).map(y=><option key={y.id} value={y.id}>{y.name}{y.is_current?' · ағымдағы':''}</option>)}</select></label>}
    {entries.loading&&!entries.data?<Spinner/>:entries.error?<ErrorState message={friendlyError(entries.error)} onRetry={entries.reload}/>:!entries.data?.length?<Empty title="Күнтізбе әлі толтырылмаған" text="Директор демалыс, тоқсан және емтихан күндерін жариялаған соң мұнда көрсетіледі."/>:<div className="calendar-months">{byMonth.map(([month,rows])=><section className="card pad" key={month}><h2>{new Date(`${month}-15T12:00:00`).toLocaleDateString('kk-KZ',{month:'long',year:'numeric'})}</h2><div className="stack">{rows.map(e=><article className={`school-date school-date-${e.kind}`} key={e.id}><span className="badge badge-open">{KIND[e.kind]}</span><div><b>{e.title}</b><div className="muted small">{new Date(`${e.starts_on}T12:00:00`).toLocaleDateString('kk-KZ',{day:'numeric',month:'long'})}{e.ends_on!==e.starts_on?` – ${new Date(`${e.ends_on}T12:00:00`).toLocaleDateString('kk-KZ',{day:'numeric',month:'long'})}`:''}</div>{e.notes&&<p className="muted small">{e.notes}</p>}</div></article>)}</div></section>)}</div>}
  </section>
}
