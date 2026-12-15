import { useMemo } from 'react';
import { Empty, ErrorState, Spinner, useAsync } from '../components/ui';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { api } from '../lib/api';
import { friendlyError } from '../lib/errors';
import { useRealtime } from '../lib/useRealtime';
import { supabase } from '../lib/supabase';
import { useSeo } from '../lib/seo';

interface Meeting { id: string; title: string; description: string; meeting_at: string; location: string }
interface RSVP { meeting_id: string; student_id: string; attending: boolean }

export default function ParentMeetings() {
  useSeo('Ата-аналар жиналысы');
  const { profile } = useAuth(); const toast = useToast();
  const children = useAsync(() => profile?.role === 'parent' ? api.parent.children() : Promise.resolve([]), [profile?.id,profile?.role]);
  const meetings = useAsync(async () => {
    const { data,error } = await supabase.from('parent_meetings').select('id,title,description,meeting_at,location').eq('published',true).gte('meeting_at',new Date(Date.now()-24*60*60*1000).toISOString()).order('meeting_at');
    if(error)throw error; return (data??[]) as Meeting[];
  },[]);
  const rsvps = useAsync(async () => {
    if(!profile?.id || !meetings.data?.length) return [] as RSVP[];
    const {data,error}=await supabase.from('parent_meeting_rsvps').select('meeting_id,student_id,attending').eq('parent_id',profile.id).in('meeting_id',meetings.data.map(m=>m.id));
    if(error)throw error;return (data??[]) as RSVP[];
  },[profile?.id,meetings.data]);
  useRealtime(['parent_meetings','parent_meeting_rsvps'],()=>{meetings.reload();rsvps.reload();});
  const childrenList=useMemo(()=>children.data??[],[children.data]); const rsvpMap=new Map((rsvps.data??[]).map(r=>[`${r.meeting_id}:${r.student_id}`,r.attending]));
  const answer=async(meeting:Meeting,studentId:string,attending:boolean)=>{
    if(!profile?.id)return;
    const {error}=await supabase.from('parent_meeting_rsvps').upsert({meeting_id:meeting.id,parent_id:profile.id,student_id:studentId,attending},{onConflict:'meeting_id,parent_id,student_id'});
    if(error){toast.show(friendlyError(error),'error');return;} toast.show('Қатысу жауабы сақталды','success');rsvps.reload();
  };

  if(profile?.role!=='parent')return <section className="container page"><h1>Ата-аналар жиналысы</h1><p className="muted">Бұл бөлім ата-ана аккаунтымен кіруді қажет етеді.</p></section>;
  return <section className="container page"><header className="page-head"><span className="eyebrow">АТА-АНА КАБИНЕТІ</span><h1>Ата-аналар жиналысы</h1><p className="muted">Балаңыз үшін қатысатыныңызды не қатыспайтыныңызды белгілеңіз.</p></header>
    {(meetings.loading||children.loading)?<Spinner/>:meetings.error?<ErrorState message={friendlyError(meetings.error)} onRetry={meetings.reload}/>:children.error?<ErrorState message={friendlyError(children.error)} onRetry={children.reload}/>:!meetings.data?.length?<Empty title="Алдағы жиналыс жарияланбаған"/>:!childrenList.length?<Empty title="Байланыстырылған оқушы табылмады" text="Жиналысқа жауап беру үшін балаңыздың аккаунтын ата-ана кабинетіне байланыстырыңыз."/>:<div className="grid">{meetings.data.map(meeting=><article className="card pad stack meeting-card" key={meeting.id}><div><time className="eyebrow">{new Date(meeting.meeting_at).toLocaleString('kk-KZ',{weekday:'long',day:'numeric',month:'long',year:'numeric',hour:'2-digit',minute:'2-digit'})}</time><h2>{meeting.title}</h2>{meeting.location&&<p className="muted">Өтетін орны: {meeting.location}</p>}{meeting.description&&<p>{meeting.description}</p>}</div><div className="grid grid-2">{childrenList.map(child=>{const key=`${meeting.id}:${child.student_id}`;const current=rsvpMap.get(key);return <div className="card pad mini" key={child.student_id}><b>{child.last_name} {child.first_name}</b><p className="muted small">{child.class_name??'Сыныбы көрсетілмеген'}</p><div className="row"><button className={`btn btn-sm ${current===true?'btn-gold':'btn-ghost'}`} onClick={()=>void answer(meeting,child.student_id,true)}>Қатысамын</button><button className={`btn btn-sm ${current===false?'btn-gold':'btn-ghost'}`} onClick={()=>void answer(meeting,child.student_id,false)}>Қатыса алмаймын</button></div>{current!==undefined&&<small className="muted">Жауап сақталды</small>}</div>})}</div></article>)}</div>}
    {rsvps.error != null && <ErrorState message={friendlyError(rsvps.error)} onRetry={rsvps.reload}/>}
  </section>;
}
